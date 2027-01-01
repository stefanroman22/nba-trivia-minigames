// Shared building blocks for game adapters (games/<id>.mjs). The adapter contract and the driver
// that calls it live in games/index.mjs and lib/game-driver.mjs; this file only knows how to read a
// round's data and how to act on the shared shell (autocomplete input, round label, end screens).
//
// Where an adapter gets the right answer (spec §7): the round data source first, ctx.fiber as the fallback.
//   ctx.pool(key)           the game's question rows. Single player (lib/game-driver.mjs newCtx default):
//                           capPool(ctx, key) over ctx.cap. Online (Task 8) the driver passes a socket-frame source.
//   capPool(ctx, key)       the game's whole pool as the client received it, from captured JSON:
//                           the bundled `/data/<key>.json` (raw rows) or the manifest-v3 data host
//                           (`<host>/manifest.json` schema 3 + its chunk/single files + lookups,
//                           expanded exactly like src/utils/gameData.ts expand()).
//   fiberRound(ctx, prop)   { rows, index } from the renderer's own props/state (React fiber): the
//                           component whose props hold `prop` (e.g. 'seriesList'), hook 0 = round index.
// The pool is sampled client-side (Math.random), so a round is identified from what the DOM shows
// (season, team names, logo file) and looked up in the captured pool; fiber is used only when that
// lookup finds nothing. answerFrom() returns which one answered (ctx.state.sources counts them); when neither
// knows, noTruth() records a `no-truth` violation and throws — a scenario never passes by guessing.
import { auditOf } from '../lib/audit-of.mjs';
import { tap } from '../lib/person.mjs';
import { L } from '../lib/pagemap.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** THE expand() contract of src/utils/gameData.ts (publish_v3.py): "<prefix>@<lookup>" index → prefix+suffix fields. */
export function expand(rows, lookups) {
  return rows.map((row) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
    const out = {};
    for (const [key, value] of Object.entries(row)) {
      const at = key.indexOf('@');
      if (at < 0) { out[key] = value; continue; }
      const prefix = key.slice(0, at), name = key.slice(at + 1);
      const entry = lookups[name] && lookups[name][value];
      if (!entry || typeof entry !== 'object') return null; // lookup not captured: unusable row
      for (const [suffix, v] of Object.entries(entry)) out[prefix + suffix] = v;
    }
    return out;
  }).filter(Boolean);
}

/**
 * Every row of pool `key` (pool.ts / gameData.ts game key, e.g. 'playoff', 'name-logo', 'mvps') that
 * this page has received so far, or [] when nothing was captured. Rows are in the renderer's shape
 * except for the per-round side swap of SIDE_GAMES (match on the pair, not on team_a/team_b).
 */
export async function capPool(ctx, key) {
  const rows = [];
  // Bundled copy: /data/<key>.json is a raw array; the Django /trivia/pool/ wrapper is { pool }.
  for (const body of await ctx.cap.all(new RegExp(`/data/${key}\\.json(\\?|$)`))) {
    if (Array.isArray(body)) rows.push(...body);
    else if (body && Array.isArray(body.pool)) rows.push(...body.pool);
  }
  // Manifest-v3 data host.
  const manifests = (await ctx.cap.entries(/\/manifest\.json(\?|$)/)).filter((e) => e.body && e.body.schema === 3 && e.body.games);
  for (const m of manifests) {
    const entry = m.body.games[key];
    if (!entry) continue;
    const base = m.url.replace(/\/manifest\.json(\?.*)?$/, '');
    const fileBody = async (p) => {
      const hits = await ctx.cap.entries(`${base}/${p}`);
      return hits.length ? hits[hits.length - 1].body : undefined;
    };
    const lookups = {};
    for (const [name, p] of Object.entries(entry.lookups || {})) {
      const b = await fileBody(p);
      if (Array.isArray(b)) lookups[name] = b;
    }
    const files = entry.file ? [entry.file] : entry.chunks || [];
    for (const p of files) {
      const b = await fileBody(p);
      if (Array.isArray(b)) rows.push(...expand(b, lookups));
    }
  }
  return rows;
}

/**
 * Fallback: the round data the renderer itself holds. Walks up from the game root (`.playing-wrap > .gf`)
 * to the first component whose props have `prop`; its first hook is the round index in every renderer
 * the adapters cover. Props shape only (component names are minified in prod). → { rows, index } | null
 */
