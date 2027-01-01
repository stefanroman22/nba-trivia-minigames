// Multiplayer suite helpers (specs/multiplayer/*.spec.mjs): two logged-in players (`mp.pair()`: testuser1 host,
// testuser2 joiner) driven through the real UI. Locators live in pagemap/multiplayer.json; this file holds behaviour:
// the pair's lifecycle (open on a game page, clean idle, leave everything in afterEach), the room / match steps, the
// per-player screen state, frame recorders, the results reader and "both audits done, fail once".
//
// State of one player's screen (mpState): idle | friend-menu | lobby | searching | intro | playing | waiting |
// results | ended | online (an om-stage this helper does not know) | unknown (not a game page). It is read from the
// DOM only (the MultiplayerContext phase is not reachable from outside): the stage's `.om-stage` variant, else what
// Play online shows. Every search, room and match is on /online (MP-4); a game's page has only the ways in ("idle",
// "friend-menu").
import { expect, test } from '@playwright/test';
import { L } from './pagemap.mjs';
import { motionStep } from './account.mjs';
import { scanLongest } from './game-driver.mjs';
import { STILL_RUNNING } from './moments.mjs';
import { readStack } from './stack.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ASIDE = 'aside.game-aside .mp-panel';
/** Boxes watched for `snap` on a game page's Multiplayer card. */
export const WATCH_CARD = [ASIDE, 'aside.game-aside'];
/** The passing messages over the page (Notifications.tsx); the "+N pts" one apart. */
export const NOTICE = '.nt .nt-message:not(.is-points)';
export const TOAST = '.nt .nt-message.is-points';
export const WATCH_STAGE = ['.stage-shell', '.stage-col'];
/**
 * The visible box of the online stage. OnlineMatch's inner `.om` is NOT watched: between phases (AnimatePresence
 * mode="wait") the old screen fades to opacity 0 and is then removed, so `.om` changes height in one frame while
 * nothing visible moves (a false `snap`: −203 px results → intro on a phone); `.stage-shell` around it is what the
 * player sees resize.
 */
export const STAGE_BOX = ['.stage-shell'];

/** In-page: the player's multiplayer screen right now (see the header). */
function mpStateInPage() {
  const stages = [...document.querySelectorAll('.stage-inner .om-stage')];
  const s = stages[stages.length - 1];
  if (s) {
    if (s.classList.contains('om-stage--compact')) return 'searching';
    if (s.classList.contains('om-stage--play')) return 'playing';
    if (s.classList.contains('om-stage--results')) return 'results';
    if (s.querySelector('.om-ended-title')) return 'ended';
    if (s.querySelector('.om-yourscore')) return 'waiting';
    if (s.querySelector('.om-eyebrow')) return 'intro';
    return 'online';
  }
  if (document.querySelector('.stage-inner .on-lobby')) return 'lobby';
  if (document.querySelector('.stage-inner .on-setup')) return 'idle';
  const aside = document.querySelector('aside.game-aside');
  if (!aside) return 'unknown';
  if (aside.querySelector('.mp-friend')) return 'friend-menu';
  if (aside.querySelector('.mp-choice') && document.querySelector('.stage-col .idle')) return 'idle';
  return 'unknown';
}

export const mpState = (page) => page.evaluate(mpStateInPage).catch(() => 'closed');

/** Wait until the player's screen is one of `states` (string or array). → the state reached. */
export async function waitState(p, states, timeout = 20_000) {
  const want = [].concat(states);
  const until = Date.now() + timeout;
  let s = null;
  while (Date.now() < until) {
    s = await mpState(p.page);
    if (want.includes(s)) return s;
    await sleep(120);
  }
  throw new Error(`${p.label} (${p.username}) never reached ${want.join(' | ')} within ${Math.round(timeout / 1000)} s (screen: ${s})`);
}

/** In-page: the VS intro as shown: eyebrow, the line (level choice or loading), the You / Opponent cards with their names and
 *  #id tags, and the game with its level under them (MP-3). */
function introInPage() {
  const s = [...document.querySelectorAll('.stage-inner .om-stage')].pop();
  if (!s || !s.querySelector('.om-eyebrow')) return null;
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
  return {
    eyebrow: txt(s.querySelector('.om-eyebrow')),
    line: txt(s.querySelector('.om-introline')),
    // A game nobody knew rolls in (GameReel): it has a name, and its level, only once it has landed.
    game: txt(s.querySelector('.om-intro-game .sb-next-name, .om-intro-game .reel.is-landed .sr-only')),
    level: txt(s.querySelector('.om-intro-game .sb-next-lvl:not(.is-off) .sb-level')),
    label: txt(s.querySelector('.om-intro-game .sb-next-lbl')),
    cards: [...s.querySelectorAll('.om-matchup .om-pc')].map((c) => ({ side: txt(c.querySelector('.om-pc-side')), name: txt(c.querySelector('.om-pc-name')), tag: txt(c.querySelector('.om-pc-tag')) })),
  };
}

/** In-page: how far the strip of names of a rolling game (GameReel) is, in px; null when none rolls. */
export function reelSpot(reel) {
  const strip = reel && reel.matches('.is-roll') && reel.querySelector('.reel-strip');
  return strip ? Math.round(new DOMMatrixReadOnly(getComputedStyle(strip).transform).m42) : null;
}
/** In-page: the name that stands in the middle of the reel's window. */
export function reelName(reel) {
  if (!reel) return null;
  const w = reel.querySelector('.reel-in').getBoundingClientRect(), mid = w.top + w.height / 2;
  const hit = [...reel.querySelectorAll('.reel-name')].find((n) => { const r = n.getBoundingClientRect(); return r.top < mid && r.bottom > mid; });
  return hit ? hit.textContent.trim() : null;
}
/** Names went by: the strip was seen on several places, starting well before its end. */
export const itRolled = (spots) => spots.length >= 3 && Math.max(...spots) - Math.min(...spots) > 100;

