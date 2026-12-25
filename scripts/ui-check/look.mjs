#!/usr/bin/env node
// Look at changed screens before they are handed over (owner, 2026-12-25: "check on various screens and see how they
// look"). Opens each route on a running app at the five hand-over sizes (lib/viewports.mjs HANDOVER: small phone, phone,
// phone sideways, tablet, computer), runs the ui-check layout scan in every state and leaves one picture per state.
// Used by the frontend-engine agent and by gate 2 of the pipeline (scripts/team/qa.mjs). Logged out; starts no servers.
//
//   node scripts/ui-check/look.mjs --at /wordle,/privacy [--url http://localhost:5173] [--out <dir>] [--sizes a,b]
//     [--click "<selector>"]...   then click this, scan again (once per --click, in order: a window, a tab, a menu)
//     [--no-play]                 games: the idle screen only (default: idle, playing, a wrong answer, the end)
//
//     [--json <file>]             the findings as data too ({ rule, route, selector, … }), for scripts/team/qa.mjs
//   In Git Bash write the routes without the first slash (--at wordle,privacy; / alone is `home`): it turns /wordle into a Windows path.
//
// Prints one line per finding: rule · route · size · state · selector: measured (expected). Exit 0 clean, 1 findings,
// 2 usage or a screen that could not be opened. The full audit stays `run.mjs`; this is its quick look at a few screens.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function parseArgs(argv) {
  const o = { url: 'http://localhost:5173', at: [], sizes: null, out: null, clicks: [], play: true, json: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (argv[i + 1] == null) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--url') o.url = next().replace(/\/$/, '');
    else if (a === '--at') o.at.push(...next().split(',').map((s) => s.trim()).filter(Boolean).map((s) => (s === 'home' ? '/' : s.startsWith('/') ? s : `/${s}`)));
    else if (a === '--sizes') o.sizes = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--out') o.out = next();
    else if (a === '--click') o.clicks.push(next());
    else if (a === '--no-play') o.play = false;
    else if (a === '--json') o.json = next();
    else throw new Error(`unknown option ${a}`);
  }
  if (!o.at.length) throw new Error('--at <route>[,<route>] is required');
  const path = o.at.find((r) => r.includes(':'));
  if (path) throw new Error(`"${path}" is a file path, not a route (Git Bash rewrites /wordle): write --at wordle`);
  return o;
}

/** Same finding at several sizes or in several states → one line. */
export function groupFindings(list) {
  const by = new Map();
  for (const f of list) {
    const key = [f.rule, f.route, f.selector].join('|');
    if (!by.has(key)) by.set(key, { ...f, where: [] });
    const w = `${f.size} ${f.state}`;
    if (!by.get(key).where.includes(w)) by.get(key).where.push(w);
  }
  return [...by.values()];
}
export const lineOf = (g) => `${g.rule} · ${g.route} · ${g.where.slice(0, 6).join(', ')}${g.where.length > 6 ? ` +${g.where.length - 6}` : ''} · ${g.selector}: ${g.measured} (expected ${g.expected})`;

