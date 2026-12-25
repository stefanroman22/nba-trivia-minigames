// Games suite driver: plays one game through one scenario with its adapter (games/<id>.mjs) and asserts the
// GAME_DESIGN_CONSTRAINTS shell contract on the way. Used by specs/games/scenarios.spec.mjs (one test per game ×
// scenario) and specs/games/latency.spec.mjs. The adapter contract is documented in games/index.mjs.
//
// One scenario run (runScenario):
//   open the game (idle shot) → Play (startGame semantics of scripts/qa-browser.mjs) → playing shot →
//   ResizeObserver on .stage-shell → loop adapter.answer (≤ 60 turns) inside audit.motion(watch .stage-shell,
//   .playing-wrap), with an in-page recorder per turn: feedback latency (submitting click/Enter → feedback
//   element in a frame), its copy and colour (Rule 6.0) and banned loss copy (6.3); feedback shot on turn 1 →
//   end: over, end shot, layout, in place vs full-screen GameResult (7.3), score above Play again / Close game
//   (7.0), final score, no popup over the end controls in any frame of the end's first 2.5 s (6.4, recorder armed
//   at Play), every component centred once settled (4.7 / 4.8), no score-line label on a loss (7.1 / 6.3), no
//   banned copy (6.3), adapter.endReveal, stage height constant while playing (6.2),
//   POST …/log-session/ 2xx with the score (solo) → Play again → playing shell → Close game → idle with a
//   cross-fade (scenario `wrong` closes from the end screen instead, so both end buttons are exercised).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { tap } from './person.mjs';
import { L } from './pagemap.mjs';
import { REPO_ROOT } from './run-id.mjs';
import { recordFrames, fadeSummary } from './guest.mjs';
import { mintTokens } from './accounts.mjs';
import { deleteAccountApi, runDigits } from './account.mjs';
import { capPool } from '../games/helpers.mjs';
import { overlap, wrongHue } from './moments.mjs';
import { MODES } from './stack.mjs';
import { CENTRE_TOL, measureInPage, offCentre } from '../../lib/game-shell.mjs';
import { activePorts } from '../../check-core/lib/ports.mjs';

/**
 * `slow-api` allowances for the 4-worker scenario pass only (never in GM-LATENCY-<game>): the session restore
 * `GET /api/me/` on page load answers in ~0.1-0.3 s idle, but four browsers on one local runserver push it past
 * 1 s (same reason as LOCAL_LOAD in lib/guest.mjs for /api/get-users/).
 */
export const GAMES_LOCAL_LOAD = [/^slow GET \S+\/api\/me\/$/, /^slow GET \S+\/api\/get-users\//];

export const SCENARIOS = ['perfect', 'wrong', 'partial', 'timeout', 'giveup', 'daily-lock'];
export const MAX_TURNS = 60;
export const FEEDBACK_BUDGET_MS = 150;

/** Rule 6.3 banned loss announcements (the brief's regex plus the constraint doc's banned strings). */
export const BANNED_LOSS = /out of (guesses|lives|hearts)|no lives left|lives? (are )?gone|game over|run over/i;

/** Games allowed to end on the full-screen GameResult (scripts/game-result-allowlist.json, Rule 7.3). */
const ALLOWLIST = JSON.parse(readFileSync(path.join(REPO_ROOT, 'scripts', 'game-result-allowlist.json'), 'utf8'));
export const endsInPlace = (adapter) => adapter.endsInPlace ?? !Object.prototype.hasOwnProperty.call(ALLOWLIST, adapter.id);

/** Default feedback descriptor: the shell's SubmitGuessPopup portal, with the 6.0 copy rule. */
const feedbackOf = (adapter) => ({ selector: '.feedback-slot > *', copy: true, ...(adapter.feedback || {}) });

/**
 * `test.use({ userAgent: realUserAgent })` in the games specs: the browser's own user agent with "HeadlessChrome"
 * turned into "Chrome". cdn.nba.com (team logos and crests, hotlinked by the app) resets HTTP/2 streams for the
 * headless UA (net::ERR_HTTP2_PROTOCOL_ERROR; the same URL answers 200 with the normal UA), which would put
 * placeholder crests in every shot and a console error in every game. Real visitors never send that UA.
 */
let uaCache = null;
export async function realUserAgent({ browser }, use) {
  if (!uaCache) {
    const ctx = await browser.newContext();
    const ua = await (await ctx.newPage()).evaluate(() => navigator.userAgent);
    await ctx.close();
    uaCache = ua.replace(/HeadlessChrome/g, 'Chrome');
  }
  await use(uaCache);
}

/** Which answers a scenario gives: turn index → correct? */
export function planFor(adapter, scenario) {
  if (scenario === 'perfect') return () => true;
  if (scenario === 'partial') {
    // Limited lives / guesses: spend all but one on misses (adapter.partialMisses overrides the count), then answer right.
    const misses = adapter.partialMisses ?? (adapter.lives ? adapter.lives - 1 : null);
    return misses != null ? (t) => t >= misses : (t) => t % 2 === 0;
  }
  return () => false; // wrong, giveup, timeout, daily-lock: misses
}

/**
 * The adapter's context. `pool(key)` is where adapters read a game's question rows: single player defaults to the
 * HTTP JSON captured by `cap` (games/helpers.mjs capPool); the multiplayer suite passes `online: true` and its own
 * `pool(key, ctx)` built from socket frames.
 */
export function newCtx({ cap, fiber, vp, audit }, scenario, { online = false, pool = null } = {}) {
  const ctx = { cap, fiber, vp, audit, online, scenario, turn: 0, state: {} };
  ctx.pool = pool ? (key) => pool(key, ctx) : (key) => capPool(ctx, key);
  return ctx;
}

// ---------------------------------------------------------------- in-page instruments

function installResizeWatch() {
  // The content box, not .stage-shell: the shell glides to it (Stage's AutoHeight, Rule 3.2), so watching the
  // shell would log one entry per animation frame of a single resize. .stage-inner jumps once, by the true delta.
  // Findings keep the '.stage-shell' selector (same height, minus the shell's border) so they still dedupe.
  const shell = document.querySelector('.stage-inner');
  if (!shell) return false;
  if (window.__gmRO && window.__gmRO.ro) window.__gmRO.ro.disconnect();
  const w = (window.__gmRO = { log: [], turn: 0, h: shell.getBoundingClientRect().height, ro: null });
  // A phase change (end of game) may resize the stage; a resize while still playing may not (Rule 6.2).
  const ending = () => !document.querySelector('.playing-wrap')
    || !!document.querySelector('.playing-wrap .endseq [role="status"], .playing-wrap .scorepanel, .playing-wrap .scorepanel-actions, .exit-link.is-ended, .exit-link.is-report');
  w.ro = new ResizeObserver(() => {
    const h = shell.getBoundingClientRect().height;
    if (w.paused) return; // scanLongest writes other names in for a moment: its change of height is not the game's
    if (Math.abs(h - w.h) > 0.5) { w.log.push({ from: +w.h.toFixed(1), to: +h.toFixed(1), turn: w.turn, ending: ending() }); w.h = h; }
  });
  w.ro.observe(shell);
  return true;
}

/**
 * Arm the feedback recorder for one turn: the last click / Enter before the feedback element shows is the
 * submitting input; the feedback is the first visible element matching `selector`. `sample()` runs from three
 * places: every animation frame, a MutationObserver on the body (so a popup mounted in the same commit the adapter
 * returns in is stamped at that commit, before the next frame ticks), and once more from readFeedback as a
 * catch-up. `at` is only ever set from a real visible match after an input, so a never-shown popup leaves it null.
 */
function armFeedback({ selector, turn }) {
  if (window.__gmFbStop) window.__gmFbStop();
  if (window.__gmRO) window.__gmRO.turn = turn;
  const st = (window.__gmFb = { turn, input: null, at: null, latency: null, text: null, color: null, texts: [] });
  const onInput = (e) => { if (e.type === 'keydown' && e.key !== 'Enter') return; if (st.at === null) st.input = performance.now(); };
  document.addEventListener('click', onInput, true);
  document.addEventListener('keydown', onInput, true);
  // Time of the last DOM mutation seen: the catch-up sample stamps `at` here (when the popup can have appeared),
  // never at read time, which would add the Playwright round trip to the latency.
  let lastMut = null;
  // `stampAt`: null = now (frame / mutation callback); a number = an earlier moment the match is credited to.
  const sample = (stampAt = null) => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().height > 0);
    if (!el) return;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (st.at === null && st.input !== null) {
      st.at = stampAt ?? performance.now();
      st.latency = Math.round(st.at - st.input);
      st.text = text;
      st.color = getComputedStyle(el).color;
    }
    if (text && !st.texts.includes(text) && st.texts.length < 5) st.texts.push(text);
  };
  let raf = 0;
  const tick = () => { sample(); raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
  // Only samples while this turn's feedback is pending (input seen, nothing stamped): no forced layout otherwise.
  const mo = new MutationObserver(() => { lastMut = performance.now(); if (st.at === null && st.input !== null) sample(); });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
  // Catch-up (readFeedback): only a mutation after the input can have shown this turn's popup; with none, a
  // visible match is not credited (it was already there before the input).
  window.__gmFbSample = () => { if (st.at === null && st.input !== null && lastMut !== null && lastMut >= st.input) sample(lastMut); };
  window.__gmFbStop = () => {
    cancelAnimationFrame(raf);
    mo.disconnect();
    document.removeEventListener('click', onInput, true);
    document.removeEventListener('keydown', onInput, true);
    window.__gmFbSample = null;
    window.__gmFbStop = null;
  };
}