/**
 * Record the sequence of screens one player passes through (a rAF loop in the page; survives client-side route
 * changes, not reloads), and a snapshot of the VS intro on the first frame it is complete (two cards): the intro lasts
 * 3.2 s (4.6 s when the game rolls in) and may be over before the test could look at it. readStateLog → [{ state, t }] (t in ms since start,
 * consecutive duplicates collapsed); readIntro → { eyebrow, line, game, level, label, cards: [{ side, name, tag }], t, title,
 * gameAt, gameTitle, bar } | null: `t` is when the players came with the page's title then, `gameAt` when the game came in under
 * them, `landedAt` when it was known: at once, or for a random game once its name had rolled in (`rolled`; `early`: its level or
 * its line showed before that; `namedAt`: the page's title changed; `spots`: where the strip of names was seen; `seen`: the name that
 * stands in the window at the end). `game`, `level`, `gameTitle` (the page's title) and `bar` (how much of the countdown was left, 0 to
 * 1) are read then.
 */
export async function startStateLog(page) {
  await page.evaluate(`(() => {
    const read = ${mpStateInPage.toString()};
    const intro = ${introInPage.toString()};
    const spot = ${reelSpot.toString()};
    const inWindow = ${reelName.toString()};
    const title = () => (document.querySelector('.stage-title h1')?.textContent || '').trim();
    const log = (window.__mpLog = { rows: [], intro: null, t0: performance.now(), stop: false });
    const tick = () => {
      const s = read();
      const last = log.rows[log.rows.length - 1];
      if (!last || last.state !== s) log.rows.push({ state: s, t: Math.round(performance.now() - log.t0) });
      if (s === 'intro' && !log.intro) {
        const snap = intro();
        if (snap && snap.cards.length === 2 && snap.cards.every((c) => c.name)) log.intro = { ...snap, t: Math.round(performance.now() - log.t0), title: title(), gameAt: null, landedAt: null, namedAt: null, spots: [], seen: null, early: false };
      }
      if (log.intro && log.intro.namedAt === null && title() !== log.intro.title) log.intro.namedAt = Math.round(performance.now() - log.t0);
      if (s === 'intro' && log.intro && log.intro.landedAt === null) {
        const g = [...document.querySelectorAll('.stage-inner .om-intro-game')].pop();
        if (g && getComputedStyle(g).visibility !== 'hidden') {
          const at = Math.round(performance.now() - log.t0);
          log.intro.gameAt ??= at;
          if (g.querySelector('.reel:not(.is-landed)')) {
            const y = spot(g.querySelector('.reel'));
            if (y !== null && !log.intro.spots.includes(y)) log.intro.spots.push(y);
            log.intro.early ||= [...g.querySelectorAll('.sb-next-lvl, .sb-next-line')].some((e) => !e.classList.contains('is-off'));
          } else {
            const bar = g.querySelector('.sb-bar'), left = bar && bar.querySelector('i'), now = intro();
            Object.assign(log.intro, { landedAt: at, seen: inWindow(g.querySelector('.reel')), game: now.game, level: now.level, gameTitle: title(), bar: left ? left.getBoundingClientRect().width / bar.getBoundingClientRect().width : null });
          }
        }
      }
      if (!log.stop) requestAnimationFrame(tick);
    };
    tick();
  })()`);
}
export const readStateLog = (page) => page.evaluate(() => (window.__mpLog ? window.__mpLog.rows : [])).catch(() => []);
export const readIntro = (page) => page.evaluate(() => (window.__mpLog ? window.__mpLog.intro : null)).catch(() => null);
export const stateTrail = (rows) => rows.map((r) => r.state).join(' > ');

/**
 * The distinct innerTexts `selector` showed on every animation frame while `fn` ran (+ `tail` ms), plus the element
 * identity: { texts, swaps (text changes while the same element stayed mounted), remounts (element replaced) }.
 * A SwapText label changes text inside the same element; a content swap that remounts the control shows `remounts`.
 */
let txtSeq = 0;
export async function recordTexts(page, selector, fn, { tail = 500 } = {}) {
  const id = ++txtSeq; // recorders may nest (one per selector)
  await page.evaluate(({ sel, id }) => {
    const rec = ((window.__mpTxt ||= {})[id] = { texts: [], swaps: 0, remounts: 0, last: null, el: null, stop: false, done: false });
    const tick = () => {
      const el = document.querySelector(sel);
      if (el) {
        const t = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
        if (rec.el && el !== rec.el) rec.remounts++;
        else if (rec.last !== null && t !== rec.last) rec.swaps++;
        if (t && !rec.texts.includes(t)) rec.texts.push(t);
        rec.el = el;
        rec.last = t;
      }
      if (!rec.stop) requestAnimationFrame(tick); else rec.done = true;
    };
    requestAnimationFrame(tick);
  }, { sel: selector, id });
  await fn();
  await page.waitForTimeout(tail);
  await page.evaluate((id) => { window.__mpTxt[id].stop = true; }, id);
  await page.waitForFunction((id) => window.__mpTxt[id].done, id, { timeout: 5000 }).catch(() => {});
  return page.evaluate((id) => { const { texts, swaps, remounts } = window.__mpTxt[id]; return { texts, swaps, remounts }; }, id);
}

/**
 * The className history of the first `selector` match while `fn` ran (+ `tail` ms): { states, classes, remounts }.
 * `classes` = the distinct className strings; `states` = the ordered, consecutive-distinct `is-*` tokens (e.g.
 * ['is-playing', 'is-offline', 'is-playing']); `remounts` = times the element was replaced. Sampled on every animation
 * frame AND by a MutationObserver (class attribute with its old value, plus childList for a remount), so a class
 * that lives for less than one frame (set and unset inside one task) is still recorded. Use it to assert a state the
 * app sets synchronously when its visible label is animated (a mode=wait SwapText may never paint a short state).
 */
