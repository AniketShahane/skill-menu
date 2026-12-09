#!/usr/bin/env python3
"""One command: scan your local Claude Code data, build the Wrapped page, open it.

  python3 wrapped.py [--out-dir ~/claude-wrapped] [--tz America/New_York] [--name Alex] [--claude-dir DIR] [--share] [--no-open]
"""
import argparse
import glob
import json
import os
import socket
import subprocess
import sys
import time
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))


def open_page(page):
    """Open the page in the user's own browser.

    Over VS Code Remote, $BROWSER sends links to the laptop's browser, which cannot read a
    file:// path on the remote machine. So serve the folder on localhost (VS Code forwards the
    port) and open that link. Background jobs can hold a stale VS Code socket, so try each one.
    """
    helper = os.environ.get("BROWSER", "")
    if "vscode" not in helper:  # $BROWSER can be unset or "true"; look for the helper on disk
        found = glob.glob(os.path.expanduser("~/.vscode-server/cli/servers/*/server/bin/helpers/browser.sh"))
        helper = max(found, key=os.path.getmtime) if found else ""
    socks = sorted(glob.glob(f"/run/user/{os.getuid()}/vscode-ipc-*.sock"),
                   key=os.path.getmtime, reverse=True) if helper else []
    if not helper or not socks:
        webbrowser.open("file://" + page)
        return
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1",
                      "--directory", os.path.dirname(page)],
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    for _ in range(30):  # wait up to 3 s for the server
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.1).close()
            break
        except OSError:
            time.sleep(0.1)
    url = f"http://localhost:{port}/{os.path.basename(page)}"
    for hook in [os.environ.get("VSCODE_IPC_HOOK_CLI", "")] + socks:
        env = dict(os.environ, VSCODE_IPC_HOOK_CLI=hook)
        if subprocess.run([helper, url], env=env, capture_output=True).returncode == 0:
            print(f"Opened {url}")
            return
    print(f"Could not open a browser. Open this link: {url}")


def retention_tip(claude_dir):
    """Transcripts feed the tools and tokens slides; Claude Code deletes them after cleanupPeriodDays."""
    days = 30
    for name in ("settings.json", "settings.local.json"):
        try:
            with open(os.path.join(claude_dir, name)) as fh:
                days = json.load(fh).get("cleanupPeriodDays", days)
        except (OSError, ValueError, AttributeError):
            pass
    if isinstance(days, (int, float)) and days < 365:
        print(f"Tip: Claude Code keeps session transcripts for {days:g} days, so tools and tokens cover only that window.\n"
              '     For a full year next time, add "cleanupPeriodDays": 365 to ~/.claude/settings.json.')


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
    retention_tip(a.claude_dir or os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"))
    if not a.no_open:
        open_page(page)


if __name__ == "__main__":
    main()