/** Stop the recorder after two more frames and one catch-up sample, so an answer that returns in the commit that
 * mounts the popup is still recorded (async: page.evaluate awaits it). → window.__gmFb */
async function readFeedback() {
  // Two frames, capped at 250 ms so a throttled (backgrounded) page cannot hang the read.
  await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 250); });
  if (window.__gmFbSample) window.__gmFbSample();
  if (window.__gmFbStop) window.__gmFbStop();
  return window.__gmFb || null;
}

/**
 * Feedback popup over the end controls (Rule 6.4): sample EVERY animation frame from the moment the end controls
 * first exist (`.scorepanel-actions`, or a full-screen result's buttons) until `windowMs` later. A frame is bad when
 * a `.feedback-slot` child with effective opacity > 0.05 intersects a visible end control (Play again / Close game,
 * the score line). Installed once per game before the first answer, so the final answer is always covered; frames
 * before the end controls exist cost one querySelector. Polling from node is too slow (the bad window is ~0.6 s).
 */
function armEndOverlay(windowMs) {
  if (window.__gmEndOv && window.__gmEndOv.stop) window.__gmEndOv.stop();
  const st = (window.__gmEndOv = { endAt: null, frames: 0, bad: 0, first: null, done: false, stop: null });
  const opacity = (el) => {
    if (getComputedStyle(el).visibility === 'hidden') return 0;
    let o = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= +getComputedStyle(e).opacity;
    return o;
  };
  const box = (el) => { const b = el.getBoundingClientRect(); return { left: +b.left.toFixed(1), top: +b.top.toFixed(1), right: +b.right.toFixed(1), bottom: +b.bottom.toFixed(1) }; };
  const seen = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && opacity(el) > 0.05; };
  const meets = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const resultButtons = () => {
    const inner = document.querySelector('.stage-inner');
    return inner && !inner.querySelector('.playing-wrap') ? [...inner.querySelectorAll('.btn')] : [];
  };
  const ended = () => !!document.querySelector('.scorepanel-actions') || resultButtons().some((b) => /Close game/.test(b.textContent || ''));
  const label = (el) => `${el.matches('.btn') ? 'button' : '.scorepanel-line'} "${(el.textContent || '').replace(/\s+/g, ' ').trim()}"`;
  let raf = 0;
  const tick = () => {
    if (st.endAt === null && ended()) st.endAt = performance.now();
    if (st.endAt !== null) {
      const t = performance.now() - st.endAt;
      if (t > windowMs) { st.done = true; return; }
      st.frames++;
      const pops = [...document.querySelectorAll('.feedback-slot > *')].filter(seen);
      if (pops.length) {
        const controls = [...document.querySelectorAll('.scorepanel-actions .btn, .scorepanel-line, .endseq-slot .btn'), ...resultButtons()].filter(seen);
        let hit = null;
        for (const p of pops) for (const c of controls) if (!hit && meets(box(p), box(c))) hit = { p, c };
        if (hit) {
          st.bad++;
          if (!st.first) st.first = { t: Math.round(t), text: (hit.p.textContent || '').replace(/\s+/g, ' ').trim(), opacity: +opacity(hit.p).toFixed(2), popup: box(hit.p), control: label(hit.c), controlRect: box(hit.c) };
        }
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  st.stop = () => cancelAnimationFrame(raf);
}

function readEndOverlay() {
  const st = window.__gmEndOv;
  if (!st) return null;
  if (st.stop) st.stop();
  return { endAt: st.endAt, frames: st.frames, bad: st.bad, first: st.first, done: st.done };
}

/** How long after the end controls first appear the overlay recorder keeps sampling. */
export const END_OVERLAY_WINDOW_MS = 2500;

/** Start the `feedback-over-end` recorder (once per game, before the first answer). */
export const watchEndOverlay = (page) => page.evaluate(armEndOverlay, END_OVERLAY_WINDOW_MS);

/**
 * Wait until the recorder's window has run out (≤ window + 2.5 s), read it and record `feedback-over-end` when any
 * sampled frame had a popup over an end control. → the record, or null when no recorder was installed.
 */
export async function checkEndOverlay(audit) {
  const page = audit.page;
  await page.waitForFunction(() => !window.__gmEndOv || window.__gmEndOv.done, null, { timeout: END_OVERLAY_WINDOW_MS + 2500 }).catch(() => {});
  const rec = await page.evaluate(readEndOverlay);
  if (rec && rec.bad > 0) {
    const f = rec.first;
    const rect = (b) => `${b.left},${b.top}→${b.right},${b.bottom}`;
    audit.violation('feedback-over-end', {
      selector: '.feedback-slot > *',
      measured: `"${f.text}" (opacity ${f.opacity}) over ${f.control} ${f.t}ms after the end controls appeared (popup ${rect(f.popup)}, control ${rect(f.controlRect)}); ${rec.bad} of ${rec.frames} frames`,
      expected: 'no feedback popup paints over Play again / Close game or the score line (Rule 6.4)',
    });
  }
  return rec;
}

/**
 * Who won: the adapter's own `won(scenario, turns)`, else `perfect`, or `partial` that ended on a right answer (the
 * lives games spend their misses first, then finish the board). Every other scenario is a loss.
 */
export const isWin = (adapter, scenario, turns) => (adapter.won
  ? !!adapter.won(scenario, turns)
  : scenario === 'perfect' || (scenario === 'partial' && turns.length > 0 && !!turns[turns.length - 1].correct));

/** Rule 7.1 / 6.3: a loss carries no label on the end score line (`loss-label`). → the label text or null. */
export async function checkLossLabel(audit, adapter, scenario, turns) {
  const label = await audit.page.evaluate(() => {
    const el = document.querySelector('.stage-inner .scorepanel-label');
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
  });
  if (label !== null && !isWin(adapter, scenario, turns)) {
    audit.violation('loss-label', { selector: '.scorepanel-label', measured: `"${label}" on the end score line after a loss (scenario ${scenario})`, expected: 'a loss shows the points alone, no label (Rule 7.1 / 6.3); a label only on a win' });
  }
  return label;
}

/** Rule 4.7 / 4.8 at an in-place end: every visible component centred on the frame (score line by its ink). */
export async function checkEndCentre(audit, adapter) {
  const row = await audit.page.evaluate(measureInPage);
  if (!row.mounted) return [];
  const bad = offCentre(row.centre);
  for (const c of bad) {
    audit.violation('off-centre', { selector: c.what, measured: `${adapter.id}: ${c.what} is ${c.off}px off centre (by ${c.by}) at the end`, expected: `centred on the game frame within ${CENTRE_TOL[c.by]}px (Rule 4.7 / 4.8)` });
  }
  return row.centre;
}

/** var(--good) / var(--bad) / var(--muted) as computed colours. */
function tokenColors() {
  const out = {};
  for (const t of ['good', 'bad', 'muted', 'brand']) {
    const s = document.createElement('span');
    s.style.color = `var(--${t})`;
    document.body.appendChild(s);
    out[t] = getComputedStyle(s).color;
    s.remove();
  }
  return out;
}

/** Visible text of the stage (innerText skips hidden and display:none content). */
const stageText = (page) => page.evaluate(() => (document.querySelector('.stage-inner') || document.body).innerText.replace(/\s+/g, ' ').trim());

/** End screen geometry for Rule 7.0: score line bottom vs the Play again / Close game row top. */
function endGeometry() {
  const vis = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
  const inner = document.querySelector('.stage-inner');
  const buttons = inner ? [...inner.querySelectorAll('button:not(.exit-link)')].filter((b) => vis(b) && /^(Play again|Close game)$/.test((b.textContent || '').trim())) : [];
  const panel = document.querySelector('.playing-wrap .scorepanel');
  // In place the score line is the ScorePanel's, or (Career Path) a ScoreLine in the status row above the actions.
  const line = document.querySelector('.playing-wrap .scorepanel-line');
  let score = null;
  if (vis(panel)) score = panel.querySelector('.scorepanel-line');
  else if (vis(line) && vis(document.querySelector('.playing-wrap .scorepanel-actions'))) score = line;
  else if (inner && !document.querySelector('.playing-wrap')) {
    // GameResult: the big number (.tnum) row above the buttons.
    score = [...inner.querySelectorAll('.tnum')].find(vis);
    if (score && score.parentElement && score.parentElement !== inner) score = score.parentElement;
  }
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1), left: +b.left.toFixed(1), right: +b.right.toFixed(1) }; };
  const scoreText = score && score.matches('.scorepanel-line')
    ? (score.querySelector('.scorepanel-num')?.textContent || '').trim()
    : (score ? ([...score.querySelectorAll('.tnum')].find(vis) || score).textContent.trim() : null);
  return {
    inPlace: !!document.querySelector('.playing-wrap'),
    panel: vis(panel),
    score: score ? r(score) : null,
    scoreText,
    buttons: buttons.map((b) => ({ text: b.textContent.trim(), ...r(b) })),
  };
}

