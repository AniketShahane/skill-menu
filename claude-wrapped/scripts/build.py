#!/usr/bin/env python3
"""Build wrapped.html from stats.json and assets/template.html.

    build.py stats.json -o wrapped.html [--share]

--share removes personal details from the data itself (name, timezone, cost,
project names, session titles, prompt text, skill and MCP names), so they are
not in the page source either. Only aggregate numbers stay.
"""
import argparse
import json
import sys
from pathlib import Path

STATS_TOKEN = "/*__STATS__*/null"
SHARE_TOKEN = "/*__SHARE__*/false"
TEMPLATE = Path(__file__).resolve().parent.parent / "assets" / "template.html"


def _total(pairs):
    """Sum the counts of a [[name, count], ...] list. None if there is nothing to sum."""
    total, seen = 0, False
    for pair in pairs if isinstance(pairs, list) else []:
        if isinstance(pair, (list, tuple)) and len(pair) > 1 and isinstance(pair[1], (int, float)):
            total += pair[1]
            seen = True
    return total if seen else None


def strip_personal(stats):
    """Drop everything that names a person, project, prompt or price."""
    def sub(key):
        value = stats.get(key)
        return value if isinstance(value, dict) else {}

    sub("meta").pop("name", None)
    sub("rhythm").pop("tz", None)
    sub("totals").pop("cost_usd", None)
    sub("fun").pop("coffee", None)
    sub("marathon").pop("title", None)
    stats.pop("projects", None)
    work = sub("work")
    for hole in work.get("rabbit_holes") or []:
        hole.pop("name", None)
        hole.pop("started_with", None)
    for quest in work.get("quests") or []:
        for key in ("name", "blurb", "emoji"):
            quest.pop(key, None)
    if work.get("main_quest"):
        for key in ("name", "blurb", "emoji"):
            work["main_quest"].pop(key, None)
    if work.get("longest_thread"):
        work["longest_thread"].pop("name", None)
        work["longest_thread"].pop("started_with", None)

    voice = sub("voice")
    voice.pop("signature_words", None)
    mighty = voice.get("shortest_mighty")
    if isinstance(mighty, dict):
        mighty.pop("text", None)

    tools = sub("tools")
    for key in ("skills", "slash", "mcp"):
        total = _total(tools.pop(key, None))
        if total is not None:
            tools[key + "_total"] = total
    # MCP tool names carry the server name, which can be private.
    if isinstance(tools.get("top"), list):
        tools["top"] = [
            pair for pair in tools["top"]
            if isinstance(pair, (list, tuple)) and pair and not str(pair[0]).startswith("mcp__")
        ]
    return stats


def to_js(obj):
    """JSON that is safe inside a <script> block."""
    text = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return (text.replace("</", "<\\/").replace("<!--", "<\\!--")
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def scrub_nan(obj):
    """NaN and Infinity are not valid JSON. Turn them into null."""
    if isinstance(obj, float) and (obj != obj or obj in (float("inf"), float("-inf"))):
        return None
    if isinstance(obj, dict):
        return {k: scrub_nan(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [scrub_nan(v) for v in obj]
    return obj


def main():
    parser = argparse.ArgumentParser(description="Build the Claude Code Wrapped page.")
    parser.add_argument("stats", help="path to stats.json")
    parser.add_argument("-o", "--output", default="wrapped.html")
    parser.add_argument("--share", action="store_true", help="remove personal details")
    parser.add_argument("--template", default=str(TEMPLATE))
    args = parser.parse_args()

    stats = scrub_nan(json.loads(Path(args.stats).read_text(encoding="utf-8")))
    if not isinstance(stats, dict):
        sys.exit("stats.json must hold a JSON object")
    if args.share:
        stats = strip_personal(stats)

    html = Path(args.template).read_text(encoding="utf-8")
    for token in (STATS_TOKEN, SHARE_TOKEN):
        if html.count(token) != 1:
            sys.exit(f"template must contain {token!r} exactly once, found {html.count(token)}")
    html = html.replace(STATS_TOKEN, to_js(stats))
    html = html.replace(SHARE_TOKEN, "true" if args.share else "false")

    out = Path(args.output)
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({len(html) // 1024} KB){' [share mode]' if args.share else ''}")


if __name__ == "__main__":
    main()