export async function fiberRound(ctx, prop, selector = '.playing-wrap > .gf') {
  const props = await ctx.fiber.props(selector, 10).catch(() => null);
  const state = await ctx.fiber.state(selector, 10).catch(() => null);
  if (!props || !state) return null;
  // props[0] is the DOM element's own props; props[i] (i ≥ 1) is the same component as state[i - 1].
  const i = props.findIndex((p, k) => k > 0 && p.props && Array.isArray(p.props[prop]));
  if (i < 1) return null;
  const hooks = state[i - 1] && state[i - 1].hooks;
  const index = Array.isArray(hooks) && typeof hooks[0] === 'number' ? hooks[0] : null;
  return { rows: props[i].props[prop], index };
}

/** No right answer for a round: record `no-truth` (the digest shows it) and fail the test loudly. */
export function noTruth(ctx, what, why = 'not in the round data (ctx.pool) nor in React state') {
  if (ctx.audit) ctx.audit.violation('no-truth', { selector: what, measured: `the adapter cannot tell the right answer: ${why}`, expected: 'every round answerable from captured data' });
  throw new Error(`adapter: cannot determine the right answer for ${what}: ${why}`);
}

/**
 * Resolve a round's answer: `fromCap()` first, `fromFiber()` when it returns nothing. Counts the source in
 * ctx.state.sources. Throws when neither knows the answer — a scenario must never pass by guessing.
 */
export async function answerFrom(ctx, what, fromCap, fromFiber) {
  const src = (ctx.state.sources ||= { cap: 0, fiber: 0 });
  const a = await fromCap();
  if (a != null) { src.cap++; return a; }
  const b = await fromFiber();
  if (b != null) { src.fiber++; return b; }
  return noTruth(ctx, what);
}

/** `ROUND 2/5` / `MATCHUP 3/10` → { n, total } from the status label, or null. */
export async function roundLabel(page) {
  const t = await L(page, 'games.statusLeft').first().textContent({ timeout: 1000 }).catch(() => null);
  const m = /(\d+)\s*\/\s*(\d+)/.exec(t || '');
  return m ? { n: +m[1], total: +m[2] } : null;
}

/**
 * Wait until the next turn is ready (readKey() returns a key ≠ prevKey, the same on two reads 120 ms
 * apart, so a SwapText mid-swap is never read) or the game is over. → { over, key }
 */
export async function nextTurn(page, readKey, prevKey, isOver, { timeout = 15_000 } = {}) {
  const until = Date.now() + timeout;
  let last = null;
  while (Date.now() < until) {
    if (await isOver(page)) return { over: true, key: null };
    const k = await readKey().catch(() => null);
    if (k && k !== prevKey && k === last) return { over: false, key: k };
    last = k;
    await sleep(120);
  }
  throw new Error(`adapter: the next turn never became ready (last key ${JSON.stringify(last)}, previous ${JSON.stringify(prevKey)})`);
}

/**
 * The shell's end states: a ScorePanel in place, or the full-screen GameResult (no .playing-wrap, end buttons).
 * Online (`page.uicOnline`, the multiplayer suite's page view, lib/mp-play.mjs): the renderer hands its score to the
 * match (submitScore) when it ends, so the game is over once the playing screen gave way to waiting / results.
 */
export async function shellIsOver(page) {
  if (page.uicOnline) return page.evaluate(() => !!document.querySelector('.stage-inner .om-stage--play .om-board.is-held') || (!document.querySelector('.stage-inner .om-stage--play') && !!document.querySelector('.stage-inner .om-stage')));
  return page.evaluate(() => {
    const vis = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
    if (vis(document.querySelector('.playing-wrap .scorepanel')) || vis(document.querySelector('.playing-wrap .scorepanel-actions'))) return true; // Career Path: actions alone
    if (document.querySelector('.playing-wrap')) return false;
    const inner = document.querySelector('.stage-inner');
    return !!inner && [...inner.querySelectorAll('button')].some((b) => /Close game/.test(b.textContent || '') && vis(b));
  });
}

/**
 * endReveal of a rounds game that ends on `<RoundRecap>` (Series Winner, Name the Logo, Award Winner): one visible row
 * per round, in play order, each naming that round's right answer and marked right / wrong as it was played.
 */