// ---------------------------------------------------------------- steps

/** Press Play and wait for the playing shell (qa-browser.mjs startGame: Play → .playing-wrap → 1.2 s settle). */
export async function startGame(page) {
  const play = L(page, 'games.playBtn');
  await tap(play);
  await page.waitForSelector('.playing-wrap', { timeout: 30_000 });
  await page.waitForTimeout(1200);
}

/** Wait until no element matches `selector` (an exiting popup from the previous turn), ≤ 3 s. → gone? */
const ANSWER_ROW = [{ selector: '.playing-wrap .gf-inputrow input', what: 'the answer field' }, { selector: '.playing-wrap .gf-inputrow button', what: 'the submit button' }];
/**
 * What the player needs next while playing (audit.inView): the answer field and its button, or the adapter's `next`
 * ([{ selector, what, part?, after? }]; `after: 'wrong'` = only once a guess was made, e.g. a field that opens then).
 */
export const nextNeeds = (adapter, { afterWrong = false } = {}) => (adapter.next || ANSWER_ROW).filter((n) => !n.after || afterWrong).map(({ after, ...n }) => n);
/** What a message may not lie on. The board itself is not in it: some games show the message over it (Rule 6.4). */
const CONTROLS = '.playing-wrap .gf-inputrow input, .playing-wrap .gf-inputrow button, .playing-wrap .scorepanel-actions button, .playing-wrap .exit-link';
/** The start of a game, a wrong answer, Play again: what comes next is on the screen without scrolling. */
export async function checkFeedbackInView(audit, adapter, correct) {
  const fb = feedbackOf(adapter);
  const what = correct ? 'after a right answer' : 'after a wrong answer';
  await audit.page.waitForFunction((sel) => [...document.querySelectorAll(sel)].some((e) => { let o = 1; for (let n = e; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o > 0.9; }), fb.selector, { timeout: 700 }).catch(() => {}); // its entrance
  // An answer that ends the game at once (Career Path) is told by the result line: the shell hides the popup (Rule 6.4).
  const told = await audit.page.evaluate((sel) => ![...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') && !!document.querySelector('.playing-wrap .scorepanel-line'), fb.selector);
  await audit.inView(what, [told ? { selector: '.playing-wrap .scorepanel-line', what: 'the result line', part: 0.9 } : { selector: fb.selector, what: 'the message', part: 0.9 }], { typing: true });
  const under = told ? null : await audit.page.evaluate(overlap, { part: fb.selector, other: CONTROLS });
  if (under > 0.05) audit.violation('message-over-control', { selector: fb.selector, measured: `${what} ${Math.round(under * 100)}% of the message lies on a button or field`, expected: 'the message has room of its own' });
  // A right answer may bring the next round, so only a miss leaves the same field to go on with.
  if (!correct && !adapter.nextAfterWrong) await audit.inView(what, nextNeeds(adapter, { afterWrong: true }), { typing: true });
}

/**
 * The layout scan while playing, then once more with the longest name the data has in the adapter's `longest` places
 * ([{ selector, text }]): a round drawn at random rarely has it, and the layout has to hold for it too.
 */
export async function scanPlaying(audit, adapter, ctx = null, { late = false } = {}) {
  const st = ctx ? ctx.state : {};
  if (late && (!adapter.longest || st.longestSeen)) return; // only for the names that were not on the board before
  await audit.layout({ scope: 'section.stage-col' });
  if (adapter.longest && await scanLongest(audit, adapter.longest, 'section.stage-col')) st.longestSeen = true;
}
/** `not-measured`: the adapter names a longest text, and the place for it was never on the screen while scanning. */
export function checkScanned(audit, adapter, ctx, turns) {
  if (adapter.longest && turns.some((t) => t.correct) && !ctx.state.longestSeen) audit.violation('not-measured', { selector: adapter.longest[0].selector, measured: 'nothing there to put the longest name in, before or after a right answer', expected: 'the layout is also scanned with the longest name' });
}

/** The layout scan of `scope` with other texts in it for a moment: `longest` is [{ selector, text, nth = 0 }]. → were all places there? */
export async function scanLongest(audit, longest, scope) {
  const swap = (list) => audit.page.evaluate((items) => items.map(({ selector, text, nth = 0 }) => {
    const el = [...document.querySelectorAll(selector)].filter((e) => e.getClientRects().length)[nth];
    if (!el) return null;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let best = null;
    for (let n; (n = walk.nextNode());) if (n.parentElement.getClientRects().length && (!best || n.nodeValue.trim().length > best.nodeValue.trim().length)) best = n;
    const was = best ? best.nodeValue : null;
    if (best) best.nodeValue = text;
    return was;
  }), list);
  await audit.page.evaluate(() => { if (window.__gmRO) window.__gmRO.paused = true; });
  const was = await swap(longest);
  const before = audit.violations.length;
  try {
    await audit.page.waitForTimeout(350); // a box that glides to its new height
    await audit.layout({ scope, rules: ['overflow-x', 'clipped', 'card-spill', 'text-over-text', 'row-uneven', 'word-broken', 'squeezed', 'line-gap'] });
    for (const v of audit.violations.slice(before)) v.note = `with the longest name, "${longest[0].text}"${v.note ? `; ${v.note}` : ''}`;
  } finally {
    await swap(longest.map((x, i) => ({ ...x, text: was[i] })).filter((x) => x.text != null));
    await audit.page.waitForTimeout(350);
    await audit.page.evaluate(() => { if (window.__gmRO) window.__gmRO.paused = false; });
  }
  return was.every((x) => x != null);
}

const feedbackGone = (page, selector) => page.waitForFunction((s) => ![...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().height > 0), selector, { timeout: 3000 }).then(() => true, () => false);

/**
 * Play turns until the adapter says over (≤ MAX_TURNS). Records per turn: {correct, truth, feedback:{latency,
 * text, color, texts}}. `stopAfter` ends the loop early (latency test, give-up). `onFirstFeedback` runs once while
 * the first feedback is on screen (the feedback shot), `onSecondTurn` once it is gone: the board with one answer on it, `onAfterRight` the
 * same after the first right answer (a name that only a right answer puts on the board).
 */
export async function playTurns(page, adapter, ctx, { plan, stopAfter = MAX_TURNS, onFirstFeedback, onSecondTurn, onAfterRight } = {}) {
  const fb = feedbackOf(adapter);
  const turns = [];
  let over = false;
  for (let t = 0; t < Math.min(stopAfter, MAX_TURNS) && !over; t++) {
    ctx.turn = t;
    const correct = plan(t);
    if (!(await feedbackGone(page, fb.selector)) && ctx.audit) {
      // Still on screen 3 s into the next turn: the next turn's latency may be read off this element. Noted, not failed.
      ctx.audit.metrics.push({ kind: 'note', label: 'previous feedback still visible after 3 s', value: t + 1, unit: 'turn', route: ctx.audit.route });
    }
    if (t === 1 && onSecondTurn) await onSecondTurn();
    if (onAfterRight && !turns.some((x) => x.wasSeen) && turns.length && turns[turns.length - 1].correct) { turns[turns.length - 1].wasSeen = true; await onAfterRight(); }
    await page.evaluate(armFeedback, { selector: fb.selector, turn: t });
    const shot = t === 0 && onFirstFeedback
      ? page.waitForFunction(() => window.__gmFb && window.__gmFb.at !== null, null, { timeout: 10_000 }).then(() => true, () => false).then((seen) => { ctx.state.firstMessage = seen; return seen ? onFirstFeedback(correct) : null; })
      : null;
    if (shot) shot.catch(() => {}); // it may fail while the answer is still being given: thrown at the await below
    const res = await adapter.answer(page, ctx, { correct });
    if (shot) await shot;
    const rec = await page.evaluate(readFeedback);
    // `correct` / `points` in the result: the adapter overrode the plan for this turn / the popup's "+N" is not constant.
    turns.push({ turn: t, correct: res.correct ?? correct, truth: res.truth ?? null, points: res.points ?? null, meta: res.meta ?? null, expectFeedback: res.feedback !== false, feedback: rec });
    over = !!res.over;
    // Evidence for Rule 6.2: the board right after the first two turns that resized the stage while playing.
    const resized = await page.evaluate(() => (window.__gmRO ? window.__gmRO.log.filter((e) => !e.ending).length : 0));
    if (resized > (ctx.state.resizeSeen || 0) && (ctx.state.resizeSeen || 0) < 2 && ctx.audit) {
      ctx.state.resizeSeen = resized;
      const rel = await ctx.audit.shot(`resized-turn${t + 1}`);
      if (rel) (ctx.state.resizeEvidence ||= []).push(rel);
    }
  }
  return { turns, over };
}

/** Rule 6.0 / 6.3 per turn (copyRules) + feedback presence and latency. Latency is a note metric unless `enforceLatency` (then a timing metric + slow-action violation). */
export async function checkTurns(audit, adapter, turns, { enforceLatency = false, copyRules = true, scenario = '' } = {}) {
  const fb = feedbackOf(adapter);
  const colors = await audit.page.evaluate(tokenColors);
  const lat = [];
  for (const t of turns) {
    const r = t.feedback || {};
    const where = `turn ${t.turn + 1} (${t.correct ? 'right' : 'wrong'})`;
    if (!t.expectFeedback) continue;
    if (r.at == null) {
      audit.violation('feedback-missing', { selector: fb.selector, measured: `no feedback after the answer on ${where}`, expected: 'feedback shown for every answer (Rule 6.1)' });
      continue;
    }
    const late = r.latency - (fb.afterMs || 0);
    lat.push(late);
    if (enforceLatency && late > FEEDBACK_BUDGET_MS) {
      audit.violation('slow-action', { selector: `${adapter.id} feedback`, measured: `${late}ms on ${where}`, expected: `≤ ${FEEDBACK_BUDGET_MS}ms from the ${fb.afterMs ? 'end of the reveal' : 'answer'} to feedback on screen` });
    }
    for (const text of r.texts && r.texts.length ? r.texts : [r.text]) {
      if (BANNED_LOSS.test(text || '')) audit.violation('loss-announced', { selector: fb.selector, measured: `"${text}" on ${where}`, expected: 'running out of lives is never announced (Rule 6.3)' });
    }
    if (!fb.copy || !copyRules) continue;
    if (typeof fb.copy === 'function') {
      // Per-game copy check (documented deviations): (turn, record, colors, index) → problems[]
      for (const problem of fb.copy(t, r, colors, turns.indexOf(t)) || []) {
        audit.violation('feedback-copy', { selector: fb.selector, measured: `${problem} on ${where}`, expected: `the game's documented feedback copy (${adapter.id})` });
      }
      continue;
    }
    if (t.correct) {
      if (fb.copy === 'wrong') continue; // documented deviation: the correct popup is not `Correct! +N` (constraints doc, Fan Favorites)
      const want = `Correct! +${t.points ?? adapter.pointsPerCorrect}`;
      if (r.text !== want) audit.violation('feedback-copy', { selector: fb.selector, measured: `"${r.text}" on ${where}`, expected: `"${want}" (Rule 6.0)` });
      if (r.color !== colors.good) audit.violation('feedback-color', { selector: fb.selector, measured: `${r.color} on ${where}`, expected: `var(--good) ${colors.good} (Rule 6.0)` });
    } else {
      const truthShown = t.truth == null || (r.text || '').toLowerCase().includes(String(t.truth).toLowerCase());
      if (!truthShown || /^\s*wrong\b/i.test(r.text || '')) {
        audit.violation('feedback-copy', { selector: fb.selector, measured: `"${r.text}" on ${where}`, expected: `a statement of the truth naming "${t.truth}", never a bare "Wrong" (Rule 6.0)` });
      }
      if (r.color !== colors.bad) audit.violation('feedback-color', { selector: fb.selector, measured: `${r.color} on ${where}`, expected: `var(--bad) ${colors.bad} (Rule 6.0)` });
    }
  }
  if (lat.length) {
    const max = Math.max(...lat);
    audit.metrics.push({ kind: enforceLatency ? 'timing' : 'note', label: `${adapter.id}${scenario ? ` ${scenario}` : ''} feedback max`, value: max, unit: 'ms', budget: FEEDBACK_BUDGET_MS, route: audit.route });
  }
  return lat;
}

/** Score the driver expects from the answers given (null = not knowable, e.g. Who Would Win's crowd points). */
export function expectedScore(adapter, turns, ctx) {
  if (adapter.expectedScore) return adapter.expectedScore(turns, ctx);
  if (adapter.pointsPerCorrect == null) return null;
  return turns.filter((t) => t.correct).length * adapter.pointsPerCorrect;
}

/** Collect POST …/log-session/ requests of a page (attach before the game starts). */
export function watchLogSession(page) {
  const reqs = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/trivia\/log-session\/?$/.test(new URL(req.url()).pathname)) reqs.push(req);
  });
  return {
    count: () => reqs.length,
    async settled(minCount = 1, timeout = 10_000) {
      const until = Date.now() + timeout;
      while (reqs.length < minCount && Date.now() < until) await new Promise((r) => setTimeout(r, 150));
      return Promise.all(reqs.map(async (req) => {
        const res = await req.response().catch(() => null);
        let body = null, json = null;
        try { body = JSON.parse(req.postData() || 'null'); } catch { /* not JSON */ }
        try { json = res ? await res.json() : null; } catch { /* no body */ }
        return { status: res ? res.status() : null, body, json };
      }));
    },
  };
}

