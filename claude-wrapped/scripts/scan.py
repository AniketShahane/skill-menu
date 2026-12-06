#!/usr/bin/env python3
"""Scan local Claude Code data and write stats.json for Claude Code Wrapped.

Reads only files on this machine:
  ~/.claude/history.jsonl          every prompt you typed (text, time, project, session)
  ~/.claude/projects/*/*.jsonl     session transcripts (tools, tokens, models, timings)

Nothing is sent anywhere. Usage:
  python3 scan.py [-o stats.json] [--tz America/New_York] [--name Alex] [--claude-dir ~/.claude]
"""
import argparse
import collections
import datetime as dt
import glob
import json
import os
import re
import statistics
import sys

try:
    from zoneinfo import ZoneInfo
except ImportError:  # python < 3.9
    ZoneInfo = None

WORD = re.compile(r"[A-Za-z][A-Za-z']+")
STOP = set("""a an the and or but if then so to of in on at for from by with as is are was were be been
being it its this that these those there here i me my we our you your he she they them their what which who
whom when where why how can could would should will shall may might must do does did done have has had not no
yes ok okay just also please thanks thank let lets let's into out up down about over under again more most
some any all each other than too very s t don't can't it's i'm that's what's there's isn't doesn't won't
one two now new get got make made use using used like want need see look also only same such own both
via per vs etc file files code run running claude well right know we'll i'll you'll going really actually
exactly think thing things sure maybe kind something because them okay yeah great good still even way""".split())
SECRETISH = re.compile(
    r"(https?://\S+|\S+@\S+\.\S+|xox[a-z]-\S+|sk-[A-Za-z0-9-]{10,}|gl[a-z]{2,4}-\S+|gh[pousr]_\S+|eyJ\S{10,}"
    r"|[A-Fa-f0-9]{24,}"
    # long tokens mixing upper case, lower case and digits: API keys, wallet addresses
    r"|(?=[\w.-]*\d)(?=[\w.-]*[a-z])(?=[\w.-]*[A-Z])[\w.-]{20,}"
    r"|(?i:\b(?:api[ _-]?key|token|password|secret)\b\s*[:=]?\s*\S+))")
MODEL_NAMES = [("fable", "Fable"), ("opus", "Opus"), ("sonnet", "Sonnet"), ("haiku", "Haiku")]
NOVEL_WORDS = 587_287  # War and Peace, English translation
TOKENS_PER_WORD = 1.33


def parse_ts(s):
    try:
        return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except Exception:
        return None


def model_label(m):
    m = (m or "").lower()
    for key, label in MODEL_NAMES:
        if key in m:
            return label
    return None


def clean_quote(text, limit=60):
    text = SECRETISH.sub("…", " ".join(text.split()))
    return text if len(text) <= limit else text[: limit - 1] + "…"


def load_history(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, errors="replace") as fh:
        for line in fh:
            try:
                d = json.loads(line)
            except Exception:
                continue
            text = (d.get("display") or "").strip()
            if not text or not d.get("timestamp"):
                continue
            rows.append({
                "text": text,
                "ts": dt.datetime.fromtimestamp(d["timestamp"] / 1000, dt.timezone.utc),
                "project": d.get("project") or "",
                "session": d.get("sessionId"),
            })
    return rows


def robot_prompt_keys(rows):
    """Prompts written by scripts, not people: long templated text repeated across sessions."""
    heads = collections.defaultdict(set)
    for r in rows:
        if len(r["text"]) >= 300:
            heads[r["text"][:40]].add(r["session"])
    return {h for h, sessions in heads.items() if len(sessions) >= 5}


def is_robot_prompt(text, robot_heads):
    return text.startswith("You are the ") or (len(text) >= 300 and text[:40] in robot_heads)