export async function recapReveal(page, ctx, turns) {
  const rows = await page.evaluate(() => [...document.querySelectorAll('.playing-wrap .recap-row')].map((el) => {
    const box = el.getBoundingClientRect();
    return {
      visible: box.height > 0 && getComputedStyle(el).visibility !== 'hidden',
      answer: (el.querySelector('.recap-answer')?.textContent || '').replace(/^(Right|Wrong): /, '').trim(),
      right: el.classList.contains('is-right'),
      wrong: el.classList.contains('is-wrong'),
    };
  }));
  const problems = [];
  if (rows.length !== turns.length) problems.push(`${rows.length} recap rows for ${turns.length} rounds`);
  rows.forEach((r, i) => {
    const t = turns[i];
    if (!t) return;
    if (!r.visible) problems.push(`recap row ${i + 1} is not visible`);
    if (t.truth != null && !r.answer.includes(String(t.truth))) problems.push(`recap row ${i + 1} reads "${r.answer}", the right answer was "${t.truth}"`);
    if (r.right !== !!t.correct || r.wrong !== !t.correct) problems.push(`recap row ${i + 1} is not marked ${t.correct ? 'right' : 'wrong'}`);
  });
  return problems;
}

const flagged = new WeakMap(); // audit → the once-per-test problems already recorded
const once = (page, rule, v) => {
  const audit = auditOf(page);
  if (!audit) return;
  if (!flagged.has(audit)) flagged.set(audit, new Set());
  if (flagged.get(audit).has(rule)) return;
  flagged.get(audit).add(rule);
  audit.violation(rule, v);
};
export const LIST = '[role="listbox"]';
const left = new WeakSet();
/** From now on typeAndConfirm leaves an open list alone on this page instead of closing it for the next step. */
export const leaveList = (page) => left.add(page);

/**
 * Type a guess and press the submit button the way a person does: tap the field, type, tap the button, and never press
 * Escape first. That key hid the suggestion list that stayed open over the answer in 8 games. Records (once per test):
 *   list-out-of-view  the list is open and not one whole suggestion is on the screen
 *   list-covers       the open list lies on the submit button (a tap lands on a suggestion)
 *   list-stays-open   the list is still there 700 ms after the submit
 * After a problem the list is closed by hand, so the rest of the game is still checked.
 */
export async function typeAndConfirm(page, text, { input = L(page, 'games.comboInput'), confirm = L(page, 'games.confirmBtn') } = {}) {
  await tap(input);
  await input.fill(text);
  const list = page.locator(LIST).first();
  const open = await list.waitFor({ state: 'visible', timeout: 250 }).then(() => true, () => false);
  if (open) {
    await page.waitForTimeout(200); // its 0.18 s entrance
    const at = await page.evaluate((sel) => {
      const items = [...document.querySelectorAll(`${sel} [role="option"]`)].map((o) => {
        const r = o.getBoundingClientRect();
        // Sideways with the keyboard up the list lies over the bar at the top (ui.css [data-kb]): then the bar hides nothing.
        return { top: r.top, bottom: r.bottom, onTop: o.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 3)) };
      });
      const bar = [...document.querySelectorAll('nav')].map((n) => ({ r: n.getBoundingClientRect(), p: getComputedStyle(n).position })).filter((n) => /sticky|fixed/.test(n.p) && n.r.top <= 1).reduce((m, n) => Math.max(m, n.r.bottom), 0);
      const vh = document.documentElement.clientHeight;
      return { n: items.length, whole: items.filter((r) => (r.top >= bar - 1 || (r.top >= -1 && r.onTop)) && r.bottom <= vh + 1).length, first: items[0] ? Math.round(items[0].top) : null, vh };
    }, LIST).catch(() => null);
    if (at && at.n && !at.whole) once(page, 'list-out-of-view', { selector: LIST, measured: `${at.n} suggestions, none whole on the screen (the first at y ${at.first} of ${at.vh})`, expected: 'at least one whole suggestion visible while typing' });
  }
  try {
    await tap(confirm, { timeout: open ? 2500 : 15_000 });
  } catch (e) {
    if (!open) throw e;
    once(page, 'list-covers', { selector: LIST, measured: 'the open suggestion list covers the submit button', expected: 'the button can be tapped while the list is open' });
    await input.press('Escape');
    await confirm.click();
  }
  if (!open) return;
  const closed = await list.waitFor({ state: 'hidden', timeout: 700 }).then(() => true, () => false);
  if (closed) return;
  once(page, 'list-stays-open', { selector: LIST, measured: 'the suggestion list is still open 700 ms after the guess was submitted', expected: 'the list closes on submit' });
  if (!left.has(page)) await input.press('Escape', { timeout: 1000 }).catch(() => {});
}