/** Collect a page's failed requests as a live array of `{ url, error }` (`error` = Chromium's net::ERR_… text; attach
 *  before the first navigation). An HTTP error status is a response, not a failed request, so it never lands here. */
export function watchFailedRequests(page) {
  const failed = [];
  page.on('requestfailed', (req) => failed.push({ url: req.url(), error: req.failure()?.errorText ?? null }));
  return failed;
}

/** The end screen's buttons (Rule 7.0): Play again + Close game, or Close game alone for `playAgain: false` (Wordle). */
export const endButtons = (adapter) => (adapter.playAgain === false ? ['Close game'] : ['Play again', 'Close game']);
const missingEndButtons = (adapter, geo) => endButtons(adapter).filter((n) => !geo.buttons.some((b) => b.text === n));

/** End-state assertions (7.0, 7.3, 6.4, 4.7 / 4.8, 7.1, 6.3, 6.2, score, points logged). */
export async function checkEnd(audit, adapter, ctx, { turns, over, sessionLog, logged = true, resize = true, scoreKnown = true }) {
  const page = audit.page;
  if (!over) {
    audit.violation('never-ended', { selector: adapter.id, measured: `still playing after ${turns.length} turns`, expected: `the game ends within ${MAX_TURNS} turns` });
    return;
  }
  await page.waitForTimeout(700); // end entrance (Stage cross-fade / EndSequence) settles
  const geo = await page.evaluate(endGeometry);
  await audit.shot('end');
  await audit.inView('at the end', [{ selector: geo.inPlace ? '.playing-wrap .scorepanel-line' : '.stage-inner .tnum', what: 'the score' }]);
  await audit.layout({ scope: 'section.stage-col' });

  const inPlace = endsInPlace(adapter);
  if (inPlace && !geo.inPlace) {
    audit.violation('not-in-place', { selector: '.stage-inner', measured: 'full-screen GameResult replaced the board', expected: 'the game ends in place: board + EndSequence + ScorePanel (Rule 7.3)' });
  }
  // Rule 7.0: the score line sits above Play again / Close game.
  if (!geo.score) {
    audit.violation('end-score', { selector: inPlace ? '.scorepanel-line' : 'GameResult score', measured: 'no visible score line', expected: 'score line above the end buttons (Rule 7.0)' });
  } else if (missingEndButtons(adapter, geo).length) {
    const want = endButtons(adapter);
    audit.violation('end-buttons', { selector: '.stage-inner', measured: `missing ${missingEndButtons(adapter, geo).join(' + ')} (shown: ${geo.buttons.map((b) => b.text).join(', ') || 'none'})`, expected: `${want.join(' and ')} under the score (Rule 7.0)${adapter.playAgain === false ? '; this game declares no Play again' : ''}` });
  } else {
    const top = Math.min(...geo.buttons.map((b) => b.top));
    if (geo.score.bottom > top + 0.5) {
      audit.violation('score-not-above', { selector: inPlace ? '.scorepanel-line' : 'GameResult score', measured: `score bottom ${geo.score.bottom}px > buttons top ${top}px`, expected: 'score line above Play again / Close game (Rule 7.0)' });
    }
  }
  // Final score (GameResult / ScorePanel count up with AnimatedNumber: wait for it to land).
  const want = scoreKnown ? expectedScore(adapter, turns, ctx) : null;
  if (want != null) {
    const got = await page.waitForFunction((w) => {
      const panel = document.querySelector('.playing-wrap .scorepanel-num');
      const el = panel || [...document.querySelectorAll('.stage-inner .tnum')].find((e) => e.getBoundingClientRect().height > 0);
      const t = el ? el.textContent.replace(/[^\d]/g, '') : '';
      return t === String(w) ? t : false;
    }, want, { timeout: 5000 }).then((h) => h.jsonValue()).catch(async () => (await page.evaluate(endGeometry)).scoreText);
    if (String(got).replace(/[^\d]/g, '') !== String(want)) {
      audit.violation('end-score', { selector: inPlace ? '.scorepanel-num' : 'GameResult score', measured: `shows ${got}`, expected: adapter.expectedScore ? `${want} (adapter's expected score)` : `${want} (${turns.filter((t) => t.correct).length} right × ${adapter.pointsPerCorrect})` });
    }
  }
  // Rule 6.4: no feedback popup painted over the end controls (recorder armed by playScenario). Its window runs
  // 2.5 s past the end controls' first frame, so the score count-up has landed before the centring is measured.
  const overlay = await checkEndOverlay(audit);
  if (!overlay || overlay.endAt === null) await page.waitForTimeout(1000);
  // Rule 4.7 / 4.8: in place, every component of the settled end state is centred (the score line by its ink).
  if (geo.inPlace) await checkEndCentre(audit, adapter);
  // Rule 7.1 / 6.3: a label on the score line only on a win.
  await checkLossLabel(audit, adapter, ctx.scenario, turns);
  // Rule 6.3: the end state never announces the loss.
  const text = await stageText(page);
  const banned = BANNED_LOSS.exec(text);
  if (banned) audit.violation('loss-announced', { selector: '.stage-inner', measured: `"${banned[0]}" in the end state`, expected: 'running out of lives is never announced (Rule 6.3)' });
  // Adapter-specific reveal (in-place games: the answers stay visible). An in-place game must say how (Rule 7.3).
  if (adapter.endReveal) {
    for (const problem of await adapter.endReveal(page, ctx, turns)) {
      audit.violation('answer-hidden', { selector: '.playing-wrap', measured: problem, expected: 'every answer visible at the end (Rule 7.3)' });
    }
  } else if (inPlace) {
    audit.violation('answer-hidden', { selector: adapter.id, measured: 'adapter has no endReveal', expected: 'an in-place game\'s adapter checks that the answers stay visible at the end (Rule 7.3)' });
  }
  for (const [mark, want] of adapter.endMarks ? [['got', 'green'], ['missed', 'red']] : []) {
    const n = await page.evaluate(wrongHue, { selector: adapter.endMarks[mark], want });
    if (n) audit.violation('end-colour', { selector: adapter.endMarks[mark], measured: `${n} answers the player ${mark} without any ${want}`, expected: 'got is green, missed is red (Rule 7.1)' });
  }
  // Rule 6.2: the stage never resized while playing (end-of-game phase change excepted).
  if (resize) {
    const resizes = await page.evaluate(() => (window.__gmRO ? window.__gmRO.log : null));
    const evidence = ctx.state.resizeEvidence || [];
    for (const [i, e] of (resizes || []).filter((x) => !x.ending).entries()) {
      const v = audit.violation('stage-resized', { selector: '.stage-shell', measured: `${e.from}→${e.to}px (Δ${+(e.to - e.from).toFixed(1)}) on turn ${e.turn + 1}`, expected: 'stage height constant while playing (Rule 6.2)' });
      if (evidence.length) v.shot = evidence[Math.min(i, evidence.length - 1)]; // the board after the resizing turn
    }
  }
  // Points logged for the solo user.
  if (logged && sessionLog) {
    const calls = await sessionLog.settled(1);
    if (calls.length !== 1) {
      audit.violation('points-not-logged', { selector: 'POST /trivia/log-session/', measured: `${calls.length} request(s)`, expected: 'exactly one per finished game' });
    }
    for (const c of calls) {
      const ok = c.status >= 200 && c.status < 300;
      const scoreOk = want == null || (c.body && c.body.score === want);
      if (!ok || !scoreOk || !c.body || c.body.game !== adapter.id || c.body.mode !== 'single') {
        audit.violation('points-not-logged', {
          selector: 'POST /trivia/log-session/',
          measured: `HTTP ${c.status} body ${JSON.stringify(c.body)}${c.status === 429 ? ' (score-submit throttle, 60/h per account)' : ''}`,
          expected: `2xx with {game:"${adapter.id}", mode:"single"${want != null ? `, score:${want}` : ''}}`,
        });
      } else if (!c.json) {
        audit.violation('points-not-logged', { selector: 'POST /trivia/log-session/', measured: `HTTP ${c.status} without a JSON body`, expected: '{ ok, awarded, points, rank }' });
      } else if (want > 0 && c.json.rank != null) {
        // Signed in (a guest's reply has rank null). The award is the score plus the first-game / streak
        // bonuses, so it need not equal the score: it must be positive and add up.
        const j = c.json;
        const sum = typeof j.base === 'number' ? j.base + (j.first_game_bonus || 0) + (j.streak_bonus || 0) : null;
        if (!(j.awarded > 0) || (sum != null && sum !== j.awarded)) {
          audit.violation('points-not-logged', {
            selector: 'POST /trivia/log-session/',
            measured: `awarded ${j.awarded} (base ${j.base}, first_game_bonus ${j.first_game_bonus}, streak_bonus ${j.streak_bonus})`,
            expected: `awarded > 0 for score ${want}, equal to base + first_game_bonus + streak_bonus`,
          });
        }
      }
    }
  }
}

