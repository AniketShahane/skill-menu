#!/usr/bin/env python3
"""One command: scan your local Claude Code data, build the Wrapped page, open it.

  python3 wrapped.py [--out-dir ~/claude-wrapped] [--tz America/New_York] [--name Alex] [--claude-dir DIR] [--share] [--no-open]
"""
import argparse
import os
import subprocess
import sys
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", default=os.path.expanduser("~/claude-wrapped"))
    ap.add_argument("--tz")
    ap.add_argument("--name")
    ap.add_argument("--year")
    ap.add_argument("--claude-dir", help="Claude Code data folder (default: $CLAUDE_CONFIG_DIR or ~/.claude)")
    ap.add_argument("--share", action="store_true", help="hide personal details (projects, quotes, timezone)")
    ap.add_argument("--no-open", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out_dir, exist_ok=True)
    stats = os.path.join(a.out_dir, "stats.json")
    page = os.path.join(a.out_dir, "wrapped-share.html" if a.share else "wrapped.html")
    topics = os.path.join(a.out_dir, "topics.json")
    scan = [sys.executable, os.path.join(HERE, "scan.py"), "-o", stats,
            "--digest", os.path.join(a.out_dir, "digest.json")]
    if os.path.exists(topics):
        scan += ["--topics", topics]
    for flag in ("tz", "name", "year", "claude_dir"):
        if getattr(a, flag):
            scan += [f"--{flag.replace('_', '-')}", str(getattr(a, flag))]
    subprocess.run(scan, check=True)
    build = [sys.executable, os.path.join(HERE, "build.py"), stats, "-o", page] + (["--share"] if a.share else [])
    subprocess.run(build, check=True)
    print(f"\nYour Wrapped is ready: {page}")
    if not a.no_open:
        webbrowser.open("file://" + page)


if __name__ == "__main__":
    main()