let clsSeq = 0;
export async function recordClasses(page, selector, fn, { tail = 500 } = {}) {
  const id = ++clsSeq; // recorders may nest (one per selector)
  await page.evaluate(({ sel, id }) => {
    const rec = ((window.__mpCls ||= {})[id] = { states: [], classes: [], remounts: 0, el: null, stop: false, done: false, mo: null });
    const push = (cls) => {
      const c = (cls || '').replace(/\s+/g, ' ').trim();
      if (!c) return;
      if (!rec.classes.includes(c)) rec.classes.push(c);
      const st = c.split(' ').filter((t) => t.startsWith('is-')).join(' ');
      if (st && rec.states[rec.states.length - 1] !== st) rec.states.push(st);
    };
    const sample = () => {
      const el = document.querySelector(sel);
      if (!el) return;
      if (rec.el && el !== rec.el) rec.remounts++;
      rec.el = el;
      push(el.getAttribute('class'));
    };
    rec.mo = new MutationObserver((records) => {
      // Each attribute record carries the value before that change: its old values in order, then the current one,
      // replay every class the element had, even one set and unset before any frame was painted.
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element && r.target.matches(sel)) push(r.oldValue);
      }
      sample();
    });
    rec.mo.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    sample();
    const tick = () => {
      sample();
      if (!rec.stop) requestAnimationFrame(tick); else { rec.mo.disconnect(); rec.done = true; }
    };
    requestAnimationFrame(tick);
  }, { sel: selector, id });
  await fn();
  await page.waitForTimeout(tail);
  await page.evaluate((id) => { window.__mpCls[id].stop = true; }, id);
  await page.waitForFunction((id) => window.__mpCls[id].done, id, { timeout: 5000 }).catch(() => {});
  return page.evaluate((id) => { const r = window.__mpCls[id]; r.mo.disconnect(); return { states: r.states, classes: r.classes, remounts: r.remounts }; }, id);
}

/**
 * MP-RES-01's rule on recordClasses(...).states of the host's opponent chip: it went `is-offline` while the joiner was
 * away and is `is-playing` again after that (never offline → false; stuck offline → false).
 */
export function resumedChip(states) {
  const list = states || [];
  const has = (s, tok) => String(s).split(' ').includes(tok);
  const off = list.findIndex((s) => has(s, 'is-offline'));
  return off >= 0 && list.slice(off + 1).some((s) => has(s, 'is-playing'));
}

/**
 * Long animation frames are not enforced while BOTH pages render the same event at once on one machine (motionBoth,
 * playOnline, playDuel): a frame's length is then not attributable to the page. A `loaf` from such a window becomes a
 * note metric with its step; snap and CLS stay enforced. A single-side motion() (one player acting, the other page
 * idle) keeps `loaf` strict. Long frames are also owned by the single-browser @perf passes (guest, account, GM-LATENCY).
 */
export function demoteMpLoaf(audit, added) {
  for (const v of added.filter((x) => x.rule === 'loaf')) {
    const i = audit.violations.indexOf(v);
    if (i >= 0) audit.violations.splice(i, 1);
    const m = /(\d+)ms/.exec(v.measured || '');
    audit.metrics.push({ kind: 'note', label: 'longest frame (two browsers at once, not enforced)', value: m ? +m[1] : null, unit: 'ms', route: v.route, note: v.note });
  }
  return added.filter((x) => x.rule !== 'loaf');
}

/** audit.motion with a step name, watching the Multiplayer card and the stage. One side: every rule strict (`loaf` too). */
export const motion = (p, step, fn, watch = [...WATCH_CARD, ...WATCH_STAGE], settleMs = 700) => motionStep(p.audit, step, fn, { watch, settleMs });

/** Both pages sampled at once while `fn` runs (one player's action shows on both screens): `loaf` demoted on both. */
export const motionBoth = async (pair, step, fn, watch = [...WATCH_CARD, ...WATCH_STAGE], settleMs = 700) => demoteMpLoaf(pair.host.audit, await motionStep(pair.host.audit, step,
  async () => { demoteMpLoaf(pair.joiner.audit, await motionStep(pair.joiner.audit, step, fn, { watch, settleMs })); }, { watch, settleMs }));

// ---------------------------------------------------------------- pair lifecycle

let current = null;

const QUIET_MS = 800;
/** No socket frame in or out on this page for QUIET_MS (after its identify), or `max` ms passed. */
async function framesQuiet(p, max = 8000) {
  const until = Date.now() + max;
  while (Date.now() < until) {
    const ev = p.cap.events();
    const last = ev.length ? ev[ev.length - 1].at : 0;
    if (Date.now() - last >= QUIET_MS) return true;
    await sleep(100);
  }
  return false;
}

/** Has this player's page sent its socket `identify` (the app connects once the user is loaded)? */
export async function waitIdentified(p, timeout = 20_000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (p.cap.frames('identify', { dir: 'out' }).length) return true;
    await sleep(150);
  }
  throw new Error(`${p.label} (${p.username}): the page never sent a socket identify (not logged in, or no socket)`);
}

const visible = (loc) => loc.first().isVisible({ timeout: 300 }).catch(() => false);
async function clickIf(page, key) {
  const loc = L(page, key).first();
  if (!(await visible(loc))) return false;
  await loc.click({ timeout: 5000 }).catch(() => {});
  return true;
}

/** Is the "leave?" question up (utils/roomLeave.ts askLeaveRoom)? */
const asked = (page) => visible(L(page, 'multiplayer.question'));

/** The leave question on screen: its title, both answers, then the answer given ('stay' | 'leave'). It goes away. */
export async function answerLeave(p, title, answer) {
  const box = L(p.page, 'multiplayer.question');
  await expect(box, `${p.label} is asked first`).toBeVisible({ timeout: 8000 });
  await expect(L(p.page, 'multiplayer.questionTitle')).toHaveText(title);
  await expect(L(p.page, 'multiplayer.questionStay')).toHaveText('Stay');
  await L(p.page, answer === 'stay' ? 'multiplayer.questionStay' : 'multiplayer.questionLeave').click();
  await expect(box).toHaveCount(0, { timeout: 5000 });
}

/** Press a way out of a live match or room and say yes to the question it asks. */
export async function leaveBy(p, key, title) {
  await L(p.page, key).click({ timeout: 10_000 });
  await answerLeave(p, title, 'leave');
}