export async function look({ url, at, sizes, out, clicks = [], play = true }) {
  // Its crops belong to this look, never to a run of the audit: a run id of its own keeps `latest` and the kept runs alone.
  process.env.UI_CHECK_RUN ||= `../look/${Date.now()}`;
  const { chromium } = await import('@playwright/test');
  const { createAudit } = await import('./lib/fixtures.mjs');
  const { VIEWPORTS, HANDOVER, contextOptions } = await import('./lib/viewports.mjs');
  const { playableGames } = await import('./lib/guest.mjs');
  const { adapterFor } = await import('./games/index.mjs');
  const driver = await import('./lib/game-driver.mjs');
  const { capture } = await import('./lib/capture.mjs');
  const { fiberReader } = await import('./lib/fiber.mjs');
  const { tap } = await import('./lib/person.mjs');
  const ids = sizes || HANDOVER;
  for (const id of ids) if (!VIEWPORTS[id]) throw new Error(`unknown size "${id}" (known: ${Object.keys(VIEWPORTS).join(', ')})`);
  if (out) mkdirSync(out, { recursive: true });

  const findings = [], errors = [], shots = [], notes = new Set();
  const jobs = at.flatMap((route) => ids.map((size) => ({ route, size })));
  const { pickChannel } = await import('./lib/browser-channel.mjs');
  const browser = await chromium.launch({ channel: pickChannel() });
  // Some game data is refused to a headless browser.
  const ua = await browser.newPage().then(async (p) => { const v = await p.evaluate(() => navigator.userAgent); await p.close(); return v.replace(/HeadlessChrome/g, 'Chrome'); });
  const screen = async ({ route, size }) => {
    const vp = VIEWPORTS[size];
    const context = await browser.newContext({ ...contextOptions(size), userAgent: ua, baseURL: url });
    const page = await context.newPage();
    const cap = capture(page), fiber = fiberReader(page);
    const audit = await createAudit(page, { title: `[LOOK] ${route} ${size}`, project: { name: `look@${size}`, use: {} }, attach: async () => {} }, { vp });
    let status = null;
    page.on('response', (r) => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status(); });
    page.on('pageerror', (e) => errors.push(`${route} ${size}: the page threw ${String((e && e.message) || e).split('\n')[0].slice(0, 200)}`));
    let taken = 0;
    const collect = (state) => {
      for (const w of audit.warnings.splice(0)) notes.add(`${w.rule} · ${route} · ${w.selector}: ${w.measured}`);
      for (const v of audit.violations.slice(taken)) findings.push({ ...v, route, size, state });
      taken = audit.violations.length;
    };
    const see = async (state, scan = () => audit.layout()) => {
      if (out) {
        const file = path.join(out, `${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}-${size}-${state.replace(' ', '-')}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 70, scale: 'css' });
        shots.push(file);
      }
      await scan();
      collect(state);
    };
    try {
      const game = playableGames().find((g) => g.path === route), adapter = game && adapterFor(game.id);
      await audit.goto(route, { waitFor: game ? '.stage-col .idle' : 'main, .page, .app-shell' });
      if (status >= 400) throw new Error(`HTTP ${status}: there is no such page`);
      if (game) await audit.inView('on opening the game', [{ selector: '.stage-col .idle button.btn-lg', what: 'Play' }]);
      await see('open');
      await audit.scrollCover();
      collect('scrolled');
      for (const [i, sel] of clicks.entries()) {
        await tap(page.locator(sel).filter({ visible: true }).first());
        await page.waitForTimeout(700);
        await see(`click${i + 1}`);
      }
      if (adapter && play && !clicks.length) {
        await driver.startGame(page);
        await audit.inView('after Play', driver.nextNeeds(adapter));
        const ctx = driver.newCtx({ cap, fiber, vp, audit }, 'partial');
        await see('playing', () => driver.scanPlaying(audit, adapter, ctx));
        const misses = adapter.partialMisses ?? (adapter.lives ? Math.max(1, adapter.lives - 1) : 1);
        const { turns } = await driver.playTurns(page, adapter, ctx, { plan: (t) => t >= misses, onFirstFeedback: async (right) => {
          await driver.checkFeedbackInView(audit, adapter, right);
          if (out) await page.screenshot({ path: path.join(out, `${game.id}-${size}-answer.jpg`), type: 'jpeg', quality: 70, scale: 'css' });
        }, onSecondTurn: () => { collect('answer'); return see('second turn', () => driver.scanPlaying(audit, adapter, ctx)); }, onAfterRight: () => driver.scanPlaying(audit, adapter, ctx, { late: true }) });
        driver.checkScanned(audit, adapter, ctx, turns);
        await driver.checkTurns(audit, adapter, turns, { copyRules: false }); // an answer without any message
        collect('answer');
        await driver.waitOver(page, adapter);
        await page.waitForTimeout(2000); // the score counts up and the buttons fade in
        await see('end');
      }
    } catch (e) {
      errors.push(`${route} ${size}: ${status >= 400 ? `the server answered ${status}. ` : ''}${String((e && e.message) || e).split('\n')[0].slice(0, 220)}`);
    } finally {
      await context.close();
    }
  };
  const work = async () => { for (let j; (j = jobs.shift());) await screen(j); };
  try { await Promise.all([work(), work(), work()]); } finally { await browser.close(); }
  return { findings: groupFindings(findings), errors, shots, notes: [...notes] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`look.mjs: ${e.message}`); process.exit(2); }
  try {
    const { findings, errors, shots, notes } = await look(o);
    if (o.json) writeFileSync(o.json, JSON.stringify({ findings, errors }));
    for (const n of notes.slice(0, 10)) console.log(`NOTE ${n}`);
    for (const f of findings) console.log(lineOf(f));
    for (const e of errors) console.log(`ERROR ${e}`);
    console.log(`LOOK: ${findings.length} finding(s), ${errors.length} error(s), ${shots.length} picture(s)${o.out ? ` in ${o.out}` : ''}`);
    process.exit(errors.length ? 2 : findings.length ? 1 : 0);
  } catch (e) { console.error(`look.mjs: ${(e && e.stack) || e}`); process.exit(2); }
}