/** Click and require a cross-fade of the Stage phase wrapper (a part-way opacity frame), then `ready`. */
async function phaseChange(audit, label, click, ready) {
  const rows = await recordFrames(audit.page, '.stage-inner > div', async () => { await click(); await ready(); }, { tail: 400 });
  const f = fadeSummary(rows);
  if (f.intermediate === 0) audit.violation('no-transition', { selector: '.stage-inner > div', measured: `${label}: no part-way frame among ${f.frames}`, expected: 'the stage cross-fades between phases' });
}

/** Start watching `.stage-shell` height changes (Rule 6.2); call once the playing shell is up. */
export async function watchStage(page) {
  if (!(await page.evaluate(installResizeWatch))) throw new Error('game driver: no .stage-inner to watch');
}

/**
 * Loop-time `loaf` (long animation frames) depends on CPU load: in the 4-worker pass it is moved from the violations
 * to a note metric, and GM-LATENCY-<game> (@perf, single worker) owns long frames while answering.
 */
export function demoteLoaf(audit, added) {
  for (const v of added.filter((x) => x.rule === 'loaf')) {
    const i = audit.violations.indexOf(v);
    if (i >= 0) audit.violations.splice(i, 1);
    const m = /(\d+)ms/.exec(v.measured || '');
    audit.metrics.push({ kind: 'note', label: 'longest frame while playing (parallel pass)', value: m ? +m[1] : null, unit: 'ms', route: v.route, note: v.note });
  }
}