/** The other ways on and the ways out stand in two rows under Play again (MP-22): wait until they are there. */
export async function optionsShown(p) {
  await expect(L(p.page, 'multiplayer.optionRows').last()).toBeVisible({ timeout: 10_000 });
  await p.page.waitForTimeout(400); // the part glides in
}

/** One step out of whatever room / search / match the player is in, through the app's own controls. */
async function leaveStep(p, s) {
  const page = p.page;
  if (await asked(page)) return clickIf(page, 'multiplayer.questionLeave');
  switch (s) {
    case 'searching': return clickIf(page, 'multiplayer.searchingCancel');
    case 'ended': return clickIf(page, 'multiplayer.endedExit');
    case 'intro': await page.waitForTimeout(1500); return false; // the VS intro has no controls: it turns into playing
    case 'playing':
    case 'waiting':
      return (await clickIf(page, 'multiplayer.stopMatch')) || (await clickIf(page, 'multiplayer.stopSeries')) || (await clickIf(page, 'multiplayer.exitGameLink')) || (await clickIf(page, 'multiplayer.leaveSeries')) || clickIf(page, 'multiplayer.leaveRoomLink');
    case 'results':
      return (await clickIf(page, 'multiplayer.closeRoomLink')) || (await clickIf(page, 'multiplayer.exitGameLink')) || (await clickIf(page, 'multiplayer.leaveSeries')) || clickIf(page, 'multiplayer.leaveRoomLink');
    case 'lobby':
      if (await clickIf(page, 'multiplayer.roomDone')) await page.waitForTimeout(500); // while the host chooses, the way out is away
      return (await clickIf(page, 'multiplayer.closeRoom')) || clickIf(page, 'multiplayer.leaveRoom');
    case 'friend-menu': return clickIf(page, 'multiplayer.back');
    default: return false;
  }
}

/** Bring one player back to where nothing runs (Play online's choices, or a game page's idle card), leaving anything left over. */
export async function ensureIdle(p, { path = null, rounds = 10 } = {}) {
  for (let i = 0; i < rounds; i++) {
    const s = await mpState(p.page);
    if (s === 'idle' && !(await asked(p.page))) return true;
    if (s === 'closed') return false;
    if (s === 'unknown' && path) { await p.page.goto(path).catch(() => {}); await sleep(1500); continue; }
    await leaveStep(p, s);
    await sleep(700);
  }
  return (await mpState(p.page)) === 'idle';
}

/** Play online with a game picked, as a game's own page opens it. */
export const onlineWith = (game) => `/online?game=${game.id}`;

/**
 * Open the pair on Play online (`onlineWith(game)`, or plain) or a game page: both logged in (fresh minted tokens), socket identified, any room or search a previous
 * failed test left on the relay resumed and left through the UI, both idle. Remembered for releasePair().
 * `prepare(pair)` runs before the first navigation (networkSwitch must be installed before the page opens its socket).
 */
export async function openPair(mp, path, { prepare = null } = {}) {
  const workers = test.info().config.workers;
  if (workers > 1) throw new Error(`ui-check: the multiplayer suite shares two accounts and needs ONE worker (got ${workers}); run it through run.mjs or with --workers=1`);
  const pair = await mp.pair();
  current = pair;
  pair.path = path;
  if (prepare) await prepare(pair);
  await Promise.all([pair.host, pair.joiner].map((p) => p.audit.goto(path, { waitFor: '.stage-col' })));
  await Promise.all([pair.host, pair.joiner].map((p) => waitIdentified(p)));
  // A resumeMatch / roomLeft for a seat the relay still holds arrives right after identify: wait until neither page has
  // received a socket frame for QUIET_MS (at most 8 s).
  await Promise.all([pair.host, pair.joiner].map((p) => framesQuiet(p)));
  for (let round = 0; round < 2; round++) {
    for (const p of [pair.host, pair.joiner]) await ensureIdle(p, { path });
  }
  for (const p of [pair.host, pair.joiner]) {
    if ((await mpState(p.page)) !== 'idle') throw new Error(`${p.label} (${p.username}) is not on the idle card of ${path} (screen: ${await mpState(p.page)})`);
    p.cap.clear(); // frames from here on belong to this test
  }
  return pair;
}

/**
 * One more player beside the open pair: a third account, or an account already playing (a second device). Opens on the
 * pair's game page with its socket identified and quiet; `idle: true` also brings it to the idle card (a third seat),
 * false leaves whatever the relay resumed on screen (a takeover). releasePair() leaves its seat first. → player
 */
export async function openExtra(mp, { username, vpId, label, idle = true }) {
  const pair = current;
  if (!pair) throw new Error('ui-check: openExtra() needs an open pair (openPair first)');
  const p = await mp.extra(username, vpId, label);
  (pair.extras ||= []).push(p);
  await p.audit.goto(pair.path, { waitFor: '.stage-col' });
  await waitIdentified(p);
  await framesQuiet(p);
  if (idle) {
    if (!(await ensureIdle(p, { path: pair.path }))) throw new Error(`${p.label} (${p.username}) is not on the idle card of ${pair.path} (screen: ${await mpState(p.page)})`);
    p.cap.clear();
  }
  return p;
}

/** What the browser prints for a request or websocket networkSwitch() cut: the test's own condition, not a finding. */
export const CUT_NETWORK = /^(Failed to load resource: |WebSocket connection to '[^']*' failed: .*)net::ERR_INTERNET_DISCONNECTED/;
/**
 * A switch for one player's network. Install it before the page's first navigation. `down()` takes the browser context
 * offline and closes the live game websocket on both ends (offline alone leaves an open websocket alive), so the relay
 * sees the disconnect at once and every new attempt fails as it does on a dead network; `up()` brings it back online
 * (the page gets its `online` event, as after a real drop). The page itself keeps running throughout. The polling
 * fallback (socket.ts tryAllTransports) stays refused for the whole test, so the player always comes back on a websocket,
 * whose frames `cap` records.
 */
