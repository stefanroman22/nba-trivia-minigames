// Account suite: what the screen says is what the backend has. The numbers are read twice, each on its own way: from the
// API as the same player, and as text from the page. Whether the backend counts right is Logic Check's (LC-GAMEDATA-02).
import { test, expect, L } from '../../lib/fixtures.mjs';
import { credentials, soloUsername } from '../../lib/accounts.mjs';
import { LOCAL_LOAD, openLogin } from '../../lib/guest.mjs';
import { HASHING, apiCall, clearFriendship, clearFriendshipChecked, expectSignedIn, tokenFor } from '../../lib/account.mjs';

const n = (x) => Number(x).toLocaleString('en-US');
const ROMAN = ['', ' I', ' II', ' III'];
const rankText = (rank, division) => `${rank}${ROMAN[division || 0]}`;
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Credits a game to the player, as the game page does when a game ends: the totals are never the zeros of a new account. */
async function playOne(request, access, score) {
  const r = await apiCall(request, access, 'POST', '../trivia/log-session/', { game: 'name-logo', score });
  expect(r.status, 'a played game is logged').toBe(200);
}
/** The player as the backend knows it now. */
const me = async (request, access) => (await apiCall(request, access, 'GET', 'me/')).body.user;

/** One line per difference: `where` on the page, what it says, what the backend has. */
const same = (audit, where, shown, wanted) => { if (flat(shown) !== flat(wanted)) audit.violation('screen-data', { selector: where, measured: `"${flat(shown)}"`, expected: `"${flat(wanted)}" (the backend's)` }); };

/** Home page and account menu against `user` (/me/). */
async function homeShows(page, audit, user) {
  const card = L(page, 'account.profileCard');
  await card.scrollIntoViewIfNeeded();
  await expect(L(page, 'account.pcName')).toBeVisible();
  await page.waitForTimeout(1200); // numbers that count up
  same(audit, 'profile card: name', await L(page, 'account.pcName').innerText(), user.username);
  same(audit, 'profile card: player ID', await card.locator('.pc-id').innerText(), `#${user.id}`);
  same(audit, 'profile card: points', await card.locator('.pc-stat-num.is-brand').innerText(), n(user.points));
  same(audit, 'profile card: rank', await card.locator('.pc-stat-btn').innerText(), rankText(user.rank, user.rank_progress.division));
  const next = user.rank_progress;
  same(audit, 'profile card: next rank', await card.locator('.pc-progress-note').innerText(), next.next_rank ? `${n(next.points_to_next)} pts to ${next.next_rank}` : 'Top of the ladder');
  const streak = user.streak_days ? `🔥 ${user.streak_days}-day streak` : '🔥 Start your streak';
  same(audit, 'profile card: streak', await card.locator('.pc-badges > *').first().innerText(), `${streak}${user.streak_freezes ? ` · ${user.streak_freezes} freeze` : ''}`);
  same(audit, 'home page: your points', await L(page, 'account.heroPoints').locator('.hero-stat-num').innerText(), n(user.points));
}

