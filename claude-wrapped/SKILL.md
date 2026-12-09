---
name: claude-wrapped
description: >-
  Makes a "Wrapped"-style year in review of how you use Claude Code: an animated, story-format web
  page with fun insights (your Claude o'clock, politeness score, catchphrases, tool fingerprint, the
  robot crew that ran sessions without you, your longest session, your main quest and deepest rabbit
  holes, tokens as novels, and a personality archetype), plus a share card. Reads only local files in ~/.claude; nothing leaves the machine. Use
  when the user says "claude wrapped", "my wrapped", "year in review", "how do I use Claude Code", or
  wants a fun usage recap to share with peers.
---

# Claude Code Wrapped

Your year with Claude Code, as a story you tap through. Each slide plays its animation, then waits:
tap the right side (or press the right arrow) for the next one, the left side to go back, and hold to pause.
The **AUTO** button moves on by itself; open the page with `?auto=1` to start with it on.

## Run it

```bash
python3 <skill-dir>/scripts/wrapped.py --tz America/New_York --name "Alex"
```

This writes `~/claude-wrapped/stats.json` and `~/claude-wrapped/wrapped.html`, then opens the page.
Add `--share` for `wrapped-share.html`: it keeps only totals and hides project names, quest names, prompt
quotes and timezone. Send that file to peers, or use the **Download card** button on the last slide.

Steps you can run on their own:

| Step | Command |
|---|---|
| Scan | `python3 scripts/scan.py -o stats.json [--tz Zone] [--name Alex] [--year 2026] [--digest digest.json] [--topics topics.json]` |
| Build | `python3 scripts/build.py stats.json -o wrapped.html [--share]` |
| Screenshots | `node scripts/shoot.mjs wrapped.html out-dir/ [--size 412x780]` (needs the `playwright` node package) |

## When Claude runs it for the user

1. Ask for their first name and timezone if you don't know them. Guess the timezone from the system.
2. Run `wrapped.py --no-open`. It also writes `~/claude-wrapped/digest.json`: their longer sessions,
   each with an 8-character id, prompt count, dates and a few short prompt snippets.
3. Name their quests. Read `digest.json` and write `~/claude-wrapped/topics.json`:
   ```json
   {"quests": [{"name": "App redesign", "emoji": "🎨", "blurb": "One short fun line.",
                "sessions": ["a1b2c3d4", "e5f6a7b8"]}],
    "holes": {"a1b2c3d4": "The great button debate"}}
   ```
   - Group sessions into 5 to 8 quests by what the work was about. Names are 1 to 3 words, max 22
     characters. Put each session in at most one quest; leave out one-off chores.
   - `holes` names the 5 sessions with the most prompts, max 40 characters each.
   - Never copy secrets, keys, emails or people's private details into names or blurbs.
   - Code counts every number; topics.json only names and groups. Then run `wrapped.py` again,
   without `--no-open`, so it opens the page in their browser.
4. Tell them the file path and the link it printed. Over VS Code Remote it serves the page on a
   `localhost` port, because the laptop's browser cannot read a file on the remote machine.
5. Show the 3 most surprising numbers in chat in one line each.
   If `cleanupPeriodDays` is under 365, say the tools and tokens slides cover only that many days,
   and offer to set it to 365.
6. Before they share: offer `--share` and remind them the full page can include project names.

## Where the numbers come from

- **Prompts, rhythm, voice, projects:** `~/.claude/history.jsonl`, every prompt you typed. Prompts
  written by scripts (long templated text repeated across 5+ sessions, or starting "You are the")
  and slash commands don't count as typed.
- **Tools, tokens, models, robots, marathon:** session transcripts in `~/.claude/projects/`.
  Claude Code deletes old transcripts (`cleanupPeriodDays`, default 30), so these cover a shorter
  window. Each slide names its window.
- **For a full year next time:** add `"cleanupPeriodDays": 365` to `~/.claude/settings.json`. It keeps
  transcripts for a year. It cannot bring back ones already deleted.
- **Every folder counts.** Claude Code saves each chat under `~/.claude/projects/<folder>/`, for
  every folder you ran it in, so all of them are read. A custom `CLAUDE_CONFIG_DIR` is followed.
  Chats on another machine or in a container are not here: run it there with `--claude-dir`.
- **Your sessions vs the robot crew:** a session is yours when it holds a prompt you typed. All
  others (`claude -p`, cron jobs, background agents) are the robot crew.
- **Tokens** count input, output and cache tokens per API call, once per message.
  **Novels** = output tokens / 1.33 tokens per word / 587,287 words (War and Peace).
- **Longest session** = the sum of Claude's turn durations in one session (time Claude was working).
- **Main quest, rabbit holes, side quests:** typed prompts grouped by session. A rabbit hole is one
  of your 5 sessions with the most prompts; its depth is that prompt count. A side quest is a session
  with a single prompt. Quests are groups of sessions that Claude names in `topics.json`; their
  prompt and day counts come from the code. Without `topics.json` the main quest slide is skipped.
- Cost and lines changed are left out: they exist in only some transcripts.

## Changing the design

`assets/template.html` is generated. Do not edit it by hand.

1. Edit `assets/src/template.src.html` (markup and script) or `assets/src/style.css`. All CSS lives in `style.css`: `embed.py` replaces the `<style>` block in the source file.
2. Run `python3 scripts/embed.py`. It rebuilds the template and embeds the fonts in `assets/fonts/` (all SIL OFL 1.1).
3. Check it: `node scripts/shoot.mjs <page.html> <outdir>` should print `OK: 18 slides, no problems.` (fewer when some data is missing). It also fails when a sticker sits on text.

Rules that keep it smooth and tidy:
- Slide transitions animate only `transform` and `opacity`, so the compositor runs them even when script is busy. Clip-path wipes, blend modes and animated background colours dropped frames.
- The next slide is built while the current one is read (`build()` then `go()`), and the frame loop stops once a slide settles. Keep heavy work out of `go()` and out of per-frame ticks.
- Check at small phone sizes too: `--size 412x780` and `--size 360x640`. The page is laid out by height, so short screens are the tight case.
- Wrap every sticker that sits near text in `x.dodge(sticker, ...targets)`. After layout it moves the sticker to the nearest clear spot, shrinks it, or hides it. Numbers differ for every user, so fixed positions overlap for someone.