export async function networkSwitch(p) {
  const live = new Set();
  const close = (ws) => ws.close({ code: 3001, reason: 'ui-check: network cut' }).catch(() => {});
  await p.page.routeWebSocket(/\/socket\.io\//, (ws) => { live.add({ ws, server: ws.connectToServer() }); });
  await p.page.route(/\/socket\.io\//, (route) => route.abort('internetdisconnected'));
  return {
    async down() {
      await p.context.setOffline(true);
      for (const { ws, server } of live) { await close(server); await close(ws); }
      live.clear();
    },
    up: () => p.context.setOffline(false),
  };
}

/**
 * afterEach: leave every room / search / match both players are in (UI controls only), so a failed test never
 * holds a seat into the next one. Best effort, never throws; anything left is resumed and left by the next openPair.
 */
export async function releasePair() {
  const pair = current;
  current = null;
  if (!pair) return;
  const everyone = [...(pair.extras || []), pair.host, pair.joiner];
  for (let round = 0; round < 3; round++) {
    for (const p of everyone) {
      if (p.page.isClosed()) continue;
      await ensureIdle(p, { rounds: 4 }).catch(() => {});
    }
  }
  // Verify: both end on the idle card (or the friend menu, which is out of every room). Otherwise an annotation on the
  // test (the next openPair still resumes and leaves whatever the relay holds).
  const left = [];
  for (const p of everyone) {
    if (p.page.isClosed()) continue;
    const s = await mpState(p.page);
    if (s !== 'idle' && s !== 'friend-menu') left.push(`${p.label} on "${s}"`);
  }
  if (left.length) {
    const msg = `releasePair: not idle after cleanup: ${left.join(', ')} (the next test's openPair leaves it)`;
    console.warn(`ui-check: ${msg}`);
    try { test.info().annotations.push({ type: 'cleanup', description: msg }); } catch { /* outside a test */ }
  }
}

/** Run `fn(p)` for host then joiner; both always run, errors are thrown together afterwards. → [hostResult, joinerResult] */
export async function both(pair, fn) {
  const out = [], errors = [];
  for (const p of [pair.host, pair.joiner]) {
    try { out.push(await fn(p)); } catch (e) { out.push(undefined); errors.push(`${p.label} (${p.vp.id}): ${e.message}`); }
  }
  if (errors.length) throw new Error(errors.join('\n'));
  return out;
}

/**
 * `slow-api` allowance: both players restore their session (`GET /api/me/`) at the same moment on one local runserver,
 * and the first test of a run also boots the token minter (manage.py shell, ~6 s of CPU) against the same sqlite file:
 * 2-3 s answers then, ~0.1-0.3 s otherwise (same cause as the games suite's GAMES_LOCAL_LOAD).
 */
export const MP_LOCAL_LOAD = [/^slow GET \S+\/api\/me\/$/];

/** Console check and done() on BOTH audits, and on every openExtra() player's (each attaches even if the other throws), then fail once with both messages. */
export async function finishBoth(pair, { allow = MP_LOCAL_LOAD } = {}) {
  const errors = [];
  for (const p of [pair.host, pair.joiner, ...(pair.extras || [])]) {
    try { await p.audit.console({ allow }); } catch (e) { errors.push(e.message); }
    try { await p.audit.done(); } catch (e) { errors.push(e.message); }
  }
  if (errors.length) throw new Error(errors.join('\n\n'));
}

/** Shot named `name` on both sides. */
export const shotBoth = (pair, name) => both(pair, (p) => p.audit.shot(name));

/** Layout scan of both players' stage column, and of a game page's Multiplayer card. Measured with the pointer parked: a click
 *  leaves it where the button was, over whatever slides in there. A button under it is lifted 2 px (Button.tsx whileHover), which
 *  no finger does, and its touch area then covers part of the one above it. */
export const layoutBoth = (pair) => both(pair, async (p) => {
  await p.page.locator(NOTICE).first().waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}); // a passing message lies over the page (MP-18): scan what stays
  await p.page.mouse.move(0, 0);
  await p.page.waitForTimeout(300);
  await p.audit.layout({ scope: 'section.stage-col' });
  if (await p.page.locator('aside.game-aside').count()) await p.audit.layout({ scope: 'aside.game-aside' });
});

/**
 * The name the OTHER player sees for `p`: the real name in every room type, whatever the age (the relay's teen
 * masking ended 2026-10-19, the age rules 2026-10-26.2; owner decisions). `type` is kept for the callers.
 */
export const shownName = (p, _type) => p.username;

// ---------------------------------------------------------------- friend rooms

/** The room's 6 digits in the lobby: under Send link while the host is alone, beside "Add a friend" after that. Only the host sees them. */
export async function lobbyCode(p) {
  const t = await L(p.page, 'multiplayer.lobbyCode').first().innerText({ timeout: 5000 });
  return t.replace(/\D/g, '');
}

const onGamePage = (page) => page.locator('aside.game-aside').isVisible();

/** Host: Create room on Play online, or Play with a friend → Generate code on a game's page (the room is then for that game) → the lobby, always on Play online. → the code */
export async function createRoom(host) {
  const page = host.page;
  if (await onGamePage(page)) {
    if ((await mpState(page)) === 'idle') await L(page, 'multiplayer.friendBtn').click();
    await L(page, 'multiplayer.generateBtn').click();
  } else await L(page, 'multiplayer.roomCreate').click();
  await waitState(host, 'lobby');
  await expect(L(page, 'multiplayer.lobbyCode').first()).toBeVisible();
  return lobbyCode(host);
}

/** The code entry open and empty, on Play online (Join room) or a game's page (Play with a friend → Enter code). */
export async function openCodeEntry(p) {
  const { page } = p;
  if (!(await L(page, 'multiplayer.codeInput').isVisible())) {
    if (await onGamePage(page)) {
      if ((await mpState(page)) === 'idle') await L(page, 'multiplayer.friendBtn').click();
      await L(page, 'multiplayer.enterCodeBtn').click();
    } else await L(page, 'multiplayer.roomJoin').click();
  }
  await expect(L(page, 'multiplayer.codeInput')).toBeVisible();
  await L(page, 'multiplayer.codeInput').fill('');
}