/** RegExp matching exactly `text` (trimmed), for Playwright `hasText`. */
export const exactly = (text) => new RegExp(`^\\s*${String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);

/**
 * Wrong guesses that never run out: made-up names no board or lineup can contain. Fan Favorites and Starting Five take free
 * text (Confirm / Enter submit whatever is typed; the autocomplete only suggests), so these are submittable; callers still
 * filter them with the game's own matcher.
 */
export const syntheticNames = (count = 20) => Array.from({ length: count }, (_, i) => `Zzq Notaplayer ${i + 1}`);

/** src/utils/answerMatch.ts normalizeAnswer. */
export const normAnswer = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’.,-]/g, '').replace(/\s+/g, ' ').trim();

/** src/utils/answerMatch.ts nameKey: normalizeAnswer without spaces (a space typed for an apostrophe, hyphen or dot still matches). */
const nameKey = (s) => normAnswer(s).replace(/\s+/g, '');

const NAME_SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;
/** src/utils/questions.ts withoutSuffix: "Bobby Portis Jr." → "Bobby Portis", or null when the name carries no suffix. */
const withoutSuffix = (name) => (NAME_SUFFIX.test(name) ? name.replace(NAME_SUFFIX, '') : null);

/**
 * src/utils/questions.ts buildNameLookup(names).resolveIds over the captured autocomplete list: typed text → every id it
 * means, by precedence. An exact full name or alias wins outright ("Gary Payton" is only Gary Payton, never Gary Payton II;
 * two Eddie Johnsons are both ids), else the suffix-less match ("Bobby Portis" → "Bobby Portis Jr."), else the text without
 * a suffix the name does not carry ("Mike Conley Jr"). Pair it with pickGuessId to choose among the ids.
 * → (text) => number[]
 */
export function lookupIds(names) {
  const exact = new Map();
  const loose = new Map();
  const add = (m, key, id) => {
    if (!key) return;
    const ids = m.get(key);
    if (!ids) m.set(key, [id]);
    else if (!ids.includes(id)) ids.push(id);
  };
  for (const n of names) {
    add(exact, nameKey(n.full_name), n.id);
    for (const a of n.aliases || []) add(exact, nameKey(a), n.id);
    for (const s of [n.full_name, ...(n.aliases || [])]) {
      const bare = withoutSuffix(s);
      if (bare) add(loose, nameKey(bare), n.id);
    }
  }
  return (guess) => {
    const key = nameKey(guess);
    const hit = exact.get(key) ?? loose.get(key);
    if (hit && hit.length) return [...hit];
    const bare = withoutSuffix(String(guess).trim());
    return bare ? [...(exact.get(nameKey(bare)) ?? [])] : [];
  };
}

/**
 * src/utils/questions.ts pickGuessId: which of a typed name's players (lookupIds) a guess means: the target when it is one
 * of them (the mystery is the second of two Eddie Johnsons), else the first one `accept` allows (every one by default),
 * else null.
 */
export function pickGuessId(ids, targetId, accept) {
  if (targetId != null && ids.includes(targetId)) return targetId;
  return ids.find((id) => !accept || accept(id)) ?? null;
}

/** A pool value different from `right` (normalised like src/utils/answerMatch.ts), for a wrong guess. */
export function wrongFrom(values, right) {
  const r = normAnswer(right);
  const pick = values.find((v) => v && normAnswer(v) !== r);
  if (!pick) throw new Error(`adapter: no wrong answer available besides "${right}"`);
  return pick;
}

/**
 * The single-question payloads (career-path, who-are-ya: `{ schema, game, qid, player }`) the page received, in
 * arrival order, newest last. Dev reads them from the questions store, prod from the manifest-v3 host; either way
 * the body carries `game` and `player`. → [{ qid, player }]
 */
export async function capQuestions(ctx, game) {
  const out = [];
  for (const b of await payloads(ctx, game)) {
    if (b && typeof b === 'object' && !Array.isArray(b) && b.game === game && b.player && typeof b.player.full_name === 'string') out.push({ qid: b.qid, player: b.player });
  }
  return out;
}

/**
 * Every JSON body that may hold a question game's payload, oldest first: single player the captured HTTP bodies,
 * online (ctx.online) the round the relay dealt over the socket (ctx.pool(game): lib/mp-pool.mjs).
 */
export async function payloads(ctx, game) {
  if (ctx.online) return ctx.pool(game);
  return (await ctx.cap.entries(/./)).map((e) => e.body);
}

/** The question games' autocomplete list the page received ([{ id, full_name, … }]), or []. */
export async function capNames(ctx) {
  let best = [];
  for (const e of await ctx.cap.entries(/./)) {
    const b = e.body;
    if (Array.isArray(b) && b.length > best.length && b[0] && typeof b[0] === 'object' && typeof b[0].full_name === 'string' && b[0].id != null) best = b;
  }
  return best;
}

/** Presses Give up (components/GiveUp.tsx) and checks the message that follows: "It was <name>" in the bad colour (Rule 6.0). */
export async function pressGiveUp(page, ctx, name) {
  page.on('request', (r) => { if (r.method() === 'POST' && /\/log-session\/?$/.test(new URL(r.url()).pathname)) ctx.state.sent = r.postDataJSON()?.score; });
  await L(page, 'games.cxGiveUp').click();
  const pop = await page.waitForFunction((name) => {
    const el = [...document.querySelectorAll('.feedback-slot > *')].find((e) => e.getBoundingClientRect().height > 0);
    return el && (el.textContent || '').includes(name) ? { text: el.textContent.replace(/\s+/g, ' ').trim(), color: getComputedStyle(el).color } : false;
  }, name, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
  if (!pop) return ctx.audit.violation('feedback-missing', { selector: '.feedback-slot > *', measured: 'no "It was <name>" popup after Give up', expected: 'Give up states the answer (Rule 6.0)' });
  const bad = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--bad)'; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  if (pop.text !== `It was ${name}` || pop.color !== bad) ctx.audit.violation('feedback-copy', { selector: '.feedback-slot > *', measured: `"${pop.text}" in ${pop.color} after Give up`, expected: `"It was ${name}" in var(--bad) ${bad}` });
}

/** The settled points at the end, shown and (after pressGiveUp) sent, for the ends the driver does not count itself (`giveup`,
 *  `daily-lock`): a problem, or null. */
export async function scoreProblem(page, ctx, want) {
  if (ctx.state.sent !== undefined && ctx.state.sent !== want) return `${ctx.state.sent} points were sent, expected ${want}`;
  const got = await page.evaluate(() => document.querySelector('.playing-wrap .scorepanel-num')?.textContent.replace(/[^\d]/g, '') ?? null);
  return got === String(want) ? null : `the end shows ${got ?? 'no'} points, expected ${want}`;
}

/**
 * In the page: the row over the stage, its name left and How to play at the right edge. `series`: between them GAME 1 OF 3, in the
 * middle and without a dot (up to 24px off on a phone; on a `wide` screen right after a name longer than half the row); no pill otherwise
 * (GAME_DESIGN, the stage). → what is wrong
 */
export const titleRow = ({ series, wide }) => {
  const row = document.querySelector('.stage-title').getBoundingClientRect(), at = (q) => document.querySelector(`.stage-title ${q}`)?.getBoundingClientRect();
  const name = at('h1'), pill = at('.chip'), info = at('.info-btn'), bad = [];
  if (!name || !info) return ['the name or the How to play button is missing'];
  const text = document.createRange();
  text.selectNodeContents(document.querySelector('.stage-title h1'));
  const end = text.getBoundingClientRect().right;
  if (Math.abs(name.left - row.left) > 1) bad.push(`the name starts ${Math.round(name.left - row.left)}px from the left`);
  if (Math.abs(row.right - info.right) > 1) bad.push(`How to play stands ${Math.round(row.right - info.right)}px from the right edge`);
  if (end > info.left) bad.push('the name runs under the How to play button');
  if (!series) return pill ? [...bad, `a pill "${document.querySelector('.stage-title .chip').textContent}"`] : bad;
  if (!pill) return [...bad, 'no pill'];
  const off = Math.round((pill.left + pill.right - row.left - row.right) / 2), after = pill.left - end;
  if (Math.abs(off) > (wide ? 2 : 24) && !(wide && off > 0 && after <= 10)) bad.push(`the pill stands ${off}px from the middle`);
  if (after < 0 || pill.right > info.left) bad.push('the pill lies on the name or the button');
  if (document.querySelector('.stage-title .chip .dot')) bad.push('the pill has a dot');
  return bad;
};
