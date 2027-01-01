#!/usr/bin/env node
// Turns a game review (findings.json, ways.json, fixes-*.json, pictures) into one HTML page, made for a phone: per finding the title,
// the impact, before and after, and a Yes/No with a comment. The answers are saved in the page's own database (answers/<finding id>,
// { do: 'yes' | 'no' | '', comment }) once it is an artifact that declares `db`; opened as a file, the page says that it cannot save.
//   node scripts/game-gaps/report.mjs <run dir>           check the files, then write <run dir>/report.html
//   node scripts/game-gaps/report.mjs --check <run dir>   check only
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const dir = args.find((a) => !a.startsWith('--'));
if (!dir) { console.error('usage: report.mjs [--check] <run dir>'); process.exit(2); }

const KINDS = { logic: 'Logic', fairness: 'Fairness', connection: 'Connection', text: 'Text', ui: 'Screen', improvement: 'Improvement' };
const SEVERITIES = { high: 'High', medium: 'Medium', low: 'Low' };
const PROOFS = { played: 'Seen while playing', computed: 'Worked out over all questions', read: 'Only read in the code' };
const STATUSES = { new: 'New', known: 'Already known', 'built-not-live': 'Fixed, not live yet' };
const COSTS = ['small', 'medium', 'large'];
const LIMITS = { title: 60, impact: 110, short: 125, note: 50 }; // characters: he reads this on a phone

const read = (file) => JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
const errors = [];
const must = (ok, message) => { if (!ok) errors.push(message); };

const review = read('findings.json');
const ways = existsSync(path.join(dir, 'ways.json')) ? read('ways.json') : [];
must(ways.length, 'ways.json is missing or empty');
const fixes = new Map();
for (const file of readdirSync(dir).filter((f) => /^fixes-.+\.json$/.test(f)).sort()) {
  for (const fix of read(file).fixes) {
    must(!fixes.has(fix.id), `${fix.id}: two fixes`);
    fixes.set(fix.id, fix);
  }
}
const ids = new Set();
for (const f of review.findings) {
  must(!ids.has(f.id), `${f.id}: used twice`);
  ids.add(f.id);
  for (const key of ['title', 'impact', 'steps', 'seen', 'why']) must(f[key], `${f.id}: no ${key}`);
  for (const [key, known] of [['kind', KINDS], ['severity', SEVERITIES], ['proof', PROOFS], ['status', STATUSES]]) must(known[f[key]], `${f.id}: ${key} "${f[key]}"`);
  for (const key of ['title', 'impact']) must(!(f[key]?.length > LIMITS[key]), `${f.id}: ${key} has ${f[key]?.length} characters, at most ${LIMITS[key]}`);
  must(f.ways?.length, `${f.id}: no ways`);
  must(typeof f.complex === 'boolean', `${f.id}: complex is not true or false`);
  for (const p of f.now ?? []) must(existsSync(path.join(dir, p)), `${f.id}: ${p} is missing`);
}
for (const [id, fix] of fixes) {
  must(ids.has(id), `fix for unknown finding ${id}`);
  must(fix.reject || (fix.fix && COSTS.includes(fix.cost)), `${id}: a fix needs "fix" and cost ${COSTS.join(' | ')}, or a "reject"`);
  if (!fix.reject) {
    must(fix.short && fix.short.length <= LIMITS.short, `${id}: "short" is missing or longer than ${LIMITS.short} characters`);
    must(['yes', 'no'].includes(fix.advice), `${id}: advice is not yes or no`);
    for (const side of ['now', 'after']) {
      const c = fix.compare?.[side];
      must(c && !c.shot !== !c.value, `${id}: compare.${side} needs a shot or a value`);
      must(c?.note && c.note.length <= LIMITS.note, `${id}: compare.${side}.note is missing or longer than ${LIMITS.note} characters`);
      if (c?.shot) must(existsSync(path.join(dir, c.shot)), `${id}: ${c.shot} is missing`);
    }
  }
  for (const p of fix.after ?? []) must(existsSync(path.join(dir, p)), `${id}: ${p} is missing`);
}
if (!checkOnly) for (const id of ids) must(fixes.has(id), `${id}: no fix`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
if (checkOnly) { console.log(`ok: ${ids.size} findings, ${fixes.size} fixes`); process.exit(0); }

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// PNG screenshots of a phone are large: JPEG at most 1000 px wide keeps the page quick to open on a phone.
const browser = await chromium.launch({ executablePath: process.env.GAME_GAPS_CHROME || (process.platform === 'linux' ? '/opt/pw-browsers/chromium' : undefined) });
const page = await browser.newPage();
async function embed(file) {
  const bytes = readFileSync(path.join(dir, file));
  if (file.endsWith('.mp4')) return `data:video/mp4;base64,${bytes.toString('base64')}`;
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const scale = Math.min(1, 1000 / img.width), c = document.createElement('canvas');
    c.width = img.width * scale; c.height = img.height * scale;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  }, `data:image/png;base64,${bytes.toString('base64')}`);
}
const media = async (files, label) => (await Promise.all((files ?? []).map(async (f) => {
  const src = await embed(f);
  return f.endsWith('.mp4') ? `<video controls playsinline preload="metadata" src="${src}"></video>` : `<img alt="${esc(label)}" src="${src}">`;
}))).join('');