/** Joiner: types the code → the lobby. On Play online the last digit joins by itself; a game's page has Join room. */
export async function joinRoom(joiner, code) {
  const page = joiner.page;
  await openCodeEntry(joiner);
  const press = await onGamePage(page);
  await L(page, 'multiplayer.codeInput').fill(code);
  if (press) await L(page, 'multiplayer.joinBtn').click();
  await waitState(joiner, 'lobby');
}

/** Play online's game choice, on its own or in a room: Pick a game, and `game` in the picker. */
export async function pickGame(p, game) {
  await L(p.page, 'multiplayer.onlineSwitch').filter({ hasText: 'Pick a game' }).click();
  await L(p.page, 'multiplayer.onlineGame').click();
  await expect(L(p.page, 'multiplayer.pickerGrid')).toBeVisible();
  await L(p.page, 'multiplayer.pickerItems').filter({ has: p.page.locator('.gp-name', { hasText: game.name }) }).click();
  await expect(L(p.page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 5000 });
  await expect(L(p.page, 'multiplayer.onlineGameName')).toHaveText(game.name);
}

/** The host plans the room's game (Change → Pick a game → Done), with a friend seated; both lobbies name it. */
export async function planGame(pair, game) {
  await L(pair.host.page, 'multiplayer.roomChange').click();
  await pickGame(pair.host, game);
  await L(pair.host.page, 'multiplayer.roomDone').click();
  await both(pair, (p) => expect(L(p.page, 'multiplayer.roomPlan')).toHaveText(new RegExp(`^${game.name}`), { timeout: 8000 }));
}

/** Host presses Start; both reach the playing screen (via the VS intro). */
export async function startRoom(pair) {
  await expect(L(pair.host.page, 'multiplayer.roomStart')).toBeVisible();
  await L(pair.host.page, 'multiplayer.roomStart').click();
  pair.type = 'friend';
  await both(pair, (p) => waitState(p, ['intro', 'playing'], 20_000));
  await both(pair, (p) => waitState(p, 'playing', 30_000));
}

/** A room with both seated, planned on `game`. → code */
export async function roomWithBoth(pair, game) {
  const code = await createRoom(pair.host);
  await joinRoom(pair.joiner, code);
  await expect(L(pair.host.page, 'multiplayer.seats')).toHaveCount(2);
  await planGame(pair, game);
  return code;
}

// ---------------------------------------------------------------- 1v1 matchmaking

/** Host searches first (on the queue alone), then the joiner: the relay pairs them at once (the only two players). */
export async function startMatch(pair) {
  await L(pair.host.page, 'multiplayer.onlinePlay').click();
  await waitState(pair.host, 'searching');
  await L(pair.joiner.page, 'multiplayer.onlinePlay').click();
  pair.type = 'match';
  await both(pair, (p) => waitState(p, ['intro', 'playing'], 20_000));
  await both(pair, (p) => waitState(p, 'playing', 30_000));
}

/**
 * The first player to finish (the host) waits: "Your score <n>", "Waiting for <joiner>…", the opponent chip still
 * Playing; the other player's chip for them turns Finished. Shots `<tag>waiting` / `<tag>opponent-finished`.
 */
export async function checkWaiting(pair, score, { tag = '' } = {}) {
  const { host, joiner } = pair;
  // Called while the joiner has not played yet: the host can only be waiting. Results here means the match settled
  // without the joiner's score (or the waiting screen never showed).
  if ((await waitState(host, ['waiting', 'results'])) !== 'waiting') {
    host.audit.violation('waiting', { selector: '.om-stage', measured: 'the host went straight to the results while the joiner had not played', expected: 'the waiting screen until every player has finished' });
    await host.audit.shot(`${tag}waiting`);
    return;
  }
  const bad = (p, sel, measured, expected) => p.audit.violation('waiting', { selector: sel, measured, expected });
  const num = ((await L(host.page, 'multiplayer.waitingScore').innerText({ timeout: 3000 }).catch(() => '')) || '').trim();
  if (score != null && num !== String(score)) bad(host, '.om-yourscore-num', `"Your score" shows ${num}`, String(score));
  const label = await host.page.locator('.stage-inner .om-stage [role="status"]').first().getAttribute('aria-label', { timeout: 3000 }).catch(() => null);
  const jName = shownName(joiner, pair.type);
  if (label !== `Waiting for ${jName}...`) bad(host, '.om-stage [role=status]', `"${label}"`, `"Waiting for ${jName}..."`);
  const hostChip = (await L(host.page, 'multiplayer.playbarChip').locator('.om-chip-state').first().innerText({ timeout: 3000 }).catch(() => '')).trim();
  if (hostChip !== 'Playing') bad(host, '.om-chip-state', `opponent chip "${hostChip}"`, 'Playing (the joiner has not finished)');
  await host.audit.layout({ scope: 'section.stage-col' });
  await host.audit.shot(`${tag}waiting`);
  const finished = await expect(L(joiner.page, 'multiplayer.playbarChip').first()).toHaveClass(/\bis-finished\b/, { timeout: 6000 }).then(() => true, () => false);
  if (!finished) bad(joiner, '.om-chip', 'the host\'s chip never turned Finished', 'opponentFinished → the chip reads Finished');
  await joiner.audit.shot(`${tag}opponent-finished`);
}

// ---------------------------------------------------------------- results

/** The results screen as the player sees it (2-player matchup cards). */
export function readResults(page) {
  return page.evaluate(() => {
    const r = document.querySelector('.stage-inner .om-stage--results');
    if (!r) return null;
    const h = r.querySelector('.om-headline');
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const cards = [...r.querySelectorAll('.om-matchup .om-pc')].map((c) => {
      const col = c.closest('.om-pc-col');
      return {
        side: txt(c.querySelector('.om-pc-side')), name: txt(c.querySelector('.om-pc-name')), tag: txt(c.querySelector('.om-pc-tag')),
        score: txt(c.querySelector('.om-pc-score')), time: col ? txt(col.querySelector('.om-pc-time')) : null,
        win: c.classList.contains('is-win'), tie: c.classList.contains('is-tie'), crown: !!c.querySelector('.om-pc-crown'),
      };
    });
    return { headline: txt(h), headlineClass: h ? h.className : null, timeNote: txt(r.querySelector('.om-time-note')), cards, standings: r.querySelectorAll('.om-standings .om-strow').length };
  });
}

