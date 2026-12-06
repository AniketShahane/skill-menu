#!/usr/bin/env node
// Screenshot every slide of a built wrapped.html at phone size, and check it.
//
//   node shoot.mjs wrapped.html outdir [--only 3,5] [--scale 2] [--size 430x932] [--forbid word,word]
//
// Writes slide-01.png ... and card.png (the download card) into outdir.
// Exits non-zero on console errors, page errors, placeholder text
// ("undefined", "NaN", ...), text that runs outside the frame (430x932 unless --size),
// a sticker sitting on text, or any --forbid word found in the page source (use it to check --share output).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const roots = [];
  try { roots.push(execSync('npm root -g', { encoding: 'utf8' }).trim()); } catch {}
  roots.push('/usr/local/share/npm-global/lib/node_modules', '/usr/local/lib/node_modules', '/usr/lib/node_modules');
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(name); } catch {}
    for (const root of roots) {
      try { return require(path.join(root, name)); } catch {}
    }
  }
  console.error('Cannot find the "playwright" package. Install it with: npm i -g playwright');
  process.exit(2);
}

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const only = flag('--only', '');
const scale = Number(flag('--scale', '2'));
const size = flag('--size', '430x932');
const forbid = flag('--forbid', '').split(',').map(s => s.trim()).filter(Boolean);
const [htmlPath, outDir = 'shots'] = args;
if (!htmlPath) {
  console.error('usage: node shoot.mjs wrapped.html outdir [--only 3,5] [--scale 2] [--forbid word,word]');
  process.exit(2);
}
const onlySet = new Set(only.split(',').map(Number).filter(Boolean));
fs.mkdirSync(outDir, { recursive: true });

const [W, H] = size.split('x').map(Number);
const problems = [];

const source = fs.readFileSync(htmlPath, 'utf8');
for (const word of forbid) {
  if (source.toLowerCase().includes(word.toLowerCase())) problems.push(`page source contains forbidden text "${word}"`);
}

const { chromium } = loadPlaywright();
let browser;
try {
  browser = await chromium.launch();
} catch {
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
}
const context = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: scale, isMobile: true, hasTouch: true,
});
const page = await context.newPage();
page.on('console', msg => { if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`); });
page.on('pageerror', err => problems.push(`page error: ${err.message}`));
page.on('request', req => {
  if (!req.url().startsWith('file:') && !req.url().startsWith('data:') && !req.url().startsWith('blob:')) {
    problems.push(`network request: ${req.url()}`);
  }
});

await page.goto(pathToFileURL(path.resolve(htmlPath)).href + '?static=1');
await page.waitForFunction(() => window.__wrapped && window.__wrapped.count > 0, null, { timeout: 10000 });
const count = await page.evaluate(() => window.__wrapped.count);
const ids = await page.evaluate(() => window.__wrapped.ids);

for (let i = 0; i < count; i++) {
  if (onlySet.size && !onlySet.has(i + 1)) continue;
  await page.evaluate(n => window.__wrapped.go(n), i);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(120);
  const report = await page.evaluate(([w, h]) => {
    const slide = document.querySelector('.slide:last-of-type');
    const out = { text: slide ? slide.innerText : '', overflow: [] };
    if (!slide) return out;
    for (const el of slide.querySelectorAll('.c *')) {
      if (el.closest('[data-decor]')) continue;
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!hasText && !['CANVAS', 'BUTTON', 'svg'].includes(el.tagName)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.left < -1 || r.right > w + 1 || r.top < -1 || r.bottom > h + 1) {
        out.overflow.push(`${el.tagName.toLowerCase()}.${el.className && el.className.baseVal === undefined ? el.className : ''} "${(el.textContent || '').trim().slice(0, 40)}" [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`);
      }
    }
    // The peak-hour label must sit inside the clock's inner ring (the first circle in its svg).
    const lab = slide.querySelector('.clock .mid b');
    if (lab){
      const ck = slide.querySelector('.clock').getBoundingClientRect(), r = ck.width * Number(slide.querySelector('.clock svg circle').getAttribute('r')) / 300, cx = ck.left + ck.width / 2, cy = ck.top + ck.height / 2;
      const lr = lab.getBoundingClientRect(), far = Math.max(...[[lr.left, lr.top], [lr.right, lr.top], [lr.left, lr.bottom], [lr.right, lr.bottom]].map(([px, py]) => Math.hypot(px - cx, py - cy)));
      if (far > r) out.overflow.push(`clock label "${lab.textContent}" pokes out of the inner ring (${Math.round(far)} > ${Math.round(r)}px)`);
    }
    // Stickers (.stk, .badge) must not sit on text. Big one-line type is measured by its ink,
    // other text by its line boxes; the sticker box is shrunk a little for its round or tilted shape.
    out.stickers = [];
    const sr = slide.getBoundingClientRect();
    for (const st of slide.querySelectorAll('.stk, .badge')){
      const o = window.__wrapped.offsetIn(st, slide); if (!o) continue;
      const w = st.offsetWidth, hh = st.offsetHeight, ins = Math.min(w, hh) * .12;
      const S = {l: o[0] + ins, t: o[1] + ins, r: o[0] + w - ins, b: o[1] + hh - ins};
      const boxes = [];
      for (const el of slide.querySelectorAll('.c *, .rep')){
        if (st.contains(el) || el.closest('.stk, .badge, .drum, .hint')) continue;
        const own = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim());
        const big = parseFloat(getComputedStyle(el).fontSize) >= 40 && getComputedStyle(el).whiteSpace === 'nowrap';
        if (big && own.length && !el.children.length){ const k = window.__wrapped.ink(el, slide); if (k) boxes.push([k, el]); continue; }
        for (const n of own){
          const rg = document.createRange(); rg.selectNodeContents(n);
          for (const r of rg.getClientRects()) boxes.push([{l: r.left - sr.left, t: r.top - sr.top + r.height * .15, r: r.right - sr.left, b: r.bottom - sr.top - r.height * .15}, el]);
        }
      }
      for (const [k, el] of boxes){
        const ix = Math.min(S.r, k.r) - Math.max(S.l, k.l), iy = Math.min(S.b, k.b) - Math.max(S.t, k.t);
        if (ix > 2 && iy > 2){ out.stickers.push(`"${st.textContent.trim().slice(0, 16)}" sits on "${(el.textContent || '').trim().slice(0, 24)}" (${Math.round(ix)}x${Math.round(iy)}px)`); break; }
      }
    }
    return out;
  }, [W, H]);
  for (const o of report.stickers || []) problems.push(`slide ${String(i + 1).padStart(2, '0')} (${ids[i]}): sticker overlap: ${o}`);
  const label = `slide ${String(i + 1).padStart(2, '0')} (${ids[i]})`;
  const bad = report.text.match(/\b(undefined|NaN|null|Infinity)\b|\[object/);
  if (bad) problems.push(`${label}: placeholder text "${bad[0]}"`);
  for (const o of report.overflow) problems.push(`${label}: outside the frame: ${o}`);
  const file = path.join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
  await page.screenshot({ path: file });
  console.log(`${label} -> ${file}`);
}

const card = await page.evaluate(() => (window.__wrapped.cardDataURL ? window.__wrapped.cardDataURL() : null));
if (card) {
  const file = path.join(outDir, 'card.png');
  fs.writeFileSync(file, Buffer.from(card.split(',')[1], 'base64'));
  console.log(`download card -> ${file}`);
}

await browser.close();
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(`\nOK: ${count} slides, no problems.`);