const order = Object.keys(SEVERITIES);
const kept = review.findings.filter((f) => !fixes.get(f.id).reject).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
const rejected = review.findings.filter((f) => fixes.get(f.id).reject);

const SIDES = { now: 'Before', after: 'After' };
const side = async (x, name) => {
  const c = x.compare[name];
  let picture = c.shot && await media([c.shot], `${SIDES[name]}: ${c.note}`);
  if (c.crop) { // show the part that matters; a tap opens the whole picture
    const [x0, y0, w, h] = c.crop, png = readFileSync(path.join(dir, c.shot)), width = png.readUInt32BE(16), height = png.readUInt32BE(20);
    picture = `<div class="crop" style="aspect-ratio:${w}/${h}">${picture.replace('<img ', `<img style="width:${(100 * width) / w}%;transform:translate(${(-100 * x0) / width}%,${(-100 * y0) / height}%)" `)}</div>`;
  }
  const body = picture || `<strong class="value">${esc(c.value)}</strong>`;
  return `<figure class="${name}"><figcaption>${SIDES[name]}</figcaption>${body}<p>${esc(c.note)}</p></figure>`;
};
const card = async (f) => {
  const x = fixes.get(f.id), id = esc(f.id), used = [x.compare.now.shot, x.compare.after.shot];
  const more = [];
  for (const [name, files] of [['Before', f.now], ['After', x.after]]) {
    const html = await media((files ?? []).filter((p) => !used.includes(p)), `${name}: ${f.title}`);
    if (html) more.push(`<figure><figcaption>${name}</figcaption>${html}</figure>`);
  }
  return `<article id="${id}" data-finding="${id}"><p class="meta"><b class="sev ${f.severity}">${SEVERITIES[f.severity]}</b>${id}</p>
<h2>${esc(f.title)}</h2><p class="impact">${esc(f.impact)}</p>
<div class="pair">${await side(x, 'now')}${await side(x, 'after')}</div>
<p class="fix"><b>Fix</b> ${esc(x.short)}</p>
<fieldset><legend>Do it? <span>My advice: ${x.advice}</span></legend>
<button type="button" data-do="yes" aria-pressed="false">Yes</button><button type="button" data-do="no" aria-pressed="false">No</button></fieldset>
<textarea id="comment-${id}" rows="1" maxlength="2000" placeholder="Comment for Claude" aria-label="Comment on ${esc(f.title)}"></textarea><p class="saved" role="status"></p>
<details><summary>Details</summary>
<p>${esc(f.seen)}</p><p>${esc(f.why)}</p><p><b>Full fix.</b> ${esc(x.fix)}</p>
${more.length ? `<div class="pair">${more.join('')}</div>` : ''}${x.afterNote ? `<p>${esc(x.afterNote)}</p>` : ''}
${x.alternative ? `<p><b>Other option.</b> ${esc(x.alternative)}</p>` : ''}${x.risk ? `<p><b>Risk.</b> ${esc(x.risk)}</p>` : ''}
<p><b>Work.</b> ${esc(x.cost)}${x.built ? ', built and tried in a copy' : ''}. <b>Proof.</b> ${PROOFS[f.proof]}.${f.status === 'new' ? '' : ` ${STATUSES[f.status]}.`} <b>Where.</b> ${esc(f.ways.join(', '))}.</p>
${x.alsoFixes?.length ? `<p><b>Also settles.</b> ${esc(x.alsoFixes.join(', '))}</p>` : ''}</details></article>`;
};
const cards = [];
for (const f of kept) cards.push(await card(f));
await browser.close();