def scan_transcripts(proj_dir):
    """One pass over top-level transcripts. Returns per-session dicts."""
    sessions = {}
    files = glob.glob(os.path.join(proj_dir, "*", "*.jsonl"))
    for i, path in enumerate(files):
        sid = os.path.basename(path)[:-6]
        s = sessions.setdefault(sid, {
            "first": None, "last": None, "tools": collections.Counter(), "skills": collections.Counter(),
            "mcp": collections.Counter(), "exts": collections.Counter(), "tokens": collections.Counter(),
            "out_tokens": 0, "turn_ms": 0, "turns": 0, "interrupts": 0, "cost": 0.0, "added": 0, "removed": 0,
            "title": None, "entry": None, "cwd": None, "seen_msgs": set(), "slash": collections.Counter(),
        })
        try:
            fh = open(path, errors="replace")
        except OSError:
            continue
        with fh:
            for line in fh:
                if line.startswith('{"type":"api-request') or len(line) > 400_000:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                t = d.get("type")
                ts = parse_ts(d["timestamp"]) if isinstance(d.get("timestamp"), str) else None
                if ts and t in ("user", "assistant"):
                    s["first"] = ts if not s["first"] or ts < s["first"] else s["first"]
                    s["last"] = ts if not s["last"] or ts > s["last"] else s["last"]
                if t == "assistant" and not d.get("isSidechain"):
                    msg = d.get("message") or {}
                    mid = msg.get("id")
                    usage = msg.get("usage") or {}
                    label = model_label(msg.get("model"))
                    if mid and mid not in s["seen_msgs"] and usage and label:
                        s["seen_msgs"].add(mid)
                        tot = sum(usage.get(k) or 0 for k in ("input_tokens", "output_tokens",
                                  "cache_read_input_tokens", "cache_creation_input_tokens"))
                        s["tokens"][label] += tot
                        s["out_tokens"] += usage.get("output_tokens") or 0
                    for block in msg.get("content") or []:
                        if not isinstance(block, dict) or block.get("type") != "tool_use":
                            continue
                        name = block.get("name") or "?"
                        inp = block.get("input") or {}
                        if name.startswith("mcp__"):
                            server = name.split("__")[1].replace("claude_ai_", "").replace("plugin_", "")
                            s["mcp"][server.split("_")[0].lower()] += 1
                            s["tools"]["MCP"] += 1
                        else:
                            s["tools"][name] += 1
                        if name == "Skill" and inp.get("skill"):
                            s["skills"][inp["skill"].split(":")[-1]] += 1
                        if name in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
                            ext = os.path.splitext(inp.get("file_path") or "")[1].lower()
                            if ext:
                                s["exts"][ext] += 1
                elif t == "user":
                    if s["entry"] is None:
                        s["entry"] = d.get("entrypoint")
                        s["cwd"] = d.get("cwd")
                    content = (d.get("message") or {}).get("content")
                    text = content if isinstance(content, str) else " ".join(
                        b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text")
                    if "[Request interrupted by user" in text:
                        s["interrupts"] += 1
                    m = re.match(r"<command-name>(/[\w:-]+)</command-name>", text.strip())
                    if m:
                        s["slash"][m.group(1)] += 1
                elif t == "system" and d.get("subtype") == "turn_duration":
                    s["turn_ms"] += d.get("durationMs") or 0
                    s["turns"] += 1
                elif t == "cost-state":
                    s["cost"] = d.get("totalCostUSD") or s["cost"]
                    s["added"] = d.get("totalLinesAdded") or s["added"]
                    s["removed"] = d.get("totalLinesRemoved") or s["removed"]
                elif t in ("custom-title", "ai-title"):
                    s["title"] = d.get("customTitle") or d.get("aiTitle") or s["title"]
        if (i + 1) % 100 == 0:
            print(f"  scanned {i + 1}/{len(files)} transcripts", file=sys.stderr)
    for s in sessions.values():
        s.pop("seen_msgs", None)
    return {k: v for k, v in sessions.items() if v["first"]}


def repo_name(path):
    """Git repo name from the origin remote, else the repo folder name. None for throwaway folders."""
    import subprocess
    try:
        url = subprocess.run(["git", "-C", path, "remote", "get-url", "origin"], capture_output=True,
                             text=True, timeout=5).stdout.strip()
        if url:
            return os.path.basename(url.rstrip("/")).removesuffix(".git")
        top = subprocess.run(["git", "-C", path, "rev-parse", "--show-toplevel"], capture_output=True,
                             text=True, timeout=5).stdout.strip()
        if top:
            return os.path.basename(top)
    except Exception:
        pass
    if "/tmp" in path or "/jobs/" in path or not os.path.isdir(path):
        return None
    return os.path.basename(path)


def longest_streak(days):
    best = cur = 0
    prev = None
    for d in sorted(days):
        cur = cur + 1 if prev and (d - prev).days == 1 else 1
        best = max(best, cur)
        prev = d
    return best


def archetype(st):
    v, r, rb, tl = st["voice"], st["rhythm"], st["robots"], st["tools"]
    traits = []
    night = (r.get("night_owl_pct") or 0) >= 15
    robot_heavy = (rb.get("share_pct") or 0) >= 50
    terse = (v.get("median_prompt_words") or 99) <= 8
    polite = (v.get("please") or 0) + (v.get("thanks") or 0) >= max(20, 0.03 * st["totals"]["prompts_typed"])
    thinker = (v.get("ultrathink") or 0) >= 10
    builder = (tl.get("edits") or 0) >= 1000
    if robot_heavy and night:
        name, emoji, tag = "The Midnight Conductor", "🎼", "You don't just code. You run an orchestra that never sleeps."
    elif robot_heavy:
        share = round(rb.get("share_pct") or 0)
        frac = "Nine in ten" if share >= 85 else "Three in four" if share >= 70 else "Most" if share >= 55 else "Half"
        name, emoji, tag = "The Puppet Master", "🕹️", f"{frac} of your Claude sessions ran without you touching a key."
    elif night:
        name, emoji, tag = "The Night Owl Architect", "🦉", "Your best ideas show up after the sun goes down."
    elif thinker and terse:
        name, emoji, tag = "The Zen Commander", "🧘", "Few words. Deep thoughts. Big results."
    elif thinker:
        name, emoji, tag = "The Deep Thinker", "🌌", "You don't want an answer. You want the right answer."
    elif terse:
        name, emoji, tag = "The Speedrunner", "⚡", "Why type a sentence when 'go' will do?"
    elif builder:
        name, emoji, tag = "The Prolific Builder", "🏗️", "Files bend to your will."
    else:
        name, emoji, tag = "The Curious Explorer", "🧭", "Every session is a new adventure."
    if robot_heavy:
        traits.append("Runs a robot crew")
    if thinker:
        traits.append(f"Said ultrathink {v['ultrathink']} times")
    if polite:
        traits.append("Polite to the machines")
    elif terse:
        traits.append("Gets straight to the point")
    if night:
        traits.append("Works the night shift")
    if builder:
        traits.append(f"{tl['edits']:,} file edits")
    if len(traits) < 3 and r.get("peak_hour") is not None:
        traits.append(f"Peaks at {fmt_hour(r['peak_hour'])}")
    return {"name": name, "emoji": emoji, "tagline": tag, "traits": traits[:4]}


def fmt_hour(h):
    return f"{(h % 12) or 12} {'am' if h < 12 else 'pm'}"


def work_stats(typed, mine, loc, topics_path=None):
    """Rabbit holes, side quests, juggling and (with topics.json) quests. Numbers come from code;
    topics.json only names and groups sessions."""
    by = collections.defaultdict(list)
    for r in typed:
        if r["session"]:
            by[r["session"]].append(r)
    threads = {}
    for sid, rows in by.items():
        rows.sort(key=lambda r: r["ts"])
        days = sorted({loc(r["ts"]).date() for r in rows})
        threads[sid] = {
            "id": sid, "prompts": len(rows),
            "start": str(days[0]), "end": str(days[-1]),
            "days": len(days), "span_days": (days[-1] - days[0]).days + 1,
            "hours": round((rows[-1]["ts"] - rows[0]["ts"]).total_seconds() / 3600, 1),
            "title": (mine.get(sid) or {}).get("title"),
            "first": rows[0]["text"], "rows": rows,
        }
    topics = {}
    if topics_path and os.path.exists(topics_path):
        with open(topics_path) as fh:
            topics = json.load(fh)
    def resolve(key):
        hits = [sid for sid in threads if sid.startswith(key)]
        return hits[0] if len(hits) == 1 else None
    hole_names = {resolve(k): v for k, v in (topics.get("holes") or {}).items()}

    holes = []
    for t in sorted(threads.values(), key=lambda t: -t["prompts"])[:5]:
        if t["prompts"] < 10:
            break
        s = mine.get(t["id"])
        holes.append({
            "name": hole_names.get(t["id"]) or (clean_quote(t["title"], 40) if t["title"] else None),
            "started_with": clean_quote(t["first"], 110),
            "prompts": t["prompts"], "hours": t["hours"], "days": t["days"], "span_days": t["span_days"],
            "start": t["start"],
            "tool_calls": sum(s["tools"].values()) if s else None,
            "subagents": (s["tools"]["Agent"] + s["tools"]["Task"]) if s else None,
        })

    per_day = collections.defaultdict(set)
    for r in typed:
        if r["session"]:
            per_day[loc(r["ts"]).date()].add(r["session"])
    juggle = max(per_day.items(), key=lambda kv: len(kv[1]), default=None)
    longest = max(threads.values(), key=lambda t: t["span_days"], default=None)

    quests = []
    total = len(typed) or 1
    for q in topics.get("quests") or []:
        ids = {resolve(k) for k in q.get("sessions") or []} - {None}
        rows = [r for sid in ids for r in threads[sid]["rows"]]
        if not rows:
            continue
        days = sorted({loc(r["ts"]).date() for r in rows})
        quests.append({
            "name": q.get("name"), "emoji": q.get("emoji"), "blurb": q.get("blurb"),
            "prompts": len(rows), "sessions": len(ids), "days": len(days),
            "start": str(days[0]), "end": str(days[-1]),
            "pct": round(100 * len(rows) / total, 1),
        })
    quests.sort(key=lambda q: -q["prompts"])

    work = {
        "threads": len(threads),
        "rabbit_holes": holes,
        "side_quests": sum(1 for t in threads.values() if t["prompts"] == 1),
        "threads_per_day": round(sum(len(v) for v in per_day.values()) / (len(per_day) or 1), 1),
        "max_threads_day": {"date": str(juggle[0]), "threads": len(juggle[1])} if juggle else None,
        "longest_thread": {"days": longest["span_days"], "name": hole_names.get(longest["id"]),
                           "started_with": clean_quote(longest["first"], 80), "start": longest["start"]}
                          if longest and longest["span_days"] > 1 else None,
        "quests": quests[:6],
        "main_quest": quests[0] if quests else None,
    }

    digest = []
    for t in sorted(threads.values(), key=lambda t: -t["prompts"]):
        if t["prompts"] < 3 or len(digest) >= 200:
            continue
        rows = t["rows"][1:]
        step = max(1, len(rows) // 2)
        digest.append({
            "id": t["id"][:8], "prompts": t["prompts"], "start": t["start"], "end": t["end"],
            "title": t["title"], "first": clean_quote(t["first"], 150),
            "later": [clean_quote(r["text"], 80) for r in rows[::step][:2]],
        })
    return work, digest


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-o", "--out", default="stats.json")
    ap.add_argument("--tz", default=os.environ.get("TZ") or None, help="IANA zone, e.g. America/New_York")
    ap.add_argument("--name", default=None)
    ap.add_argument("--claude-dir", default=os.path.expanduser(os.environ.get("CLAUDE_CONFIG_DIR") or "~/.claude"))
    ap.add_argument("--year", type=int, default=dt.date.today().year)
    ap.add_argument("--digest", default=None, help="also write a short digest of your sessions, for naming quests")
    ap.add_argument("--topics", default=None, help="topics.json with quest names (see SKILL.md)")
    args = ap.parse_args()

    tz = ZoneInfo(args.tz) if (args.tz and ZoneInfo) else dt.datetime.now().astimezone().tzinfo
    loc = lambda t: t.astimezone(tz)

    print("Reading prompt history…", file=sys.stderr)
    hist = [r for r in load_history(os.path.join(args.claude_dir, "history.jsonl")) if loc(r["ts"]).year == args.year]
    heads = robot_prompt_keys(hist)
    typed = [r for r in hist if not is_robot_prompt(r["text"], heads) and not r["text"].startswith("/")]
    slash_rows = [r for r in hist if r["text"].startswith("/")]
    human_sessions = {r["session"] for r in typed}

    print("Reading session transcripts (this can take a minute)…", file=sys.stderr)
    sessions = scan_transcripts(os.path.join(args.claude_dir, "projects"))
    sessions = {k: v for k, v in sessions.items() if loc(v["first"]).year == args.year}
    mine = {k: v for k, v in sessions.items() if k in human_sessions}
    robots = {k: v for k, v in sessions.items() if k not in human_sessions}

    # ---- rhythm (typed prompts) ----
    hours = [0] * 24
    weekdays = [0] * 7
    per_day = collections.Counter()
    for r in typed:
        t = loc(r["ts"])
        hours[t.hour] += 1
        weekdays[t.weekday()] += 1
        per_day[t.date()] += 1
    n = len(typed) or 1
    busiest = per_day.most_common(1)[0] if per_day else None
    wd_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    start = min(per_day) if per_day else None
    end = max(per_day) if per_day else None

    # ---- voice ----
    words = [len(WORD.findall(r["text"])) for r in typed]
    low = [r["text"].lower() for r in typed]
    count_re = lambda pat: sum(1 for t in low if re.search(pat, t))
    openers = collections.Counter()
    vocab = collections.Counter()
    for t in low:
        ws = WORD.findall(t)
        if ws:
            openers[ws[0]] += 1
        vocab.update(w for w in ws if w not in STOP and len(w) > 3)
    shouts = sum(1 for r in typed if re.search(r"\b[A-Z]{4,}\b", r["text"]) and not re.search(r"\b(SQL|JSON|HTML|README|TODO|CLAUDE|TRACKER|API|URL|CSV|UTC)\b", r["text"]))

    # shortest prompt that started the biggest session
    first_prompt = {}
    for r in sorted(typed, key=lambda r: r["ts"]):
        first_prompt.setdefault(r["session"], r)
    mighty = None
    for sid, r in first_prompt.items():
        s = mine.get(sid)
        if not s:
            continue
        wc = len(r["text"].split())
        if wc <= 3:
            calls = sum(s["tools"].values())
            if not mighty or calls > mighty["tool_calls"]:
                mighty = {"text": clean_quote(r["text"], 30), "tool_calls": calls,
                          "minutes": round(s["turn_ms"] / 60000) or None}

    # ---- tools ----
    tools = collections.Counter()
    skills = collections.Counter()
    mcp = collections.Counter()
    exts = collections.Counter()
    slash = collections.Counter()
    for s in sessions.values():
        tools.update(s["tools"])
        skills.update(s["skills"])
        mcp.update(s["mcp"])
        exts.update(s["exts"])
    for r in slash_rows:
        slash[r["text"].split()[0]] += 1
    edits = sum(tools[k] for k in ("Edit", "Write", "MultiEdit", "NotebookEdit"))

    # ---- tokens / models ----
    models = collections.Counter()
    out_tokens = 0
    for s in sessions.values():
        models.update(s["tokens"])
        out_tokens += s["out_tokens"]
    tokens_total = sum(models.values())

    # ---- robots ----
    asleep = sum(1 for s in robots.values() if loc(s["first"]).hour < 7)
    robot_days = collections.Counter(loc(s["first"]).date() for s in robots.values())
    rbd = robot_days.most_common(1)[0] if robot_days else None

    # ---- marathon (your sessions, active time) ----
    mar = max(mine.items(), key=lambda kv: kv[1]["turn_ms"], default=None)

    # ---- projects ----
    projects = collections.Counter()
    names = {}
    home = os.path.expanduser("~").rstrip("/")
    for r in typed:
        p = r["project"].rstrip("/")
        if "/.claude/worktrees/" in p:
            p = p.split("/.claude/worktrees/")[0]
        if not p or p == home:
            continue
        if p not in names:
            names[p] = repo_name(p)
        if names[p]:
            projects[names[p]] += 1

    work, digest = work_stats(typed, mine, loc, args.topics)
    if args.digest:
        with open(args.digest, "w") as fh:
            json.dump(digest, fh, indent=1, default=str)
        print(f"Wrote {args.digest}: {len(digest)} sessions to name.", file=sys.stderr)

    detail_start = min((loc(s["first"]).date() for s in sessions.values()), default=None)
    st = {
        "meta": {
            "name": args.name,
            "year": args.year,
            "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "window": {"start": str(start) if start else None, "end": str(end) if end else None},
            "detail_window": {"start": str(detail_start) if detail_start else None, "end": str(end) if end else None},
            "days_active": len(per_day),
            "days_in_window": ((end - start).days + 1) if start else None,
            "note": "Prompts come from your full prompt history. Tools, tokens and models come from session "
                    "transcripts, which Claude Code keeps for a limited time (cleanupPeriodDays).",
        },
        "totals": {
            "prompts_typed": len(typed),
            "sessions_you": len(mine),
            "sessions_robot": len(robots),
            "tool_calls": sum(tools.values()),
            "tokens_total": tokens_total,
            "output_tokens": out_tokens,
            # cost and line counts exist only in some transcripts, so a total would undercount: left out.
            "hours_with_claude": round(sum(s["turn_ms"] for s in mine.values()) / 3.6e6) or None,
        },
        "rhythm": {
            "hours": hours,
            "weekdays": weekdays,
            "peak_hour": max(range(24), key=lambda h: hours[h]) if typed else None,
            "peak_weekday": wd_names[max(range(7), key=lambda d: weekdays[d])] if typed else None,
            "night_owl_pct": round(100 * sum(hours[h] for h in (22, 23, 0, 1, 2, 3, 4)) / n, 1),
            "early_bird_pct": round(100 * sum(hours[h] for h in (5, 6, 7)) / n, 1),
            "weekend_pct": round(100 * (weekdays[5] + weekdays[6]) / n, 1),
            "daily": [per_day.get(start + dt.timedelta(days=i), 0) for i in range((end - start).days + 1)] if start else [],
            "night_hours": "22:00-05:00",
            "busiest_day": {"date": str(busiest[0]), "prompts": busiest[1]} if busiest else None,
            "longest_streak_days": longest_streak(per_day),
            "tz": str(tz),
        },
        "voice": {
            "avg_prompt_words": round(sum(words) / n, 1),
            "median_prompt_words": statistics.median(words) if words else None,
            "longest_prompt_words": max(words) if words else None,
            "one_word_prompts": sum(1 for w in words if w <= 1),
            "please_pct": round(100 * count_re(r"\bplease\b|\bpls\b|\bplz\b") / n, 1),
            "please": count_re(r"\bplease\b|\bpls\b|\bplz\b"),
            "thanks": count_re(r"\bthanks?\b|\bthank you\b|\bthx\b|\bty\b"),
            "sorry": count_re(r"\bsorry\b|\bmy bad\b|\boops\b"),
            "ultrathink": count_re(r"ultrathink"),
            "think_hard": count_re(r"\bthink (hard|deeply|critically|super)|\bdeeply\b"),
            "shouts": shouts,
            "question_pct": round(100 * sum(1 for t in low if t.rstrip().endswith("?")) / n, 1),
            "go_count": count_re(r"^\s*(go|go ahead|do it|ship it|proceed)\W*$"),
            "commit_count": count_re(r"^\s*commit\b"),
            "yes_count": count_re(r"^\s*(yes|yep|yeah|y|ok|okay|sure|lgtm)\W*$"),
            "top_openers": openers.most_common(5),
            "signature_words": vocab.most_common(12),
            "shortest_mighty": mighty,
            "interrupts": sum(s["interrupts"] for s in mine.values()),
        },
        "tools": {
            "top": tools.most_common(8),
            "edits": edits,
            "subagents": tools["Agent"] + tools["Task"],
            "skills": skills.most_common(6),
            "slash": slash.most_common(6),
            "mcp": mcp.most_common(6),
            "web": tools["WebFetch"] + tools["WebSearch"],
        },
        "models": models.most_common(),
        "projects": projects.most_common(6),
        "robots": {
            "sessions": len(robots),
            "while_asleep": asleep,
            "share_pct": round(100 * len(robots) / (len(sessions) or 1), 1),
            "busiest_robot_day": {"date": str(rbd[0]), "sessions": rbd[1]} if rbd else None,
        },
        "marathon": {
            "minutes": round(mar[1]["turn_ms"] / 60000),
            "date": str(loc(mar[1]["first"]).date()),
            "title": clean_quote(mar[1]["title"] or "", 40) or None,
            "tool_calls": sum(mar[1]["tools"].values()),
            "turns": mar[1]["turns"],
            "span_days": (loc(mar[1]["last"]).date() - loc(mar[1]["first"]).date()).days + 1,
        } if mar and mar[1]["turn_ms"] else None,
        "work": work,
        "files": {"top_ext": exts.most_common(6)},
        "fun": {
            "novels": round(out_tokens / TOKENS_PER_WORD / NOVEL_WORDS, 1),
            "novel_ref": "War and Peace (~587k words)",
        },
    }
    st["archetype"] = archetype(st)
    with open(args.out, "w") as fh:
        json.dump(st, fh, indent=1, default=str)
    print(f"Wrote {args.out}: {len(typed)} prompts, {len(mine)} of your sessions, {len(robots)} automated.", file=sys.stderr)


if __name__ == "__main__":
    main()
