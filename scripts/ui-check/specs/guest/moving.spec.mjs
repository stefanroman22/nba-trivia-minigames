// Moving between pages, by clicking: where a page opens, where Back and Forward put you, that every kind of link plays
// the same single fade, that nothing visible jumps, and that Back closes an open window before it leaves the page.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { chipsMode, drawerMode, gameById, openDrawer, openLogin, playableGames, railTarget, tileFor, valleys, LOCAL_LOAD } from '../../lib/guest.mjs';

const NEAR = 3; // Back / Forward land this close to where you were (UI-25)
const JUMP = 8; // px the page may move while it is still (or already) visible

/**
 * Record on every frame of `go`, plus `tail` ms: scroll position, path, page opacity, the height of a game's stage, and
 * `top`, where one thing in the middle of the screen stands (`id` changes with the thing): content that grows above the
 * screen changes the scroll position and moves nothing a person sees.
 */
async function recordMove(page, go, tail = 1300) {
  await page.evaluate(() => {
    const rec = (window.__mv = { rows: [], stop: false });
    let mark = null, id = 0;
    const tick = () => {
      const el = document.querySelector('#root > div'), stage = document.querySelector('.stage-shell');
      let r = mark && mark.isConnected ? mark.getBoundingClientRect() : null;
      if (!r || r.bottom < 0 || r.top > innerHeight) { mark = document.elementFromPoint(innerWidth / 2, innerHeight / 2); id++; r = mark ? mark.getBoundingClientRect() : { top: 0 }; }
      rec.rows.push({ y: Math.round(window.scrollY), path: location.pathname, o: el ? +getComputedStyle(el).opacity : 0, id, top: r.top, stage: stage ? stage.offsetHeight : null });
      if (!rec.stop && rec.rows.length < 3000) requestAnimationFrame(tick);
    };
    tick();
  });
  await go();
  await page.waitForTimeout(tail);
  return page.evaluate(() => { window.__mv.stop = true; return window.__mv.rows; });
}
/** The furthest the page moved between two frames that both show it: { by, from, to } of the whole visible travel. */
function visibleTravel(rows) {
  let by = 0, from = null;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    if (a.o < 0.5 || b.o < 0.5 || a.y === b.y) continue;
    const seen = a.id === b.id ? Math.min(Math.abs(b.y - a.y), Math.abs(b.top - a.top)) : Math.abs(b.y - a.y);
    if (seen < 1) continue;
    by += seen;
    from ??= a.y;
  }
  return { by: Math.round(by), from };
}
/** `stage-resizes`: a game's start screen changes height while it opens, and everything under it moves along. */
function stageStill(audit, at, rows) {
  const h = rows.filter((r) => r.stage && r.o >= 0.5).map((r) => r.stage);
  if (h.length && Math.max(...h) - Math.min(...h) > 2) audit.violation('stage-resizes', { ...at, selector: '.stage-shell', measured: `${Math.min(...h)} to ${Math.max(...h)}px high while the page opens`, expected: 'one height from the first frame' });
}
const y = (page) => page.evaluate(() => Math.round(window.scrollY));
const scrollBy = async (page, top) => { await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), top); await page.waitForTimeout(250); return y(page); };
const footerLink = (page, href) => page.locator(`footer.site-footer a[href="${href}"]`);
/** Bring a link on screen the way a thumb does, without the page's smooth scrolling running into the click. */
const show = async (page, loc) => { await loc.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await page.waitForTimeout(250); };