test.describe('logged out', () => {
  test.use({ persona: 'guest' });
  test.skip(({ vpId }) => !['phone-390', 'desktop-1366'].includes(vpId), 'one phone and one computer size');

  test('[AC-DATA-01] after logging in, and after one more game, home page, profile page and rank ladder show what the backend has', async ({ page, audit, vp, request }, testInfo) => {
    test.setTimeout(150_000);
    const who = credentials(soloUsername(testInfo.parallelIndex));
    const { access } = await tokenFor(who.username);
    await playOne(request, access, 37);
    let user = await me(request, access);
    expect(user.points, 'the account has points to show').toBeGreaterThan(0);

    await test.step('log in through the form', async () => {
      await audit.goto('/', { waitFor: '#games-grid .gtile' });
      await openLogin(page, vp);
      await L(page, 'account.loginId').fill(who.username);
      await L(page, 'account.password').fill(who.password);
      await L(page, 'account.submit').click();
      await expect(L(page, 'guest.modalBackdrop')).toHaveCount(0, { timeout: 15_000 });
      await expectSignedIn(page, who.username);
      await homeShows(page, audit, user); // straight after the login answer, without a reload
      await audit.shot('home-after-login');
    });

    await test.step('one more game: the new total everywhere', async () => {
      const before = user.points;
      await playOne(request, access, 23);
      user = await me(request, access);
      expect(user.points).toBeGreaterThan(before);
      await audit.goto('/', { waitFor: '#account .profile-card' });
      await expectSignedIn(page, who.username);
      await homeShows(page, audit, user);
      if (vp.width >= 1024) {
        await L(page, 'common.navUserChip').click();
        same(audit, 'account menu: points', await page.locator('.nav3-menu-pts').innerText(), `${n(user.points)} pts`);
        await page.keyboard.press('Escape');
      }
    });

    await test.step('rank ladder', async () => {
      await page.locator('.profile-card .pc-stat-btn').click();
      await expect(page.locator('.ld .ld-headline')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(800);
      const { you, total_players: total } = (await apiCall(request, access, 'GET', 'ranks/ladder/')).body;
      same(audit, 'ladder: rank', await page.locator('.ld .ld-headline').innerText(), rankText(you.rank, you.division));
      const place = /^#([\d,]+) of ([\d,]+) players?\b/.exec(flat(await page.locator('.ld .ld-sub').innerText()));
      same(audit, 'ladder: place', place?.[0], `#${n(you.position)} of ${n(total)} ${total === 1 ? 'player' : 'players'}`);
      same(audit, 'ladder: next rank', await page.locator('.ld .ld-next').innerText(), you.next_rank ? `${n(you.points_to_next)} pts to ${you.next_rank}` : 'Top of the ladder');
      await audit.shot('ladder');
    });

    await test.step('profile page', async () => {
      await audit.goto('/profile', { waitFor: 'section.ps-hero' });
      const hero = L(page, 'account.psHero');
      await expect(hero.locator('.ps-stat-num.is-brand')).toBeVisible();
      await page.waitForTimeout(800);
      same(audit, 'profile page: name', await L(page, 'account.psTitle').innerText(), user.username);
      same(audit, 'profile page: player ID', await hero.locator('.ps-muted').innerText(), `#${user.id}`);
      same(audit, 'profile page: points', await hero.locator('.ps-stat-num.is-brand').innerText(), n(user.points));
      same(audit, 'profile page: rank', await hero.locator('.ps-stat-num:not(.is-brand)').innerText(), rankText(user.rank, user.rank_progress.division));
      await audit.shot('profile');
    });
    await audit.console({ allow: [...LOCAL_LOAD, ...HASHING] });
    await audit.done();
  });
});

test.describe('signed in', () => {
  test.skip(({ vpId }) => !['phone-390', 'desktop-1366'].includes(vpId), 'one phone and one computer size');

  test('[AC-DATA-02] leaderboards (all time, this week, friends) and the friends list show the names, places and points of the backend', async ({ page, audit, request, session, cap }) => {
    test.setTimeout(150_000);
    const other = await tokenFor('testuser2');
    await playOne(request, session.access, 41);
    await clearFriendship(request, session.access, other.user.id);
    try {
      await apiCall(request, other.access, 'POST', 'send-friend-request/', { public_id: session.user.id });
      const asked = (await apiCall(request, session.access, 'GET', 'friends-overview/')).body.incoming_requests.find((r) => r.id === other.user.id);
      expect((await apiCall(request, session.access, 'POST', 'accept-friend-request/', { request_id: asked?.request_id })).status, 'testuser2 is a friend').toBe(200);
      const user = await me(request, session.access);

      await page.addInitScript(() => { try { localStorage.setItem('sq:profile-view', 'profile'); } catch { /* storage blocked */ } });
      await audit.goto('/leaderboard', { waitFor: '.lb-page [data-player-id]' });
      await expectSignedIn(page, session.username);
      const tab = (name) => page.locator(".lb-page .lb-scope button[role='tab']", { hasText: name });
      for (const [name, scope, answer] of [['Global', 'global', /\/get-users\/(\?scope=global)?$/], ['week', 'weekly', /\/get-users\/\?scope=weekly/], ['Friends', 'friends', /\/get-users\/\?scope=friends/]]) {
        await test.step(`leaderboard: ${scope}`, async () => {
          await tab(name).click();
          await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
          await expect(L(page, 'account.lbRows').first()).toBeVisible({ timeout: 15_000 });
          await expect(page.locator('.lb-page .lb-loading')).toHaveCount(0, { timeout: 15_000 });
          await page.waitForTimeout(900);
          // The answer this page got: other players' points move while the checks run, so a second question can differ.
          const board = await cap.json(answer);
          expect(board?.top_100_users?.length, `the backend sent a ${scope} board`).toBeGreaterThan(0);
          // Podium and rows, in the order of their places; the podium leaves the ID out.
          const rows = await L(page, 'account.lbRows').evaluateAll((els) => els.map((el) => { const txt = (c) => el.querySelector(c)?.textContent.trim() ?? ''; return { pod: el.classList.contains('lb-pod'), id: el.dataset.playerId, place: +el.dataset.place, name: txt('.lb-name'), sub: txt('.lb-sub'), points: txt('.lb-pts') }; }).sort((a, b) => a.place - b.place));
          const want = board.top_100_users.slice(0, 10);
          same(audit, `${scope}: number of rows`, rows.length, want.length);
          want.forEach((u, i) => {
            const r = rows[i], you = u.id === user.id ? 'You · ' : '';
            same(audit, `${scope}: row ${i + 1}`, r && `${r.place} ${r.id} ${r.name} ${r.sub} ${r.points}`, `${i + 1} ${u.id} ${u.username} ${r?.pod ? (you ? 'You' : u.rank) : you + [`#${u.id}`, u.rank].filter(Boolean).join(' · ')} ${n(u.points)}`);
          });
          for (let i = 1; i < want.length; i++) if (want[i].points > want[i - 1].points) audit.violation('screen-data', { selector: `${scope}: order`, measured: `row ${i + 1} has more points than row ${i}`, expected: 'most points first' });
          // Not among the rows: the player's own bar under the list.
          const listed = want.some((u) => u.id === user.id), bar = page.locator('.lb-page .lb-self');
          await expect(bar, `${scope}: own bar`).toHaveCount(listed ? 0 : 1);
          if (!listed) {
            const nums = [await bar.locator('.lb-place').innerText(), await bar.locator('.lb-pts').innerText()];
            same(audit, `${scope}: own place`, nums[0], n(board.user_rank));
            same(audit, `${scope}: own points`, nums[1], n(scope === 'weekly' ? board.user_points : user.points));
          }
          if (scope === 'friends') for (const u of [user, other.user]) expect(want.map((w) => w.id), `${u.username} is on the friends board`).toContain(u.id);
          await audit.shot(`leaderboard-${scope}`);
        });
      }

      await test.step('friends list', async () => {
        await audit.goto('/', { waitFor: '#account .profile-card' });
        await L(page, 'account.profileCard').scrollIntoViewIfNeeded();
        await L(page, 'account.viewTabFriends').click();
        const row = L(page, 'account.frRows').filter({ hasText: `#${other.user.id}` });
        await expect(row).toBeVisible({ timeout: 15_000 });
        const friend = (await apiCall(request, session.access, 'GET', 'search-friends/?q=&limit=100&offset=0')).body.results.find((f) => f.id === other.user.id);
        same(audit, 'friends list: name', await row.locator('.fr-name').innerText(), friend.username);
        same(audit, 'friends list: rank', await row.locator('.fr-sub').innerText(), `#${friend.id} · ${friend.rank}`);
        same(audit, 'friends list: points', await row.locator('.fr-pts').innerText(), n(friend.points));
        await audit.shot('friends-list');
      });
    } finally {
      await clearFriendshipChecked(audit, request, session.username, other.user.id);
    }
    await audit.console({ allow: LOCAL_LOAD });
    await audit.done();
  });
});