/** Poll adapter.isOver for up to `ms`. */
export async function waitOver(page, adapter, ms = 15_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await adapter.isOver(page)) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

/**
 * One scenario of one game (see the header). `full` = core viewport: post-game Play again / Close game and the
 * log-session assertion run; otherwise (non-core `perfect`) the play is layout-only.
 */
export async function runScenario(fx, adapter, scenario, { full = true, logSession = full, online = false, pool = null } = {}) {
  const fresh = wantsFreshAccount(adapter, scenario) ? await useFreshAccount(fx.page, `${adapter.id}|${scenario}|${fx.vp ? fx.vp.id : ''}`) : null;
  try {
    return await playScenario(fx, adapter, scenario, { full, logSession, online, pool, fresh });
  } finally {
    if (fresh) await deleteAccountApi(fx.page.request, fresh).catch(() => {}); // the teardown sweep catches a miss
  }
}

/** Adapter `freshAccount`: true (every scenario) or a list of scenarios that need an account of their own. */
const wantsFreshAccount = (adapter, scenario) => adapter.freshAccount === true || (Array.isArray(adapter.freshAccount) && adapter.freshAccount.includes(scenario));

const usedFresh = new Set();
/**
 * Log this page's context in as a brand-new throwaway account `uic<run digits>4<4 digits>` (accounts.mjs
 * isTestUsername; deleted after the scenario, and by the stack-teardown sweep otherwise). For scenarios that change
 * per-account state another scenario depends on — e.g. Wordle's once-a-day play. The init script runs after the
 * persona's own seed (registered later) and overwrites it on the first load only.
 */