test('[G-MOVE-01] @sizes every kind of link opens the new page at the top, with one fade and no visible jump', async ({ page, audit, vp }) => {
  test.setTimeout(150_000);
  const a = gameById('series-winner'), b = gameById('name-logo');
  const HOME = { path: '/', ready: '#games-grid .gtile' }, GAME = { path: a.path, ready: '.stage-col .idle' }, LEGAL = { path: '/privacy', ready: 'main article h1' };
  const kinds = [
    { kind: 'game card', on: HOME, link: () => tileFor(page, b), to: b.path },
    { kind: 'footer game link', on: HOME, link: () => footerLink(page, b.path), to: b.path },
    { kind: 'footer page link', on: GAME, link: () => footerLink(page, '/terms'), to: '/terms' },
    { kind: chipsMode(vp) ? 'game chip' : 'game rail', on: GAME, link: () => railTarget(page, vp, b), to: b.path, keep: true },
    { kind: 'logo', on: LEGAL, from: 900, link: () => L(page, 'common.navBrand'), to: '/', keep: true },
  ];
  for (const k of kinds) {
    await test.step(k.kind, async () => {
      await audit.goto(k.on.path, { waitFor: k.on.ready });
      const link = k.link();
      if (!k.keep) await show(page, link); else if (k.from) await scrollBy(page, k.from);
      const start = await y(page);
      const rows = await recordMove(page, async () => { await link.click(); await expect(page).toHaveURL(new RegExp(`${k.to}$`)); });
      stageStill(audit, { route: k.to }, rows.filter((r) => r.path !== k.on.path));
      const end = rows[rows.length - 1], ops = rows.map((r) => r.o), dips = valleys(ops), travel = visibleTravel(rows);
      const at = { selector: k.kind, route: k.on.path };
      if (end.y > 2) audit.violation('opens-not-at-top', { ...at, measured: `${k.on.path} (scrolled to ${start}) → ${k.to} opens at ${end.y}px`, expected: 'a new page opens at the top' });
      if (dips !== 1 || Math.min(...ops) > 0.5) audit.violation('link-fade', { ...at, measured: Math.min(...ops) > 0.5 ? `no fade (opacity never below ${Math.min(...ops).toFixed(2)})` : `${dips} fades`, expected: 'the same single fade for every kind of link' });
      if (travel.by > JUMP) audit.violation('visible-jump', { ...at, measured: `the page moved ${travel.by}px while it was visible (from ${travel.from}px)`, expected: `at most ${JUMP}px while the page can be seen` });
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-MOVE-02] @sizes Back and Forward return to where you were on the page', async ({ page, audit }) => {
  test.setTimeout(120_000);
  const g = gameById('name-logo');
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await show(page, tileFor(page, g));
  const spots = { '/': await y(page) };
  await tileFor(page, g).click();
  await expect(page).toHaveURL(new RegExp(`${g.path}$`));
  await expect(L(page, 'guest.gameTitle')).toHaveText(g.heading);
  await page.waitForTimeout(900);
  await show(page, footerLink(page, '/privacy'));
  spots[g.path] = await y(page);
  await footerLink(page, '/privacy').click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.waitForTimeout(900);
  spots['/privacy'] = await scrollBy(page, 700);

  const steps = [['Back', g.path], ['Back', '/'], ['Forward', g.path], ['Forward', '/privacy']];
  for (const [button, path] of steps) {
    await test.step(`${button} to ${path}`, async () => {
      const rows = await recordMove(page, async () => {
        await (button === 'Back' ? page.goBack({ waitUntil: 'commit' }) : page.goForward({ waitUntil: 'commit' }));
        await expect(page).toHaveURL(new RegExp(`${path}$`));
      }, 1500);
      const now = rows[rows.length - 1].y;
      if (Math.abs(now - spots[path]) > NEAR) audit.violation('back-lost-place', { selector: button, route: path, measured: `${button} to ${path} lands at ${now}px, you were at ${spots[path]}px`, expected: `within ${NEAR}px of where you were` });
      const travel = visibleTravel(rows.filter((r) => r.path === path));
      if (travel.by > NEAR) audit.violation('visible-jump', { selector: button, route: path, measured: `after ${button} the page moved ${travel.by}px in sight (from ${travel.from}px)`, expected: 'the page appears where it stays' });
      stageStill(audit, { route: path }, rows.filter((r) => r.path === path));
      spots[path] = now; // the next step is judged on its own
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-MOVE-03] @sizes Back closes an open window first and leaves the page behind it alone', async ({ page, audit, vp }) => {
  test.setTimeout(120_000);
  const g = gameById('series-winner');
  const panel = () => L(page, 'guest.modalPanel');
  const windows = [
    { name: 'log in', path: '/', open: () => openLogin(page, vp), box: panel },
    { name: 'feedback', path: '/', open: async () => { await show(page, L(page, 'guest.feedbackBandBtn')); await L(page, 'guest.feedbackBandBtn').click(); }, box: panel },
    { name: 'how to play', path: g.path, open: () => L(page, 'guest.gameInfoBtn').click(), box: panel },
    ...(drawerMode(vp) ? [{ name: 'menu', path: g.path, open: () => openDrawer(page), box: () => L(page, 'common.drawer') }] : []),
  ];
  for (const w of windows) {
    await test.step(w.name, async () => {
      // Arrive by a click, so there is a page to go back to.
      const from = w.path === '/' ? '/privacy' : '/';
      await audit.goto(from, { waitFor: from === '/' ? '#games-grid .gtile' : 'main article h1' });
      const link = w.path === '/' ? L(page, 'common.navBrand') : tileFor(page, g);
      if (w.path !== '/') await show(page, link);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${w.path}$`));
      await page.waitForTimeout(900);
      await w.open();
      await expect(w.box()).toBeVisible();
      await page.waitForTimeout(400);
      await page.goBack({ waitUntil: 'commit' });
      await page.waitForTimeout(900);
      const path = new URL(page.url()).pathname, open = await w.box().isVisible();
      if (path !== w.path || open) {
        audit.violation('back-window', { selector: `${w.name} window`, route: w.path, measured: `after Back: ${open ? 'the window is still open' : 'the window closed'}, the page is ${path}`, expected: `the window closes and the page stays ${w.path}` });
        await audit.shot(`back-${w.name.replace(/\W+/g, '-')}`);
        return;
      }
      // Closed by Back: the next Back leaves the page as usual.
      await page.goBack({ waitUntil: 'commit' });
      await page.waitForTimeout(600);
      const next = new URL(page.url()).pathname;
      if (next !== from) audit.violation('back-window', { selector: `${w.name} window`, route: w.path, measured: `the second Back goes to ${next}`, expected: from });
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-RAIL-01] @sizes the game you are on shows in the list of games, and the count matches the list', async ({ page, audit, vp }) => {
  test.setTimeout(60_000);
  const g = playableGames().at(-1); // the last one: the furthest to scroll
  await audit.goto(g.path, { waitFor: '.stage-col .idle' });
  const chips = chipsMode(vp);
  await page.waitForTimeout(700);
  const at = await page.evaluate(({ box, item }) => {
    const b = document.querySelector(box).getBoundingClientRect(), el = document.querySelector(item), r = el && el.getBoundingClientRect();
    return r ? { hidden: Math.round(Math.max(b.left - r.left, r.right - b.right, b.top - r.top, r.bottom - b.bottom)) } : null;
  }, chips ? { box: '.rail-strip', item: '.rail-strip .rail-chip.is-active' } : { box: 'aside.rail', item: 'aside.rail .rail-item.is-active' });
  if (!at || at.hidden > 4) audit.violation('current-hidden', { selector: chips ? '.rail-chip.is-active' : '.rail-item.is-active', measured: at ? `${at.hidden}px of ${g.name} lies outside the list` : 'no current game marked', expected: 'the current game is in view in the list' });
  if (!chips) {
    const { head, rows } = await page.evaluate(() => ({ head: document.querySelector('aside.rail').innerText.split('\n').slice(0, 3).join(' '), rows: [...document.querySelectorAll('aside.rail .rail-item:not([disabled]):not(.is-random)')].length }));
    const n = +(/\b(\d+)\b/.exec(head) || [])[1];
    if (n !== playableGames().length || rows !== n) audit.violation('wrong-count', { selector: 'aside.rail', measured: `the list says ${Number.isNaN(n) ? 'no number' : `${n} games`}, ${playableGames().length} can be played (${rows} enabled)`, expected: `${playableGames().length}` });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