/** Wait for the results screen and its AnimatedNumber scores to land (the same reading twice, 300 ms apart). */
export async function settledResults(p, timeout = 45_000) {
  await waitState(p, 'results', timeout);
  let last = null;
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    const r = await readResults(p.page);
    const key = JSON.stringify(r);
    if (r && r.cards.length && key === last) return r;
    last = key;
    await sleep(300);
  }
  return readResults(p.page);
}

const HEADLINE = { win: 'You win!', loss: 'You lost', tie: "It's a draw" };

/**
 * Results on both sides (Rule: each screen tells its own outcome; the two screens mirror each other).
 * want = { host: { outcome, score }, joiner: { outcome, score }, timeTie: bool (equal scores, the clock decided), times: false
 * for a turn duel (no play times) }.
 * Records `results` violations (never throws on a wrong value). → { host, joiner } readings
 */
export async function checkResults(pair, want) {
  const [h, j] = await both(pair, (p) => settledResults(p));
  const read = { host: h, joiner: j };
  for (const [role, r] of Object.entries(read)) {
    r.path = new URL(pair[role].page.url()).pathname;
    r.stage = ((await L(pair[role].page, 'multiplayer.stage').first().innerText({ timeout: 2000 }).catch(() => '')) || '').replace(/\s+/g, ' ');
  }
  for (const role of ['host', 'joiner']) {
    const p = pair[role], r = read[role], w = want[role], other = role === 'host' ? 'joiner' : 'host';
    const o = read[other];
    const bad = (measured, expected, selector = '.om-stage--results') => p.audit.violation('results', { selector, measured, expected });
    if (r.path !== '/online') bad(`the results are on ${r.path}`, 'every online match is on Play online (MP-4)', 'location');
    if (STILL_RUNNING.test(r.stage)) bad(`the page says "${r.stage.slice(0, 80)}" on the results`, 'nothing about a match that is still running', 'section.stage-col');
    if (r.headline !== HEADLINE[w.outcome]) bad(`headline "${r.headline}"`, `"${HEADLINE[w.outcome]}" (${w.outcome})`);
    if (!new RegExp(`\\bis-${w.outcome}\\b`).test(r.headlineClass || '')) bad(`headline class "${r.headlineClass}"`, `is-${w.outcome}`);
    if (r.cards.length !== 2) { bad(`${r.cards.length} player cards`, 'You + Opponent cards'); continue; }
    const [you, opp] = r.cards;
    if (you.side !== 'You' || opp.side !== 'Opponent') bad(`card sides ${you.side} / ${opp.side}`, 'You, then Opponent');
    if (you.name !== p.username) bad(`own card names "${you.name}"`, p.username);
    const oppName = shownName(pair[other], pair.type);
    if (opp.name !== oppName) bad(`opponent card names "${opp.name}"`, `${oppName} (the real name: nobody is masked, whatever the age)`);
    // No masking (no age rules since 2026-10-26.2): the opponent card carries its permanent #id, a stranger's too.
    if (!opp.tag) p.audit.violation('masking', { selector: '.om-stage--results .om-pc-tag', measured: `the opponent card "${opp.name}" shows no player ID`, expected: 'the opponent\'s #id (OnlineMatch hides it only for a masked player, and the relay masks nobody)' });
    if (w.score != null && Number(you.score) !== w.score) bad(`own score ${you.score}`, `${w.score} (from the answers given)`);
    if (want[other].score != null && Number(opp.score) !== want[other].score) bad(`opponent score ${opp.score}`, `${want[other].score}`);
    // Mirror: my card on my screen = my card on the other screen (the same #id, score and time).
    if (o && o.cards.length === 2) {
      const mine = o.cards[1];
      if (mine.tag !== you.tag || mine.score !== you.score || mine.time !== you.time) bad(`own card ${JSON.stringify(you)} vs the ${other}'s view ${JSON.stringify(mine)}`, 'the same player (#id), score and time on both screens');
    }
    // Play times break equal scores; a turn duel's scores come from the board (no times are submitted): want.times false.
    if (want.times !== false && (!you.time || !opp.time || !/^\d+:\d\d(\.\d)?$/.test(you.time))) bad(`play times "${you.time}" / "${opp.time}"`, 'm:ss under both cards');
    // Two times in the same second read alike: then, and only then, both show tenths.
    if (want.times !== false && you.time && opp.time) {
      const [a, b] = [you.time, opp.time].map((t) => t.split('.'));
      if ((a[0] === b[0]) !== (a.length === 2) || a.length !== b.length) bad(`play times "${you.time}" / "${opp.time}"`, 'tenths on both when the whole seconds are equal, else m:ss');
    }
    const winCard = w.outcome === 'win' ? you : w.outcome === 'loss' ? opp : null;
    if (winCard && !(winCard.win && winCard.crown)) bad(`winner card is-win=${winCard.win} crown=${winCard.crown}`, 'the winner\'s card ringed with a crown');
    if (w.outcome === 'tie' && !(you.tie && opp.tie)) bad('draw without both cards marked is-tie', 'both cards is-tie');
    if (w.outcome === 'tie' && (you.crown || opp.crown || you.win || opp.win)) bad('a draw with a winner card (crown / is-win)', 'no winner on a draw');
    const wantNote = !!want.timeTie && w.outcome !== 'tie';
    if (wantNote && r.timeNote !== 'Same score, faster time wins') bad(`time note "${r.timeNote}"`, '"Same score, faster time wins" (equal scores, the clock decided)');
    if (!wantNote && r.timeNote) bad(`time note "${r.timeNote}" with scores ${you.score} / ${opp.score}`, 'no time note unless equal scores were split by time');
  }
  return read;
}

/** The opponent left after the game: the result stays, the player is told, and the way on is a new opponent (nobody is left to play
 *  again with). */