export async function useFreshAccount(page, seed) {
  let name;
  for (let i = 0; !name || usedFresh.has(name); i++) {
    let h = 2166136261;
    for (const ch of `${seed}|${Date.now()}|${process.pid}|${i}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    name = `uic${runDigits().slice(-12)}4${String((h >>> 0) % 10000).padStart(4, '0')}`;
  }
  usedFresh.add(name);
  const t = (await mintTokens([name]))[name];
  const origin = `http://localhost:${activePorts().web}`;
  await page.context().addInitScript(({ access, refresh, user, origin }) => {
    try {
      if (location.origin !== origin || localStorage.getItem('uicheck-fresh')) return;
      localStorage.setItem('accessToken', access);
      localStorage.setItem('refreshToken', refresh);
      localStorage.setItem('nba3via-session-user', JSON.stringify(user));
      localStorage.setItem('uicheck-seeded', '1');
      localStorage.setItem('uicheck-fresh', '1');
    } catch { /* storage unavailable */ }
  }, { access: t.access, refresh: t.refresh, user: t.user, origin });
  return name;
}

async function playScenario({ page, audit, cap, fiber, vp }, adapter, scenario, { full, logSession, online, pool, fresh }) {
  const ctx = newCtx({ cap, fiber, vp, audit }, scenario, { online, pool });
  ctx.failedRequests = watchFailedRequests(page); // before audit.goto: adapters tell a runner-blocked asset from a missing one
  if (fresh) {
    ctx.account = fresh;
    audit.metrics.push({ kind: 'note', label: 'fresh account', value: fresh, unit: '', route: adapter.path });
  }
  const sessionLog = watchLogSession(page);
  if (scenario === 'timeout') await page.clock.install(); // before the first load, so the game's clock is ours
  await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
  await audit.shot('idle');
  await audit.inView('on opening the game', [{ selector: '.stage-col .idle button.btn.btn-primary.btn-lg', what: 'Play' }]);
  await startGame(page);
  await audit.inView('after Play', nextNeeds(adapter));
  await watchStage(page);
  await watchEndOverlay(page);
  await audit.shot('playing');
  await scanPlaying(audit, adapter, ctx);

  let result = { turns: [], over: false };
  const plan = planFor(adapter, scenario);
  const onFirstFeedback = async (correct) => { await checkFeedbackInView(audit, adapter, correct); await audit.shot('feedback'); };
  const onSecondTurn = () => scanPlaying(audit, adapter, ctx), onAfterRight = () => scanPlaying(audit, adapter, ctx, { late: true });
  const added = await audit.motion(async () => {
    if (scenario === 'timeout') {
      // `timeoutAfter` turns first (adapter.timeoutPlan: right?), then the clock runs out.
      if (adapter.timeoutAfter) result = await playTurns(page, adapter, ctx, { plan: adapter.timeoutPlan || plan, stopAfter: adapter.timeoutAfter, onFirstFeedback, onSecondTurn, onAfterRight });
      await adapter.timeout(page, ctx);
      result.over = await waitOver(page, adapter);
    } else if (scenario === 'giveup' || (scenario === 'daily-lock' && adapter.lives == null && adapter.giveUp)) {
      // A daily game whose misses never end it (Contexto) finishes its daily-lock play the only way it can lose: Give up.
      result = await playTurns(page, adapter, ctx, { plan, stopAfter: adapter.giveUpAfter ?? 1, onFirstFeedback, onSecondTurn, onAfterRight });
      if (!result.over) { await adapter.giveUp(page, ctx); result.over = await waitOver(page, adapter); }
    } else {
      result = await playTurns(page, adapter, ctx, { plan, onFirstFeedback, onSecondTurn, onAfterRight });
    }
  }, { watch: ['.stage-shell', '.playing-wrap'], settleMs: 800 });
  demoteLoaf(audit, added);

  await checkTurns(audit, adapter, result.turns, { scenario });
  checkScanned(audit, adapter, ctx, result.turns);
  const known = scenario === 'perfect' || scenario === 'wrong' || scenario === 'partial' || (scenario === 'timeout' && !!adapter.timeoutAfter && !!adapter.expectedScore);
  await checkEnd(audit, adapter, ctx, { ...result, sessionLog, logged: logSession, scoreKnown: known });
  if (ctx.state.sources) audit.metrics.push({ kind: 'note', label: 'answer source', value: JSON.stringify(ctx.state.sources), unit: '', route: audit.route });
  if (full) await afterEnd(audit, adapter, { closeFromEnd: scenario === 'wrong' || scenario === 'daily-lock' });
  if (scenario === 'daily-lock') {
    // After a finished daily play, a fresh load of the game shows the lock note instead of Play.
    await audit.goto(adapter.path, { waitFor: '.stage-col .idle' });
    try {
      await expect(L(page, 'games.idleNote')).toBeVisible({ timeout: 10_000 });
      await expect(L(page, 'games.playBtn')).toHaveCount(0, { timeout: 5000 });
    } catch (e) {
      audit.violation('daily-lock', { selector: '.stage-col .idle', measured: `after the daily play: ${String(e.message).split('\n')[0]}`, expected: 'the idle card shows the next-play countdown and no Play button' });
    }
    if (adapter.checkLocked) {
      for (const problem of await adapter.checkLocked(page, ctx)) {
        audit.violation('daily-lock', { selector: '.stage-col .idle', measured: `after the daily play: ${problem}`, expected: 'the locked game shows its countdown, a disabled rail item and no Play' });
      }
    }
    await audit.shot('locked');
  }
  return { ctx, ...result };
}

/** A finished game that lifts the account a rank opens "Rank up!" over the end screen (an app feature: a fresh account
 *  ranks up on its first scored game). Close it as a player does, with Keep playing, before the end screen's controls:
 *  behind it every click waits for the test timeout (GM-wordle-perfect timed out on every @perf viewport).
 *  `timeout`: how long to wait for the modal to appear (a caller whose end screen settles before the modal's
 *  1.2 s delay plus the score submit, such as the multiplayer results, waits longer); `shot`: the shot name (a caller
 *  that may close it twice in one test passes distinct names: a shot name is claimed once per test). */
export async function closeRankUp(audit, { timeout = 1500, shot = 'rank-up' } = {}) {
  const keep = L(audit.page, 'common.rankUpKeepPlaying').first();
  if (!(await keep.waitFor({ state: 'visible', timeout }).then(() => true, () => false))) return false;
  await audit.shot(shot);
  await keep.click();
  await keep.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  audit.metrics.push({ kind: 'note', label: 'rank-up modal closed after the end', value: 1, unit: '', route: audit.route });
  return true;
}

/** After the end: Play again → playing shell → Close game → idle; or (closeFromEnd, or `playAgain: false`) the end screen's Close game → idle. */
export async function afterEnd(audit, adapter, { closeFromEnd = false } = {}) {
  const page = audit.page;
  // While "Rank up!" lies over the end screen, the scan in checkEnd sees only the dialog: look again once it is gone.
  if (await closeRankUp(audit)) { await audit.layout({ scope: 'section.stage-col' }); await audit.shot('end-clear'); }
  const again = L(page, 'games.endPlayAgain');
  // A daily game (Wordle) is locked once its play is used: closing lands on the countdown note, not on a Play button.
  const idleReady = async () => { await expect(L(page, adapter.idleAfterPlay || 'games.playBtn')).toBeVisible({ timeout: 10_000 }); };
  if (!closeFromEnd && adapter.playAgain !== false) {
    const shown = await again.first().waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
    if (!shown) {
      audit.violation('replay', { selector: '.stage-inner', measured: 'no Play again on the end screen', expected: 'Play again under the score (Rule 7.0); declare `playAgain: false` only for a game that has none' });
      closeFromEnd = true;
    }
  }
  if (!closeFromEnd && adapter.playAgain !== false) {
    await tap(again);
    // The ended board stays mounted for the Stage cross-fade (its exit-link visible as "Report a problem"): let it leave first.
    await page.waitForSelector('.playing-wrap .scorepanel, .playing-wrap .scorepanel-actions', { state: 'detached', timeout: 10_000 }).catch(() => {});
    await page.waitForSelector('.playing-wrap', { timeout: 30_000 });
    await expect(L(page, 'games.exitLink')).toBeVisible();
    const r = await page.evaluate(() => {
      const t = document.querySelector('.playing-wrap .gf-status-left');
      return { ended: !!document.querySelector('.playing-wrap .scorepanel, .playing-wrap .scorepanel-actions'), label: t ? t.textContent.replace(/\s+/g, ' ').trim() : null };
    });
    // Only a round counter ("ROUND 2/5") can say which round it is; games without one just must not show an end state.
    // Rounds start at 1, so "0/9" is a progress count (NBA Grid's solved cells), not a round.
    if (r.ended || (r.label && /(^|\D)0*[1-9]\d*\s*\/\s*\d/.test(r.label) && !/\b1\s*\//.test(r.label))) {
      audit.violation('replay', { selector: '.playing-wrap', measured: `after Play again: ${JSON.stringify(r)}`, expected: 'a fresh game at round 1' });
    }
    await page.waitForTimeout(800);
    await audit.inView('after Play again', nextNeeds(adapter));
    await audit.shot('replay');
    await phaseChange(audit, 'Close game', () => L(page, 'games.exitLink').click(), idleReady);
  } else {
    await phaseChange(audit, 'Close game (end screen)', () => L(page, 'games.endCloseGame').first().click(), idleReady);
  }
  await audit.shot('closed');
}