const list = (items) => `<ul>${items.map((i) => `<li>${esc(typeof i === 'string' ? i : JSON.stringify(i))}</li>`).join('')}</ul>`;
const fold = (title, body) => `<details class="rest"><summary>${title}</summary>${body}</details>`;
const name = esc(review.name ?? review.game);
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}: gaps and fixes</title><meta name="claude:search" content="Review of one trivia game to decide on: each finding has a title, its impact, a picture before and after the fix, Yes and No buttons and a comment field. Answers are saved for Claude to read. Dark, orange accent.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;600;700&family=Russo+One&display=swap"><style>
:root{color-scheme:dark;--bg:#101010;--card:#1c1c1e;--field:#232327;--line:#ffffff2b;--ink:#f5f3ef;--soft:#aaa8a2;--brand:#ff6a1a;--on:#201005}
*{box-sizing:border-box;min-width:0}html{scroll-padding-top:12px}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 'Chakra Petch',system-ui,sans-serif;overflow-x:clip}
main{max-width:720px;margin:0 auto;padding:24px 16px 120px}h1,h2,.value{font-family:'Russo One','Chakra Petch',sans-serif;font-weight:400;line-height:1.15;letter-spacing:.3px}h1{font-size:30px;margin:0 0 6px}h2{font-size:21px;margin:0}p{margin:8px 0}
.sub,figcaption,figure p,legend span,.saved,summary{color:var(--soft)}button,textarea{font:inherit;color:inherit}button{cursor:pointer}:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
nav{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:6px;margin:16px 0 24px}nav a{display:grid;place-items:center;height:44px;border:1px solid var(--line);border-radius:10px;color:var(--ink);text-decoration:none;font-weight:600;font-size:15px}nav a.yes{background:var(--brand);border-color:var(--brand);color:var(--on)}nav a.no{color:var(--soft);text-decoration:line-through}nav a.note{border-color:var(--brand)}
article{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin:0 0 20px}.meta{margin:0 0 8px;color:var(--soft);font-size:14px;display:flex;gap:8px;align-items:center}.sev{border:1px solid var(--line);border-radius:99px;padding:1px 10px;font-weight:600}.sev.high{background:var(--brand);border-color:var(--brand);color:var(--on)}.sev.medium{border-color:var(--brand);color:#ff8a3d}
.impact{margin:6px 0 14px}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:start}figure{margin:0}figcaption{font-weight:600;font-size:14px;margin-bottom:4px}.after figcaption{color:#ff8a3d}figure p{font-size:14px;line-height:1.3;margin:6px 0 0}
img,video{display:block;width:100%;border-radius:10px;border:1px solid var(--line);margin-bottom:6px}.crop{overflow:hidden;position:relative;border:1px solid var(--line);border-radius:10px}.crop img{position:absolute;inset:0 auto auto 0;max-width:none;border:0;border-radius:0;margin:0}.after .crop{border-color:var(--brand)}img{cursor:zoom-in}.after>img{border-color:var(--brand)}.value{display:grid;place-items:center;min-height:120px;border:1px solid var(--line);border-radius:10px;font-size:38px;background:var(--field)}.after .value{color:var(--brand);border-color:var(--brand)}
.fix{margin:14px 0}.fix b{color:#ff8a3d;margin-right:4px}fieldset{border:0;padding:0;margin:0;display:grid;grid-template-columns:1fr 1fr;gap:10px}legend{padding:0;margin-bottom:6px;font-weight:600}legend span{font-weight:400;font-size:14px;margin-left:6px}
fieldset button{height:48px;border-radius:12px;border:1px solid var(--line);background:var(--field);font-weight:700}button[data-do=yes][aria-pressed=true]{background:var(--brand);border-color:var(--brand);color:var(--on)}button[data-do=no][aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:#101010}
textarea{display:block;width:100%;min-height:48px;margin-top:10px;padding:11px 12px;border:1px solid var(--line);border-radius:12px;background:var(--bg);resize:none;field-sizing:content}textarea::placeholder{color:var(--soft)}.saved{font-size:14px;margin:4px 0 0;min-height:20px}summary{cursor:pointer;min-height:44px;display:flex;align-items:center}summary::before{content:'+';width:18px}[open]>summary::before{content:'–'}details{font-size:15px}.rest{border-top:1px solid var(--line)}
table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:8px 8px 8px 0;border-bottom:1px solid var(--line)}li{margin:6px 0}
#bar{position:fixed;inset:auto 0 0;background:#161616;border-top:1px solid var(--line);padding:10px 16px calc(10px + env(safe-area-inset-bottom))}#bar div{max-width:688px;margin:auto;display:flex;gap:12px;align-items:center;justify-content:space-between}#bar button{flex:none;height:44px;padding:0 18px;border:0;border-radius:99px;background:var(--brand);color:var(--on);font-weight:700}
dialog{width:100%;max-width:100%;height:100%;max-height:100%;margin:0;border:0;padding:0;background:#000000f2;color:var(--ink)}dialog img{width:auto;max-width:min(100%,560px);max-height:calc(100% - 64px);margin:0 auto;border:0;cursor:zoom-out}dialog p{height:56px;margin:0;display:grid;place-items:center}[hidden]{display:none!important}</style></head><body><main>
<h1>${name}</h1><p class="sub">${kept.length} findings. Answer Yes or No, add a comment where you like. Everything is saved by itself. Nothing in the game has changed yet.</p>
<nav aria-label="Findings">${kept.map((f) => `<a href="#${esc(f.id)}" aria-label="${esc(f.title)}">${esc(f.id.replace(/^G0?/, ''))}</a>`).join('')}</nav>
${cards.join('\n')}
${fold('Ways of playing', `<table><tbody>${ways.map((w) => `<tr><td>${esc(w.way)}</td><td>${w.exists ? (w.played ? 'Played' : 'Not played') : 'Does not exist'}${w.note ? `. ${esc(w.note)}` : ''}</td></tr>`).join('')}</tbody></table>`)}
${review.fine?.length ? fold('Checked and fine', list(review.fine)) : ''}${review.notTried?.length ? fold('Not tried', list(review.notTried)) : ''}
${rejected.length ? fold('Looked like a gap, but is not', list(rejected.map((f) => `${f.title}: ${fixes.get(f.id).reject}`))) : ''}
</main><div id="bar"><div><span id="count" role="status"></span><button type="button" id="next">Next</button></div></div>
<dialog id="zoom" aria-label="Picture"><p></p><img alt=""></dialog>
<script>{${clientScript()}}</script></body></html>`;
writeFileSync(path.join(dir, 'report.html'), html);
console.log(`${path.join(dir, 'report.html')} (${(statSync(path.join(dir, 'report.html')).size / 1e6).toFixed(1)} MB, ${kept.length} findings, ${rejected.length} rejected)`);

function clientScript() {
  return readFileSync(new URL('./report-page.js', import.meta.url), 'utf8');
}
