// Guest navigation: top nav / drawer, footer, game rail and chips, landing grid.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { drawerMode, chipsMode, openDrawer, playableGames, gameById, railTarget, explainDisabled, recordFrames, slideLeftSummary, valleys, searchLatency, apiBase, LOCAL_LOAD } from '../../lib/guest.mjs';
import { visibleGames } from '../../lib/games-catalog.mjs';

const ALL_GAMES = /\/all-games$/;

const modalTitle = (page) => L(page, 'guest.modalTitle');
const pageScrollTop = (page) => page.evaluate(() => window.scrollY);

test('[G-NAV-01] top nav links and the mobile drawer each do what they say', async ({ page, audit, vp }) => {
  test.setTimeout(150_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  const first = gameById('series-winner');

  if (!drawerMode(vp)) {
    await expect(L(page, 'common.navGames')).toBeVisible();
    await expect(L(page, 'common.navAdmin')).toHaveCount(0);

    await test.step('Feedback opens the feedback modal', async () => {
      await L(page, 'common.navFeedback').click();
      await expect(modalTitle(page)).toHaveText('Feedback');
      await page.keyboard.press('Escape');
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
    });
    await test.step('Sign In opens the login modal and is as tall as the hero buttons', async () => {
      const [bar, hero] = await Promise.all([L(page, 'common.navLogin').boundingBox(), L(page, 'guest.heroPlayToday').boundingBox()]);
      if (Math.abs(bar.height - hero.height) > 1) audit.violation('button-size', { selector: 'nav Sign In', measured: `${bar.height}px`, expected: `${hero.height}px, as the hero's buttons` });
      await L(page, 'common.navLogin').click();
      await expect(modalTitle(page)).toHaveText('Log in');
      await page.keyboard.press('Escape');
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
    });
    await test.step('Games opens All games and marks the link', async () => {
      await L(page, 'common.navGames').click();
      await expect(page).toHaveURL(ALL_GAMES);
      await expect(L(page, 'guest.allGamesTiles').first()).toBeVisible();
      await expect(L(page, 'common.navGames')).toHaveAttribute('aria-current', 'page');
    });
    await test.step('Play online opens its page and marks the link', async () => {
      await L(page, 'common.navOnline').click();
      await expect(page).toHaveURL(/\/online$/);
      await expect(L(page, 'common.navOnline')).toHaveAttribute('aria-current', 'page');
    });
    await test.step('Leaderboard opens its page and marks the link', async () => {
      await L(page, 'common.navLeaderboard').click();
      await expect(page).toHaveURL(/\/leaderboard$/);
      await expect(L(page, 'guest.leaderboardPage')).toBeVisible();
      await expect(L(page, 'common.navLeaderboard')).toHaveAttribute('aria-current', 'page');
    });
    await test.step('from a game page, Games opens All games; the brand goes home', async () => {
      await audit.goto(first.path, { waitFor: '.stage-col .idle' });
      await L(page, 'common.navGames').click();
      await expect(page).toHaveURL(ALL_GAMES);
      await expect(L(page, 'guest.allGamesTiles').first()).toBeVisible();
      await audit.goto('/privacy', { waitFor: 'main article h1' });
      await L(page, 'common.navBrand').click();
      await expect(page).toHaveURL(/\/$/);
      await expect(L(page, 'guest.gameTiles').first()).toBeVisible();
    });
  } else {
    await expect(L(page, 'common.navGames')).toBeHidden();
    await expect(L(page, 'common.navMenuButton')).toBeVisible();

    await test.step('Sign up opens the login modal on its Sign up tab', async () => {
      await L(page, 'common.navSignup').click();
      await expect(modalTitle(page)).toHaveText('Sign up');
      await page.keyboard.press('Escape');
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
    });
    await test.step('the menu slides in over the header and out again, a dialog that keeps the focus', async () => {
      await audit.motion(async () => { await L(page, 'common.navMenuButton').click(); await expect(L(page, 'common.drawer')).toBeVisible(); }, { watch: ['#nav-drawer'] });
      await page.waitForTimeout(400);
      const over = await page.evaluate(() => {
        const r = document.querySelector('#nav-drawer').getBoundingClientRect();
        const burger = document.querySelector('.nav3-left > button').getBoundingClientRect();
        const top = document.elementFromPoint(burger.x + burger.width / 2, burger.y + burger.height / 2);
        return { x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, covers: !!top?.closest('#nav-drawer'), locked: getComputedStyle(document.body).overflow };
      });
      if (over.x !== 0 || over.y !== 0 || Math.abs(over.h - over.vh) > 1 || over.w >= over.vw || !over.covers) audit.violation('drawer-box', { selector: '#nav-drawer', measured: JSON.stringify(over), expected: 'from the top-left corner, full height, over the header, narrower than the screen' });
      if (over.locked !== 'hidden') audit.violation('scroll-lock', { selector: 'body', measured: `overflow ${over.locked} with the menu open`, expected: 'hidden' });
      const frames = await recordFrames(page, '#nav-drawer', async () => { await L(page, 'common.drawerClose').click(); }, { tail: 600 });
      const exit = slideLeftSummary(frames);
      if (exit.intermediate < 1 && !exit.blind) audit.violation('snap', { selector: '#nav-drawer', measured: `closed with no part-way frame among ${exit.frames} sampled`, expected: 'a slide out to the left' });
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await openDrawer(page);
      await expect(L(page, 'common.drawerClose')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(L(page, 'common.drawerBrand')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(L(page, 'common.drawerLogin')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(L(page, 'common.drawerBrand')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(L(page, 'common.navMenuButton')).toBeFocused();
      await openDrawer(page);
      await L(page, 'common.drawerBackdrop').click({ position: { x: vp.width - 40, y: 300 } });
      await expect(L(page, 'common.drawer')).toHaveCount(0);
    });
    await test.step('drawer Feedback opens the modal and closes the drawer', async () => {
      await openDrawer(page);
      await L(page, 'common.drawerFeedback').click();
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(modalTitle(page)).toHaveText('Feedback');
      await page.keyboard.press('Escape');
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
    });
    await test.step('drawer Log in / Sign up opens the login modal', async () => {
      await openDrawer(page);
      await expect(L(page, 'common.drawerProfile')).toHaveCount(0);
      await L(page, 'common.drawerLogin').click();
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(modalTitle(page)).toHaveText('Log in');
      await page.keyboard.press('Escape');
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
    });
    await test.step('drawer Leaderboard opens its page and closes the drawer', async () => {
      await openDrawer(page);
      await L(page, 'common.drawerLeaderboard').click();
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(page).toHaveURL(/\/leaderboard$/);
      await expect(L(page, 'guest.leaderboardPage')).toBeVisible();
    });
    await test.step('from a game page, drawer Games opens All games and the drawer closes', async () => {
      await audit.goto(first.path, { waitFor: '.stage-col .idle' });
      await openDrawer(page);
      await L(page, 'common.drawerGames').click();
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(page).toHaveURL(ALL_GAMES);
      await expect(L(page, 'guest.allGamesTiles').first()).toBeVisible();
    });
    await test.step('the brand in the drawer goes home and closes it', async () => {
      await audit.goto('/privacy', { waitFor: 'main article h1' });
      await openDrawer(page);
      await L(page, 'common.drawerBrand').click();
      await expect(L(page, 'common.drawer')).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-NAV-05] the hero opens every game on /all-games; the game under the hero plays; the leaderboard and log-in sit below', async ({ page, audit }) => {
  test.setTimeout(120_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  await expect(page.locator('.hero-badge')).toHaveText('FREE · NO SIGN-UP NEEDED');
  await test.step('the card of the game under the hero: its name left, See all games right, on one line', async () => {
    const title = page.locator('#quick-play .stage-title'), all = title.getByRole('link', { name: 'See all games', exact: true });
    await all.scrollIntoViewIfNeeded();
    await expect(all).toHaveAttribute('href', '/all-games');
    const [row, name, link] = await Promise.all([title, title.locator('h2'), all].map((l) => l.boundingBox()));
    expect(Math.abs(name.x - row.x), 'the name at the left edge').toBeLessThan(1.5);
    await expect(title.locator('.info-btn'), 'no info button').toHaveCount(0);
    expect(Math.abs(row.x + row.width - link.x - link.width), 'at the right edge').toBeLessThan(1.5);
    expect(name.x + name.width, 'clear of the name').toBeLessThanOrEqual(link.x);
    expect(Math.abs(name.y + name.height / 2 - link.y - link.height / 2), 'beside the name').toBeLessThan(4);
  });
  await test.step('a dealt board on Easy: it scrolls nothing, plays, closes, and offers no other game', async () => {
    await L(page, 'guest.quickPlay').scrollIntoViewIfNeeded();
    await expect(L(page, 'guest.quickPlayPicks')).toHaveCount(2, { timeout: 20_000 });
    await page.waitForTimeout(700);
    const y = await page.evaluate(() => scrollY);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY), 'the board that dealt itself scrolls nothing').toBe(y);
    await expect(page.locator('#quick-play .rail-chip, #quick-play .rail-item')).toHaveCount(0);
    await audit.layout({ scope: '#quick-play' });
    await audit.shot('quick-play');
    await L(page, 'guest.quickPlayPicks').first().click();
    const kept = () => page.evaluate(() => sessionStorage.getItem('sq:kept-round:series-winner'));
    const ids = (raw) => JSON.parse(raw).rounds.easy.data.map((s) => s.match_id);
    const before = ids(await kept());
    await audit.goto('/', { waitFor: '#games-grid .gtile' });
    await L(page, 'guest.quickPlay').scrollIntoViewIfNeeded();
    await expect(page.locator('#quick-play .gf'), 'left after one answer, it comes back at the second').toContainText('2/5', { timeout: 20_000 });
    expect(ids(await kept()), 'with the same questions').toEqual(before);
    await page.locator('#quick-play .exit-link').click();
    await expect(page.locator('#quick-play .idle')).toBeVisible();
    await expect(page.locator('#quick-play').getByText('10 points per correct answer')).toBeVisible();
    await expect(L(page, 'guest.quickPlayLink')).toHaveAttribute('href', '/all-games');
  });
  await test.step('Play 1v1 sits by the board and asks a visitor for no account', async () => {
    await expect(page.locator('#quick-play .pitch-actions button')).toHaveCount(1);
    await expect(page.locator('#quick-play .pitch-actions')).not.toContainText(/log in|sign (in|up)/i);
  });
  await test.step('below it: the top 5 of the leaderboard and the log-in card, the board first on phones', async () => {
    await page.locator('#account').scrollIntoViewIfNeeded();
    await expect(L(page, 'guest.homeSignup')).toBeVisible();
    const places = page.locator('#account [data-place]');
    await expect(places.first()).toBeVisible();
    await page.waitForTimeout(700);
    expect(await places.count(), 'the top 5 at most').toBeLessThanOrEqual(5);
    await expect(page.locator('#account .lb-more a')).toHaveAttribute('href', '/leaderboard');
    const [board, card] = await Promise.all([page.locator('#account .lb-home'), page.locator('#account .guest-panel')].map((l) => l.boundingBox()));
    expect(card.x > board.x + board.width - 1 || card.y > board.y + board.height - 1, 'the board comes first').toBe(true);
    await audit.layout({ scope: '#account' });
    await audit.shot('account');
    await L(page, 'guest.homeSignup').click();
    await expect(L(page, 'guest.modalBackdrop')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0);
  });
  await test.step('See all games opens /all-games with every game', async () => {
    await L(page, 'guest.heroBrowse').scrollIntoViewIfNeeded();
    await L(page, 'guest.heroBrowse').click();
    await expect(page).toHaveURL(/\/all-games$/);
    await expect(L(page, 'guest.allGamesTiles').first()).toBeVisible();
    const hrefs = await L(page, 'guest.allGamesTiles').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    for (const g of playableGames()) expect(hrefs, g.name).toContain(g.path);
    await page.getByRole('textbox', { name: 'Search games' }).fill('wordle');
    await expect(L(page, 'guest.allGamesTiles')).toHaveCount(1);
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-PLAY-01] @sizes the floating Play online button: in the bottom right corner of home, All games, the leaderboard and the profile, nowhere else; it makes way for a game being played and for typing, leaves the end of the page free, and opens Play online', async ({ page, audit }) => {
  test.setTimeout(180_000);
  const float = L(page, 'guest.playOnlineFloat');
  for (const [route, waitFor] of [['/', '#games-grid .gtile'], ['/all-games', '.gtile'], ['/leaderboard', '.lb-page [data-player-id]'], ['/profile', 'main']]) {
    await test.step(route, async () => {
      await audit.goto(route, { waitFor });
      await expect(float).toHaveCount(1);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await page.waitForTimeout(700);
      await expect(float).toBeVisible();
      await expect(float).toHaveText('Play online');
      const at = await float.evaluate((el) => {
        const r = el.getBoundingClientRect(), w = document.body.getBoundingClientRect().right, h = document.documentElement.clientHeight;
        const hits = (q) => q.width > 0 && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top;
        const under = [...document.querySelectorAll('a[href], button, input')].filter((c) => !c.closest('.po') && getComputedStyle(c).visibility === 'visible' && hits(c.getBoundingClientRect())).map((c) => c.innerText || c.name);
        return { right: Math.round(w - r.right), bottom: Math.round(h - r.bottom), height: Math.round(r.height), on: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.po-btn') === el, under };
      });
      expect(at, 'in its corner, on top, 44px high, over no link or button at the end of the page').toEqual({ right: 14, bottom: 14, height: 44, on: true, under: [] });
      await audit.shot(`end-${route.slice(1) || 'home'}`);
    });
  }
  await test.step('typing: gone while the search field has the focus, back after it', async () => {
    await audit.goto('/all-games', { waitFor: '.gtile' });
    const field = L(page, 'guest.gamesSearch');
    await field.focus();
    await expect(float).toBeHidden({ timeout: 3000 });
    await field.blur();
    await expect(float).toBeVisible({ timeout: 3000 });
  });
  await test.step('the game on the home page: gone while it is being played on the screen, back below it', async () => {
    await audit.goto('/', { waitFor: '#games-grid .gtile' });
    await L(page, 'guest.quickPlay').scrollIntoViewIfNeeded();
    await expect(L(page, 'guest.quickPlayPicks')).toHaveCount(2, { timeout: 20_000 });
    await L(page, 'guest.quickPlayPicks').first().click();
    await expect(float).toBeHidden({ timeout: 5000 });
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(float).toBeVisible({ timeout: 5000 });
  });
  await test.step('it opens Play online, and is not on that page, a game page or the privacy page', async () => {
    await float.click();
    await expect(page).toHaveURL(/\/online$/, { timeout: 10_000 });
    await expect(float).toHaveCount(0);
    for (const route of [playableGames()[0].path, '/privacy']) {
      await audit.goto(route, { waitFor: 'main' });
      await page.waitForTimeout(500);
      await expect(float, route).toHaveCount(0);
    }
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-LB-01] @sizes a guest\'s /leaderboard: ten players, View all and back, one row open at a time, Friends asks to log in', async ({ page, audit }) => {
  test.setTimeout(90_000);
  await audit.goto('/leaderboard', { waitFor: '.lb-page [data-player-id]' });
  const players = L(page, 'guest.leaderboardPlayers'), all = L(page, 'guest.leaderboardViewAll');
  await page.waitForTimeout(900);
  const total = await page.evaluate(async (u) => (await (await fetch(u)).json()).top_100_users.length, `${apiBase()}/get-users/?scope=global`);
  await expect(players).toHaveCount(Math.min(10, total));
  const places = await players.evaluateAll((els) => els.map((e) => +e.dataset.place).sort((a, b) => a - b));
  expect(places).toEqual(places.map((_, i) => i + 1));
  await audit.layout();
  await audit.shot('leaderboard');
  if (total > 10) {
    await all.scrollIntoViewIfNeeded();
    await all.click();
    await expect(players).toHaveCount(total);
    await page.waitForTimeout(700);
    await audit.layout();
    await all.scrollIntoViewIfNeeded();
    await all.click();
    await expect(players).toHaveCount(10);
  } else await expect(all).toHaveCount(0);
  const open = page.locator('.lb-page [aria-expanded="true"]');
  if (total > 1) {
    await players.nth(0).click();
    await expect(open).toHaveCount(1);
    await players.nth(1).click();
    await expect(open).toHaveCount(1);
  }
  await L(page, 'guest.leaderboardTabs').filter({ hasText: 'Friends' }).click();
  await expect(players).toHaveCount(0);
  await page.locator('.lb-page .lb-empty button').click();
  await expect(modalTitle(page)).toHaveText('Log in');
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-NAV-02] @live footer links (Games, Terms, Privacy, Contact) work', async ({ page, audit }) => {
  test.setTimeout(90_000);
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  const games = playableGames();

  await test.step('footer game links: one per playable game, correct hrefs', async () => {
    const links = L(page, 'guest.footerGameLinks');
    await expect(links).toHaveCount(games.length);
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    expect(hrefs).toEqual(games.map((g) => g.path));
    const opened = gameById('guess-mvps');
    const link = page.locator(`footer.site-footer nav[aria-label='Games'] a[href="${opened.path}"]`);
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${opened.path}$`));
    await expect(L(page, 'guest.gameTitle')).toHaveText(opened.heading);
  });
  await test.step('Terms', async () => {
    await audit.goto('/', { waitFor: '#games-grid .gtile' });
    const link = L(page, 'guest.footerTerms');
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(L(page, 'guest.termsH1')).toBeVisible();
  });
  await test.step('Privacy', async () => {
    await audit.goto('/', { waitFor: '#games-grid .gtile' });
    const link = L(page, 'guest.footerPrivacy');
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(L(page, 'guest.privacyH1')).toBeVisible();
  });
  await test.step('Contact is a mailto link with an address', async () => {
    const href = await L(page, 'guest.footerContact').getAttribute('href');
    expect(href).toMatch(/^mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}$/i);
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-NAV-03] game rail (desktop) or chips (mobile) switch games with the page fade; coming-soon is disabled', async ({ page, audit, vp, cap }) => {
  test.setTimeout(240_000);
  const chips = chipsMode(vp);
  const items = L(page, chips ? 'guest.railChips' : 'guest.railItems');
  const games = visibleGames();
  const playable = playableGames();
  const start = gameById('series-winner');
  await audit.goto(start.path, { waitFor: '.stage-col .idle' });

  await expect(L(page, chips ? 'guest.railStrip' : 'guest.railList')).toBeVisible();
  await expect(L(page, chips ? 'guest.railList' : 'guest.railStrip')).toBeHidden();
  await expect(items).toHaveCount(games.length + 1); // Random game first, then every game
  const names = await items.evaluateAll((els, chipMode) => els.map((e) => (chipMode ? e.textContent : e.querySelector('.rail-name').textContent).trim()), chips);
  expect(names).toEqual(['Random game', ...games.map((g) => g.name)]);
  await expect(railTarget(page, vp, games.find((g) => g.id === 'coming-soon'))).toBeDisabled();

  const fadeProblems = []; // one violation per kind at the end, not one line per game
  const others = playable.filter((g) => g.id !== start.id);
  for (const g of others) {
    await test.step(`-> ${g.id}`, async () => {
      const target = railTarget(page, vp, g);
      await expect(target).toHaveCount(1);
      if (await target.isDisabled()) {
        // Only explained disables may be skipped (Wordle after the daily play); anything else is a finding.
        await explainDisabled(audit, cap, g, chips ? 'chip' : 'rail item');
        return;
      }
      const frames = await recordFrames(page, '#root > div', async () => { await target.click(); await expect(page).toHaveURL(new RegExp(`${g.path}$`)); }, { tail: 900 });
      await expect(L(page, 'guest.gameTitle')).toHaveText(g.heading);
      const ops = frames.filter((f) => f.present).map((f) => f.o);
      if (Math.min(...ops) > 0.9) fadeProblems.push({ rule: 'no-fade', g, measured: `opacity never below ${Math.min(...ops).toFixed(2)} during the switch` });
      if (ops[ops.length - 1] < 0.99) fadeProblems.push({ rule: 'fade-stuck', g, measured: `opacity ${ops[ops.length - 1].toFixed(2)} 0.9s after the URL changed` });
      if (valleys(ops) > 1) fadeProblems.push({ rule: 'double-transition', g, measured: `${valleys(ops)} fade dips (the wrapper's opacity reverts after an animation ends)` });
      await expect(L(page, chips ? 'guest.railChipActive' : 'guest.railItemActive')).toHaveCount(1);
      await expect(target).toHaveAttribute('aria-current', 'true');
    });
  }
  await test.step('Random game opens its own page', async () => {
    await items.first().click();
    await expect(page).toHaveURL(/\/random-game$/);
    await expect(L(page, 'guest.gameTitle')).toHaveText('Random game');
    await expect(items.first()).toHaveAttribute('aria-current', 'true');
  });
  for (const rule of ['no-fade', 'fade-stuck', 'double-transition']) {
    const hits = fadeProblems.filter((p) => p.rule === rule);
    if (hits.length) {
      audit.violation(rule, { selector: '#root > div', measured: hits[0].measured, expected: rule === 'double-transition' ? '1: out once, in once (UI-14)' : rule === 'fade-stuck' ? '1' : 'the page fades out and back in', route: `/${hits[0].g.id}`, note: `${hits.length} of ${others.length} switches: ${hits.map((h) => h.g.id).join(', ')}` });
    }
  }
  await audit.shot('after-rail-switch');
  await audit.layout();
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-NAV-04] landing grid: search filters instantly, clearing restores, every card opens its game', async ({ page, audit, cap }) => {
  test.setTimeout(240_000);
  const playable = playableGames();
  // Every game, then Random game, then Coming soon.
  const games = [...playable, { id: 'random', name: 'Random game', path: '/random-game' }, ...visibleGames().filter((g) => g.id === 'coming-soon')];
  await audit.goto('/', { waitFor: '#games-grid .gtile' });
  const tiles = L(page, 'guest.gameTiles');
  const search = L(page, 'guest.gamesSearch');
  await expect(tiles).toHaveCount(games.length);

  const target = gameById('career-path');
  // Timed inside the page (no CDP round trips or polling lag): typing -> the grid shows fewer cards.
  await searchLatency(audit, 'search filters the grid', target.name.split(' ').slice(-1)[0], `n > 0 && n < ${games.length}`, 300);
  const filtered = await tiles.allInnerTexts();
  expect(filtered.some((t) => t.includes(target.name)), `"${target.name}" among the filtered cards`).toBe(true);
  await audit.shot('search-filtered');

  await search.fill('zzzzqx');
  await expect(L(page, 'guest.gameTilesEmpty')).toBeVisible();
  await expect(tiles).toHaveCount(0);
  await audit.shot('search-empty');

  // Crossing zero results swaps the empty line for the grid (a cross-fade), so this one gets 1s.
  await searchLatency(audit, 'clearing the search restores the grid', '', `n === ${games.length}`, 1000);

  for (const g of games) {
    await test.step(g.id, async () => {
      if (!(await tiles.count())) await audit.goto('/', { waitFor: '#games-grid .gtile' });
      const tile = tiles.nth(games.findIndex((x) => x.id === g.id));
      await tile.scrollIntoViewIfNeeded();
      if (g.id === 'coming-soon') { await expect(tile).toBeDisabled(); return; }
      if (await tile.evaluate((e) => e.getAttribute('aria-disabled') === 'true')) { await explainDisabled(audit, cap, g, 'landing card'); return; }
      await expect(tile).toHaveAttribute('href', g.path);
      await tile.click();
      await expect(page).toHaveURL(new RegExp(`${g.path}$`));
      await expect(L(page, 'guest.gameTitle')).toHaveText(g.heading ?? g.name);
      await page.goBack();
      await expect(tiles.first()).toBeVisible();
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-NEXT-01] Play next under every game names two other games with a reason; a link opens its game at the top', async ({ page, audit, request }) => {
  test.setTimeout(150_000);
  const games = playableGames(), rows = '.game-below .play-next li';
  await test.step('every game: two lines in the page as it is sent, each with one link to another game', async () => {
    for (const g of games) {
      const html = await (await request.get(g.path)).text();
      const lines = await page.evaluate((h) => [...new DOMParser().parseFromString(h, 'text/html').querySelectorAll('.play-next li')].map((li) => ({
        text: li.textContent.trim(), links: [...li.querySelectorAll('a')].map((a) => ({ name: a.textContent, href: a.getAttribute('href') })),
      })), html);
      expect(lines, `${g.id}: two games`).toHaveLength(2);
      for (const { text, links } of lines) {
        expect(links, `${g.id}: one link in "${text}"`).toHaveLength(1);
        const to = games.find((x) => x.path === links[0].href);
        expect(to, `${g.id}: ${links[0].href} is a game people can play`).toBeTruthy();
        expect(links[0].name, `${g.id}: the link carries the game's name`).toBe(to.name);
        expect(to.id, `${g.id}: not the game itself`).not.toBe(g.id);
        expect(text.length, `${g.id}: a reason beside the name`).toBeGreaterThan(to.name.length + 15);
      }
      expect(lines[0].links[0].href, `${g.id}: two different games`).not.toBe(lines[1].links[0].href);
    }
  });
  await test.step('pressed: both links of one game open their game, at the top of the page', async () => {
    for (const i of [0, 1]) {
      await audit.goto(gameById('series-winner').path, { waitFor: '.stage-col .idle' });
      const link = page.locator(rows).nth(i).getByRole('link');
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await link.scrollIntoViewIfNeeded();
      expect(await pageScrollTop(page), 'scrolled down before the press').toBeGreaterThan(0);
      const href = await link.getAttribute('href');
      const to = games.find((g) => g.path === href);
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${to.path}$`));
      await expect(L(page, 'guest.gameTitle')).toHaveText(to.heading);
      await expect.poll(() => pageScrollTop(page), { message: `${to.id} opens at its top` }).toBe(0);
      await expect(page.locator(rows), 'with its own two games').toHaveCount(2);
    }
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-GUIDE-01] how playing online works stands under the choices on /online, makes way for a room, and a link opens its game', async ({ page, audit, request }) => {
  test.setTimeout(120_000);
  const guide = page.locator('.on-page .on-guide');
  await test.step('in the page as it is sent: each way to play, and two games to start with', async () => {
    const html = await (await request.get('/online')).text();
    const sent = await page.evaluate((h) => {
      const g = new DOMParser().parseFromString(h, 'text/html').querySelector('.on-guide');
      return g && { ways: [...g.querySelectorAll('p > strong')].map((s) => s.textContent), links: [...g.querySelectorAll('li a')].map((a) => [a.textContent, a.getAttribute('href')]) };
    }, html);
    expect(sent?.ways).toEqual(['Against a random player.', 'A series.', 'Against a friend.', 'As a guest.']);
    const online = playableGames().filter((g) => g.online);
    expect(sent.links.length, 'games to start with').toBeGreaterThan(0);
    for (const [name, href] of sent.links) expect(online.find((g) => g.path === href)?.name, `${href} can be played online`).toBe(name);
  });
  await test.step('under the choices; gone in a room, back when the room is closed', async () => {
    await audit.goto('/online', { waitFor: '.stage-inner .on-setup' });
    await expect(guide).toBeVisible();
    const [room, text] = await Promise.all([L(page, 'multiplayer.roomCard'), guide].map((l) => l.boundingBox()));
    expect(text.y, 'below the ways to play').toBeGreaterThanOrEqual(room.y + room.height);
    await L(page, 'multiplayer.roomCreate').click();
    await expect(L(page, 'multiplayer.lobby')).toBeVisible({ timeout: 20_000 });
    await expect(guide).toHaveCount(0);
    await audit.shot('room-without-guide');
    await L(page, 'multiplayer.closeRoom').click();
    const sure = page.locator('.swal2-confirm');
    await expect(sure.or(guide).first()).toBeVisible();
    if (await sure.isVisible()) await sure.click();
    await expect(guide).toBeVisible({ timeout: 10_000 });
  });
  await test.step('a link opens its game', async () => {
    const link = guide.locator('li a').first(), href = await link.getAttribute('href');
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(L(page, 'guest.gameTitle')).toHaveText(playableGames().find((g) => g.path === href).heading);
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[G-DAILY-01] the daily games say so on their card and count down to the next puzzle while today\'s is open', async ({ page, audit }) => {
  test.setTimeout(120_000);
  const DAILY = ['wordle', 'contexto'], note = 'NBA Wordle and LeContexto have a new puzzle every day.';
  for (const route of ['/', '/all-games']) {
    await test.step(`${route}: a Daily chip on the two daily games and on no other`, async () => {
      await audit.goto(route, { waitFor: '.gtile' });
      await expect(page.getByText(note)).toBeVisible();
      const chips = page.locator('.gtile:has(.gtile-daily)');
      expect((await chips.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).sort()).toEqual(DAILY.map((id) => gameById(id).path).sort());
      for (const chip of await chips.locator('.gtile-daily').all()) {
        await chip.scrollIntoViewIfNeeded();
        await expect(chip).toBeVisible();
        await expect(chip).toHaveText('Daily');
      }
    });
  }
  const line = page.locator('.stage-col .idle .idle-countdown'), locked = L(page, 'games.idleNote');
  for (const id of DAILY) {
    const { path } = gameById(id), status = new RegExp(`/trivia/${id}/daily-status/`);
    await test.step(`${id}: played today, one line in the place of Play says when the next comes, and the other is gone`, async () => {
      await page.route(status, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), locked: true } });
      });
      await audit.goto(path, { waitFor: '.stage-col .idle' });
      await expect(locked).toContainText(/^Next .+ available in \d+[hm]/, { timeout: 10_000 });
      await expect(line).toHaveCount(0);
      await expect(L(page, 'games.playBtn'), 'no Play beside it').toHaveCount(0);
      await page.unroute(status);
    });
  }
  // The page's time can be put ahead, and what it does every minute it does every second. Nothing else: with the whole clock
  // replaced (page.clock) the app's own fades stand still from the second page on.
  await page.addInitScript(() => {
    const now = Date.now.bind(Date), every = window.setInterval.bind(window);
    window.__ahead = 0;
    Date.now = () => now() + window.__ahead;
    window.setInterval = (fn, ms, ...rest) => every(fn, ms === 60_000 ? 1000 : ms, ...rest);
  });
  /** What the line must read for a reset `at`, by the page's own clock: whole minutes, rounded up. */
  const reads = (at) => page.evaluate((t) => { const m = Math.ceil((new Date(t) - Date.now()) / 60000), h = Math.floor(m / 60); return `Next puzzle in ${h ? `${h}h` : ''}${h && m % 60 ? ' ' : ''}${m % 60 || !h ? `${m % 60}m` : ''}`; }, at);
  for (const id of DAILY) {
    const { path } = gameById(id), status = new RegExp(`/trivia/${id}/daily-status/`);
    await test.step(`${id}: the time left until the reset the server names, and it goes down by itself`, async () => {
      const answer = page.waitForResponse((r) => status.test(r.url()) && r.request().method() === 'GET');
      await audit.goto(path, { waitFor: '.stage-col .idle' });
      const { next_reset_at: at, locked: played } = await (await answer).json();
      expect(played, 'not played yet by this new visitor').toBe(false);
      const first = await reads(at);
      await expect.poll(async () => (await line.innerText()).trim() === await reads(at), { message: `the line reads "${first}"`, timeout: 10_000 }).toBe(true);
      // Five minutes on; in the last minutes before the reset the page is put back instead, never past it.
      await page.evaluate((t) => { window.__ahead = (new Date(t) - Date.now() > 7 * 60_000 ? 5 : -5) * 60_000; }, at);
      await expect.poll(async () => (await line.innerText()).trim() === await reads(at), { message: 'five minutes on, the line has moved along', timeout: 10_000 }).toBe(true);
      expect(await reads(at)).not.toBe(first);
      await audit.shot(`${id}-open`);
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
