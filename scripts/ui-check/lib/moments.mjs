// Things that are only true or false for a moment, measured in the page: does a text come in or snap in, is a control
// still live while the answer shows, does a key get its colour before its tile, is a line on the centre, can it be read.
// The functions marked "in page" run through inPage() (lib/detect.mjs), so they use its helpers and nothing else.
import { alphaOf, cssPath, effectiveOpacity, inPage, isShown } from './detect.mjs';

/** In page: record every text that is new in `container`, with its opacity on the first frame it is there. */
export function textStart({ container }) {
  const rec = (window.__uicText = { stop: false, news: [] });
  const read = () => {
    const now = new Map();
    for (const root of document.querySelectorAll(container)) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode());) {
        const text = n.nodeValue.trim(), el = n.parentElement;
        if (!text || !el || el.closest('[aria-hidden="true"], script, style') || !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
        const o = effectiveOpacity(el);
        if (!now.has(text) || now.get(text).o < o) now.set(text, { o, at: cssPath(el) });
      }
    }
    return now;
  };
  let last = read();
  const tick = () => {
    const now = read();
    for (const [text, v] of now) if (!last.has(text)) rec.news.push({ text: text.slice(0, 40), opacity: Math.round(v.o * 100) / 100, selector: v.at });
    last = now;
    if (!rec.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** `text-snap`: `go` puts new text in `container` at full strength in one frame instead of fading it in. `none`: the step may
 *  bring no new text (a search that only takes cards away); otherwise no new text is `not-measured`. */
export async function swaps(audit, label, container, go, { settle = 700, ignore = null, none = false } = {}) {
  const { page } = audit;
  await page.evaluate(inPage(textStart, { container }));
  await go();
  await page.waitForTimeout(settle);
  const news = await page.evaluate(() => { window.__uicText.stop = true; return window.__uicText.news; });
  const snapped = news.filter((n) => n.opacity > 0.6 && !(ignore && ignore.test(n.text)));
  if (!news.length && !none) audit.violation('not-measured', { selector: container, measured: `${label}: no new text came in`, expected: 'the step changes what is written there' });
  if (snapped.length) audit.violation('text-snap', { selector: snapped[0].selector, measured: `${label}: ${snapped.slice(0, 3).map((n) => `"${n.text}"`).join(', ')} there in one frame (${snapped.length} of ${news.length} new texts)`, expected: 'new text fades or slides in over several frames' });
  return news;
}

/** `height-jump`: the box takes its new height in one frame. audit.motion() excuses a box while something inside it animates,
 *  and the cards of a list fade in on their own; here only the height of the box itself counts. */
export async function glides(audit, label, selector, go) {
  const { page } = audit;
  await page.evaluate((selector) => {
    const rec = (window.__uicTall = { stop: false, h: [] });
    const tick = () => { const el = document.querySelector(selector); if (el) rec.h.push(Math.round(el.getBoundingClientRect().height)); if (!rec.stop) requestAnimationFrame(tick); };
    tick();
  }, selector);
  await go();
  await page.waitForTimeout(700);
  const h = await page.evaluate(() => { window.__uicTall.stop = true; return window.__uicTall.h; });
  if (!h.length) { audit.violation('not-measured', { selector, measured: `${label}: the box is not there`, expected: 'its height is followed' }); return { from: null, to: null, between: 0 }; }
  const from = h[0], to = h[h.length - 1];
  const between = new Set(h.filter((v) => v > Math.min(from, to) + 4 && v < Math.max(from, to) - 4)).size;
  if (Math.abs(to - from) > 40 && between < 1) audit.violation('height-jump', { selector, measured: `${label}: ${from} → ${to}px in one frame`, expected: 'the box glides to its new height' });
  return { from, to, between };
}

/** In page: contrast of every shown text in `scope` against the first solid colour behind it. */
export function contrastScan({ scope, min = 4.5 }) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const lum = (c) => { const [r, gr, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; };
  const out = [], seen = new Set();
  for (const root of document.querySelectorAll(scope)) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      const el = n.parentElement;
      if (!n.nodeValue.trim() || !el || seen.has(el) || !isShown(el) || el.closest(':disabled, [aria-disabled="true"]')) continue;
      seen.add(el);
      let bg = null;
      for (let p = el; p && !bg; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.backgroundImage !== 'none') break; if (alphaOf(cs.backgroundColor) > 0.95) bg = cs.backgroundColor; }
      if (!bg) continue; // a picture or a gradient: for the eye to judge
      const cs = getComputedStyle(el), a = lum(rgb(cs.color)), b = lum(rgb(bg));
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const size = parseFloat(cs.fontSize), large = size >= 24 || size >= 18.66 && +cs.fontWeight >= 700;
      if (ratio < (large ? 3 : min) - 0.05) out.push({ rule: 'contrast', selector: cssPath(el), measured: `"${n.nodeValue.trim().slice(0, 30)}" ${ratio.toFixed(1)}:1 (${cs.color} on ${bg})`, expected: `≥ ${large ? 3 : min}:1` });
    }
  }
  return out;
}
export async function contrast(audit, scope) {
  if (!(await audit.page.locator(scope).filter({ visible: true }).count())) { audit.violation('not-measured', { selector: scope, measured: 'not on the screen', expected: 'its contrast is measured' }); return []; }
  const found = await audit.page.evaluate(inPage(contrastScan, { scope }));
  const kinds = new Set();
  for (const { rule, ...v } of found) { const k = v.measured.replace(/^"[^"]*" /, '') + v.selector.split(' > ').pop().replace(/:nth-of-type\(\d+\)/g, ''); if (!kinds.has(k)) { kinds.add(k); audit.violation(rule, v); } }
  return found;
}

/** In page: which of the shown controls still take input. */
export const liveOnes = (selectors) => selectors.filter((s) => [...document.querySelectorAll(s)].some((el) => el.getClientRects().length && !el.disabled && !el.readOnly && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[inert], fieldset:disabled')));

/** In page: from now on, the first frame on which the background of each `pairs` element ([{ name, tile, key }], indexes into
 *  the two selectors) changes. */
export function colourStart({ tiles, keys, pairs }) {
  const T = [...document.querySelectorAll(tiles)], K = [...document.querySelectorAll(keys)];
  const bg = (el) => getComputedStyle(el).backgroundColor;
  const t0 = performance.now();
  window.__uicTurn = null; // when the first tile starts to turn
  const rows = (window.__uicColour = pairs.map((p) => ({ name: p.name, tile: null, key: null, a: T[p.tile], b: K[p.key], a0: bg(T[p.tile]), b0: bg(K[p.key]) })));
  const tick = () => {
    const t = Math.round(performance.now() - t0);
    if (window.__uicTurn === null && T[0].getAnimations({ subtree: true }).some((a) => a.playState === 'running')) window.__uicTurn = t;
    for (const r of rows) { if (r.tile === null && bg(r.a) !== r.a0) r.tile = t; if (r.key === null && bg(r.b) !== r.b0) r.key = t; }
    if (t < 4000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export const turnRead = () => window.__uicTurn;
export const colourRead = () => window.__uicColour.map(({ name, tile, key }) => ({ name, tile, key }));
/** The keys that gave the answer away: coloured before their tile (50 ms of slack: three frames). */
export const tooEarly = (rows) => rows.filter((r) => r.tile !== null && r.key !== null && r.key < r.tile - 50);

/** In page: when the right answer's message shows against when the last tile of its row turns ({ tile, message } ms, null = never). */
export function messageStart({ tiles, message }) {
  const seen = (window.__uicMessage = { tile: null, message: null });
  const bg = (el) => getComputedStyle(el).backgroundColor;
  const T = [...document.querySelectorAll(tiles)], last = T[T.length - 1], was = bg(last), t0 = performance.now();
  const tick = () => {
    const t = Math.round(performance.now() - t0);
    if (seen.tile === null && bg(last) !== was) seen.tile = t;
    if (seen.message === null && [...document.querySelectorAll(message)].some((e) => /^Correct/.test(e.textContent.trim()) && e.getClientRects().length)) seen.message = t;
    if (t < 8000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
export const messageRead = () => window.__uicMessage;

/** In page: px between the centre lines of `part` and `box`. */
export const offCentre = ({ part, box }) => {
  const mid = (el) => { const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; };
  const p = document.querySelector(part), b = p && p.closest(box);
  return b ? Math.round(Math.abs(mid(p) - mid(b)) * 10) / 10 : null;
};

/** In page: how much of the shown `part` (0 to 1) lies under or over a shown `other`; null when `part` is not there. */
export const overlap = ({ part, other }) => {
  const box = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  const p = box(part)[0];
  if (!p) return null;
  return Math.max(0, ...box(other).map((o) => (Math.max(0, Math.min(p.right, o.right) - Math.max(p.left, o.left)) * Math.max(0, Math.min(p.bottom, o.bottom) - Math.max(p.top, o.top))) / (p.width * p.height)));
};

/** In page: of the shown `selector` elements, those without any `want` ('green' or 'red') in the text, border and fill colours
 *  of the element and what is in it (GAME_DESIGN 7.1: got is green, missed is red). Brand orange is neither. */
export function wrongHue({ selector, want }) {
  const hue = (c) => {
    const n = (c.match(/[\d.]+/g) || []).map(Number), [r, g, b] = n;
    if (n.length < 3 || n[3] === 0 || Math.max(r, g, b) - Math.min(r, g, b) < 60) return null;
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const is = { green: (h) => h > 90 && h < 170, red: (h) => h > 340 || h < 12 }[want];
  return [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length).filter((el) => {
    const colours = [el, ...el.querySelectorAll('*')].flatMap((x) => { const s = getComputedStyle(x); return [s.color, parseFloat(s.borderTopWidth) ? s.borderTopColor : '', s.backgroundColor]; });
    return !colours.map(hue).some((h) => h !== null && is(h));
  }).length;
}

/** In page: the ways `value` (a number from 1,000 up) is written, other than "12,345". */
export function pointsWritten({ value }) {
  const good = value.toLocaleString('en-US'), any = new RegExp(`(?<!\\d)${String(value).replace(/\B(?=(\d{3})+$)/g, "[.,'’\\s]?")}(?!\\d)`, 'g');
  const out = [], seen = { good: 0 }, walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const el = n.parentElement;
    if (!el || el.closest('script, style, noscript') || !el.getClientRects().length) continue;
    for (const [m] of n.nodeValue.matchAll(any)) { if (m === good) seen.good++; else out.push({ written: m, selector: cssPath(el) }); }
  }
  return { good: seen.good, bad: out };
}

/** What the side card may not say once the match is over. */
export const STILL_RUNNING = /in progress|in a match/i;
