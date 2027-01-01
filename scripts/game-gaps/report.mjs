#!/usr/bin/env node
// Turns a game review (findings.json, ways.json, fixes-*.json, pictures) into one HTML page with the pictures inside, made for a phone.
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
  for (const key of ['title', 'steps', 'seen', 'why']) must(f[key], `${f.id}: no ${key}`);
  for (const [key, known] of [['kind', KINDS], ['severity', SEVERITIES], ['proof', PROOFS], ['status', STATUSES]]) must(known[f[key]], `${f.id}: ${key} "${f[key]}"`);
  must(f.ways?.length, `${f.id}: no ways`);
  must(typeof f.complex === 'boolean', `${f.id}: complex is not true or false`);
  for (const p of f.now ?? []) must(existsSync(path.join(dir, p)), `${f.id}: ${p} is missing`);
}
for (const [id, fix] of fixes) {
  must(ids.has(id), `fix for unknown finding ${id}`);
  must(fix.reject || (fix.fix && COSTS.includes(fix.cost)), `${id}: a fix needs "fix" and cost ${COSTS.join(' | ')}, or a "reject"`);
  must(fix.reject || fix.after?.length || fix.afterNote, `${id}: no picture after and no afterNote`);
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

const card = async (f) => {
  const x = fixes.get(f.id);
  const now = await media(f.now, `Now: ${f.title}`), after = await media(x.after, `After: ${f.title}`);
  return `<article id="${esc(f.id)}"><p class="meta"><span class="sev ${f.severity}">${SEVERITIES[f.severity]}</span> ${KINDS[f.kind]}${f.status === 'new' ? '' : ` · ${STATUSES[f.status]}`}</p>
<h3>${esc(f.id)}. ${esc(f.title)}</h3><p class="ways">${esc(f.ways.join(', '))}</p>
<p>${esc(f.seen)}</p><p><b>Why it matters.</b> ${esc(f.why)}</p>
<p class="fix"><b>Fix.</b> ${esc(x.fix)}</p>
${now || after ? `<div class="pair">${now ? `<figure><figcaption>Now</figcaption>${now}</figure>` : ''}${after ? `<figure class="after"><figcaption>After the fix</figcaption>${after}</figure>` : ''}</div>` : ''}
${x.afterNote ? `<p>${esc(x.afterNote)}</p>` : ''}
<details><summary>How sure, cost and other options</summary><p><b>Proof:</b> ${PROOFS[f.proof]}. ${esc(f.steps)}</p>
<p><b>Work:</b> ${esc(x.cost)}${x.built ? ', already built and tried in a copy' : ''}.${x.risk ? ` <b>Risk:</b> ${esc(x.risk)}` : ''}</p>
${x.alternative ? `<p><b>Other option:</b> ${esc(x.alternative)}</p>` : ''}${x.alsoFixes?.length ? `<p><b>Also settles:</b> ${esc(x.alsoFixes.join(', '))}</p>` : ''}
<p class="code">${esc([...(f.where ?? []), x.how].filter(Boolean).join(' · '))}</p></details></article>`;
};
const cards = [];
for (const f of kept) cards.push(await card(f));
await browser.close();

const list = (items) => `<ul>${items.map((i) => `<li>${esc(typeof i === 'string' ? i : JSON.stringify(i))}</li>`).join('')}</ul>`;
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(review.name ?? review.game)}: gaps and fixes</title><meta name="claude:search" content="Review report of one trivia game: a table of findings, then each finding with a screenshot of the game now and after the proposed fix, and a list of what was checked."><style>
:root{color-scheme:light dark;--bg:light-dark(#f6f5f2,#141517);--card:light-dark(#fff,#1e2023);--ink:light-dark(#1c1b19,#eeece7);--soft:light-dark(#65615a,#a5a29b);--line:light-dark(#dedad2,#34373b);--accent:light-dark(#b8480f,#ff9557);--high:light-dark(#b3261e,#ff8a80);--medium:light-dark(#8a5a00,#f0bd5b);--low:light-dark(#4b5f4f,#a3c2a8)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:820px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:26px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:40px 0 12px}h3{font-size:18px;line-height:1.3;margin:4px 0}p{margin:8px 0}a{color:inherit}
article{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:16px 0;scroll-margin-top:12px}.meta,.ways,.code,figcaption,.sub{color:var(--soft);font-size:14px}.meta{margin:0}.ways{margin:0 0 8px}
.sev{font-weight:700}.high{color:var(--high)}.medium{color:var(--medium)}.low{color:var(--low)}.fix{border-left:3px solid var(--accent);padding-left:12px}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0;align-items:start}figure{margin:0;min-width:0}figcaption{font-weight:600;margin-bottom:6px}.after figcaption{color:var(--accent)}
img,video{display:block;width:100%;border-radius:8px;border:1px solid var(--line);margin-bottom:8px}img{cursor:zoom-in}figure.big{grid-column:1/-1}figure.big img{cursor:zoom-out}
table{width:100%;border-collapse:collapse;font-size:15px}td,th{text-align:left;vertical-align:top;padding:8px 8px 8px 0;border-bottom:1px solid var(--line)}th{color:var(--soft);font-weight:600;font-size:14px}
summary{cursor:pointer;padding:10px 0;color:var(--soft)}.code{overflow-wrap:anywhere}li{margin:6px 0}</style></head><body><main>
<h1>${esc(review.name ?? review.game)}: gaps and fixes</h1><p class="sub">${esc(review.date ?? '')} Nothing in the game has changed: these are proposals. Tap a picture to enlarge it.</p>
${review.summary ? `<p>${esc(review.summary)}</p>` : ''}
<h2>All findings</h2><table><thead><tr><th>Finding</th><th>Weight</th><th>Work</th></tr></thead><tbody>${kept.map((f) => `<tr><td><a href="#${esc(f.id)}">${esc(f.id)}. ${esc(f.title)}</a></td><td class="${f.severity}">${SEVERITIES[f.severity]}</td><td>${esc(fixes.get(f.id).cost)}</td></tr>`).join('')}</tbody></table>
<h2>One by one</h2>${cards.join('\n')}
<h2>Ways of playing</h2><table><tbody>${ways.map((w) => `<tr><td>${esc(w.way)}</td><td>${w.exists ? (w.played ? 'Played' : 'Not played') : 'Does not exist'}${w.note ? `. ${esc(w.note)}` : ''}</td></tr>`).join('')}</tbody></table>
${review.fine?.length ? `<h2>Checked and fine</h2>${list(review.fine)}` : ''}${review.notTried?.length ? `<h2>Not tried</h2>${list(review.notTried)}` : ''}
${rejected.length ? `<h2>Looked like a gap, but is not</h2>${list(rejected.map((f) => `${f.title}: ${fixes.get(f.id).reject}`))}` : ''}
</main><script>document.addEventListener('click',(e)=>{if(e.target.tagName==='IMG')e.target.closest('figure').classList.toggle('big')})</script></body></html>`;
writeFileSync(path.join(dir, 'report.html'), html);
console.log(`${path.join(dir, 'report.html')} (${(statSync(path.join(dir, 'report.html')).size / 1e6).toFixed(1)} MB, ${kept.length} findings, ${rejected.length} rejected)`);