export async function resultStays(p, gone) {
  await expect(L(p.page, 'multiplayer.resultsFindNew'), `${p.label}: the way on once ${gone} has left`).toBeVisible({ timeout: 10_000 });
  expect(await waitNotice(p, /left\.$/, { timeout: 5000 })).toBe(`${gone} left.`);
  expect(await mpState(p.page), `${p.label}: the result stays on the screen`).toBe('results');
  await expect(L(p.page, 'multiplayer.headline')).toBeVisible();
  for (const key of ['playAgain', 'resultsChangeGame', 'resultsSeries', 'prompt']) await expect(L(p.page, `multiplayer.${key}`), `${p.label}: no ${key} without an opponent`).toHaveCount(0);
  await expect(L(p.page, 'multiplayer.exitGameLink')).toBeVisible();
}

/** See answers → the answer review modal (score line) → closed with its X; the modal leaves with an exit animation. */
export async function reviewRoundTrip(p, wantScore, { longest = null } = {}) {
  const page = p.page;
  if ((await mpState(page)) === 'results') await optionsShown(p);
  const btn = L(page, 'multiplayer.reviewBtn');
  if (!(await btn.isVisible({ timeout: 3000 }).catch(() => false))) {
    p.audit.violation('review', { selector: '.om-review', measured: 'no See answers button after the round', expected: 'See answers once the player has finished (MP-16)' });
    return;
  }
  await btn.click();
  await expect(L(page, 'multiplayer.review')).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(400);
  const score = ((await L(page, 'multiplayer.reviewScore').innerText({ timeout: 2000 }).catch(() => '')) || '').replace(/[^\d]/g, '');
  if (wantScore != null && score !== String(wantScore)) p.audit.violation('review', { selector: '.ar-score', measured: `review says "Your score ${score}"`, expected: `Your score ${wantScore}` });
  await p.audit.layout({ scope: '.modal-panel' });
  if (longest && !(await scanLongest(p.audit, longest, '.modal-panel'))) p.audit.violation('not-measured', { selector: longest[0].selector, measured: 'not in the review', expected: 'the review is also scanned with the longest names' });
  await p.audit.shot('review');
  await L(page, 'guest.modalClose').click();
  await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 5000 });
}

/** The message at the top of the screen ('' when none), the "+N pts" one apart. */
export const noticeText = (page) => page.evaluate((sel) => {
  const n = [...document.querySelectorAll(sel)].pop();
  return n ? n.textContent.replace(/\s+/g, ' ').trim() : '';
}, NOTICE);

/** Wait for a message at the top of the screen matching `re`. → text | null */
export async function waitNotice(p, re, { timeout = 8000 } = {}) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const t = await noticeText(p.page);
    if (re.test(t)) return t;
    await sleep(100);
  }
  return null;
}

/**
 * MP-18: a passing message lies over the page at the top of the screen and moves nothing on it. `fn` makes the message
 * appear; on every frame from then until `tail` ms after `fn` (4500 sees an info message leave) the boxes of `parts` and the scroll
 * position are compared with those before it. → { text, role, max } of the message; records `notice-moves` / `notice-place`.
 */
export async function noticeMovesNothing(p, parts, fn, { tail = 1500 } = {}) {
  await p.page.evaluate(({ sel, parts }) => {
    const box = () => [...parts.map((s) => { const e = document.querySelector(s); const b = e && e.getBoundingClientRect(); return b ? [b.left, b.top + scrollY, b.width, b.height] : null; }), [scrollX, scrollY]];
    const rec = (window.__mpNote = { first: box(), text: null, role: null, place: null, moved: [], frames: 0, stop: false });
    const tick = () => {
      const n = document.querySelector(sel);
      if (n) {
        rec.frames++;
        rec.text = n.textContent.replace(/\s+/g, ' ').trim() || rec.text;
        rec.role = n.getAttribute('role');
        const b = n.getBoundingClientRect();
        if (!rec.place || b.top >= rec.place.top) rec.place = { top: Math.round(b.top), left: Math.round(b.left), right: Math.round(b.right), bottom: Math.round(b.bottom), fixed: getComputedStyle(n.closest('.nt')).position };
      }
      if (rec.frames) box().forEach((now, i) => {
        const was = rec.first[i];
        const d = !was || !now ? (was === now ? 0 : Infinity) : Math.max(...now.map((v, k) => Math.abs(v - was[k])));
        if (d > 1 && !rec.moved.some((m) => m.i === i)) rec.moved.push({ i, was, now });
      });
      if (!rec.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, { sel: NOTICE, parts });
  await fn();
  await p.page.waitForTimeout(tail);
  const r = await p.page.evaluate(() => { const x = window.__mpNote; x.stop = true; return { ...x, missing: x.first.slice(0, -1).map((b, i) => (b ? null : i)).filter((i) => i !== null), h: innerHeight, w: innerWidth }; });
  const bad = (rule, measured, expected) => p.audit.violation(rule, { selector: NOTICE, measured, expected });
  if (!r.frames) bad('notice-place', 'no message was on the screen', 'a message at the top of the screen');
  for (const i of r.missing) bad('not-measured', `${parts[i]} was not on the page`, 'the parts around the message are measured');
  for (const m of r.moved) bad('notice-moves', `${parts[m.i] ?? 'the scroll position'} went from ${JSON.stringify(m.was)} to ${JSON.stringify(m.now)} from "${r.text}" on`, 'a message moves nothing on the page (MP-18)');
  if (r.place && (r.place.fixed !== 'fixed' || r.place.top < 0 || r.place.bottom > r.h / 3 || r.place.left < 0 || r.place.right > r.w)) bad('notice-place', JSON.stringify(r.place), 'whole on the screen, over the page, in its top third (MP-18)');
  return { text: r.text, role: r.role };
}

/** Was this run's relay and Django started by ui-check (so both share the stack's relay key and 1v1 matches are credited)? */
export function creditsEnabled() {
  const names = (readStack()?.started || []).map((s) => s.name);
  return names.some((n) => n.startsWith('django-')) && names.some((n) => n.startsWith('socket-'));
}
