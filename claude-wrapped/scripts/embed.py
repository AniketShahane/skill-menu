#!/usr/bin/env python3
"""Rebuild assets/template.html from assets/src/ (template.src.html, style.css) and assets/fonts/ (embedded as base64).

Edit the files in assets/src/, then run: python3 scripts/embed.py
"""
import base64, re, sys
from pathlib import Path
skill = Path(__file__).resolve().parents[1]
srcdir = skill / "assets" / "src"
fonts = skill / "assets" / "fonts"
out = skill / "assets" / "template.html"
FACES = [
    ("Anton", "400", "normal", "anton-latin-400-normal.woff2"),
    ("Unbounded", "700 800", "normal", "unbounded-latin-800-normal.woff2"),
    ("Unbounded", "900", "normal", "unbounded-latin-900-normal.woff2"),
    ("Instrument Serif", "400", "italic", "instrument-serif-latin-400-italic.woff2"),
    ("Space Grotesk", "300 700", "normal", "space-grotesk-latin-wght-normal.woff2"),
    ("JetBrains Mono", "100 800", "normal", "jetbrains-mono-latin-wght-normal.woff2"),
]
css = []
total = 0
for fam, wt, st, fn in FACES:
    raw = (fonts / fn).read_bytes(); total += len(raw)
    css.append('@font-face{font-family:"%s";font-style:%s;font-weight:%s;font-display:block;src:url(data:font/woff2;base64,%s) format("woff2")}' % (fam, st, wt, base64.b64encode(raw).decode()))
src = (srcdir / "template.src.html").read_text(encoding="utf-8")
style = (srcdir / "style.css").read_text(encoding="utf-8")
head = "<style>\n" + style + "</style>\n<!-- Fonts (SIL OFL 1.1), latin subsets from fontsource: Anton, Unbounded, Instrument Serif, Space Grotesk, JetBrains Mono -->\n<style id=\"fonts\">\n" + "\n".join(css) + "\n</style>"
new, n = re.subn(r"<style>.*?</style>(\s*<!-- Fonts.*?</style>)?", lambda m: head, src, count=1, flags=re.S)
assert n == 1
out.write_text(new, encoding="utf-8")
print("fonts %d KB raw, template %d KB" % (total // 1024, len(new) // 1024))
