// Account suite: what a signed-in player sees on the landing page and a game page — profile card,
// friends panel, leaderboard scope tabs, points, the friend-request round trip and the Play Online entry.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { mintTokens } from '../../lib/accounts.mjs';
import { VIEWPORTS } from '../../lib/viewports.mjs';
import { LOCAL_LOAD, playableGames, recordFrames, fadeSummary } from '../../lib/guest.mjs';
import { motionStep, tabSlide, apiCall, clearFriendship, clearFriendshipChecked, isFriend, expectSignedIn } from '../../lib/account.mjs';
import { noticeMovesNothing } from '../../lib/mp.mjs';

const LANDING = '#account .profile-card';

test('[AC-SURF-01] @perf signed-in landing: profile card, Profile and Friends tabs glide, friends sub-tabs, leaderboard Global and Friends, points', async ({ page, audit, vp, session }) => {
  test.setTimeout(240_000);
  await audit.goto('/', { waitFor: LANDING });
  await expectSignedIn(page, session.username);
  const card = L(page, 'account.profileCard');
  await card.scrollIntoViewIfNeeded();

  await test.step('profile card', async () => {
    await expect(L(page, 'account.pcName')).toHaveText(session.username);
    await expect(L(page, 'account.pcStats')).toContainText(/Points/);
    await expect(L(page, 'account.pcStats')).toContainText(/Rank/);
    await expect(L(page, 'account.pcSettings')).toBeVisible();
    await expect(L(page, 'account.viewTabProfile')).toHaveAttribute('aria-selected', 'true');
    // Copy the player ID: the icon swaps to the "copied" state and back.
    const copy = L(page, 'account.pcCopy');
    await expect(copy).toHaveAttribute('aria-label', 'Copy player ID');
    await motionStep(audit, 'copy player ID (card)', async () => {
      await copy.click();
      await expect(copy).toHaveAttribute('aria-label', 'Player ID copied', { timeout: 2000 });
    }, { watch: ['.profile-card', '.pc-meta'], settleMs: 300 });
    await expect(copy).toHaveAttribute('aria-label', 'Copy player ID', { timeout: 5000 });
    await audit.layout({ scope: '#account' });
    await audit.shot('profile-card');
  });

  await test.step('points panel', async () => {
    const hero = L(page, 'account.heroPoints');
    await hero.scrollIntoViewIfNeeded();
    await expect(hero).toBeVisible();
    await expect(hero).toContainText(session.user.points.toLocaleString('en-US')); // 1,780 as on the profile card
    await audit.layout({ scope: '#play' });
    await audit.shot('hero-points');
    await card.scrollIntoViewIfNeeded();
  });

  const watchCard = ['.profile-wrap', '.profile-card', '.profile-view-body'];
  await test.step('Profile -> Friends', async () => {
    await tabSlide(audit, 'Profile -> Friends', '.profile-view-toggle .seg-thumb', () => L(page, 'account.viewTabFriends').click(), { watch: watchCard, settleMs: 800 });
    await expect(L(page, 'account.viewTabFriends')).toHaveAttribute('aria-selected', 'true');
    await expect(L(page, 'account.frTabs')).toBeVisible();
    await expect(L(page, 'account.frThumb')).toHaveCount(1);
    await audit.layout({ scope: '#account' });
    await audit.shot('friends-panel');
  });

  await test.step('friends sub-tabs', async () => {
    for (const [name, tab, ready] of [
      ['Requests', 'account.frTabRequests', () => expect(page.locator('.fr-group-label', { hasText: 'Incoming' })).toBeVisible()],
      ['Find', 'account.frTabFind', () => expect(L(page, 'account.frSearch')).toBeVisible()],
      ['Blocked', 'account.frTabBlocked', () => expect(L(page, 'account.frEmpty').or(L(page, 'account.frRows')).first()).toBeVisible()],
      ['Friends', 'account.frTabFriends', () => expect(L(page, 'account.frEmpty').or(L(page, 'account.frRows')).first()).toBeVisible()],
    ]) {
      await tabSlide(audit, `friends sub-tab ${name}`, '.fr-tabs .seg-thumb', () => L(page, tab).click(), { watch: [...watchCard, '.fr-stack'], settleMs: 800 });
      await expect(L(page, tab)).toHaveAttribute('aria-selected', 'true');
      await ready();
      await page.waitForTimeout(500);
      await audit.layout({ scope: '#account' });
      await audit.shot(`friends-${name.toLowerCase()}`);
    }
  });

  await test.step('Friends -> Profile', async () => {
    await tabSlide(audit, 'Friends -> Profile', '.profile-view-toggle .seg-thumb', () => L(page, 'account.viewTabProfile').click(), { watch: watchCard, settleMs: 800 });
    await expect(L(page, 'account.pcName')).toBeVisible();
  });

  await test.step('leaderboard Global <-> Friends', async () => {
    await audit.goto('/leaderboard', { waitFor: '.lb-page [data-player-id]' });
    await expect(L(page, 'account.lbScope')).toBeVisible();
    await expect(L(page, 'account.lbRows').first()).toBeVisible({ timeout: 15_000 });
    const watchLb = ['.lb-page .lb-podium', '.lb-page .lb-list'];
    await tabSlide(audit, 'leaderboard Global -> Friends', '.lb-page .lb-scope .seg-thumb', () => L(page, 'account.lbScopeFriends').click(), { watch: watchLb, settleMs: 900 });
    await expect(L(page, 'account.lbHeading')).toHaveText('Leaderboard');
    await expect(page.locator('.lb-page .lb-loading')).toHaveCount(0, { timeout: 15_000 });
    await page.waitForTimeout(600);
    await audit.layout({ scope: '.lb-page' });
    await audit.shot('leaderboard-friends');
    await tabSlide(audit, 'leaderboard Friends -> Global', '.lb-page .lb-scope .seg-thumb', () => L(page, 'account.lbScopeGlobal').click(), { watch: watchLb, settleMs: 900 });
    await expect(L(page, 'account.lbHeading')).toHaveText('Leaderboard');
    await expect(page.locator('.lb-page .lb-loading')).toHaveCount(0, { timeout: 15_000 });
    await page.waitForTimeout(600);
    await audit.layout({ scope: '.lb-page' });
    await audit.shot('leaderboard-global');
  });
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});

test('[AC-SURF-02] friend request round trip: a request from testuser2, then the friendship, both seeded through the API, render in the friends panel (Requests count and row, Find status, Friends row)', async ({ page, audit, vp, request, session }) => {
  // Rendering only (spec §5 no-overlap matrix): every friend action is an API call with minted tokens; that requests
  // arrive and lists are symmetric is Logic Check's LC-FRIENDS-*. The panel is mounted by switching Profile -> Friends
  // (useFriends fetches on mount), so each seeded state comes in through the card's height glide and the tab label swap.
  test.skip(!vp.core, 'shared testuser2 and friend-request throttles — core viewports only');
  test.setTimeout(240_000);
  const other = (await mintTokens(['testuser2'])).testuser2;
  const otherId = other.user.id;
  const myId = session.user.id;
  const wasFriend = await isFriend(request, session.access, otherId);
  audit.metrics.push({ kind: 'note', label: 'friendship before (cleared first)', value: String(wasFriend), unit: '', route: '/' });
  await clearFriendship(request, session.access, otherId);
  const watchCard = ['.profile-wrap', '.profile-card', '.profile-view-body'];
  const row = () => page.locator('.fr-row', { hasText: `#${otherId}` });
  const findStatus = async (label, shot) => {
    await tabSlide(audit, `friends sub-tab Find (${label})`, '.fr-tabs .seg-thumb', () => L(page, 'account.frTabFind').click(), { watch: [...watchCard, '.fr-stack'], settleMs: 800 });
    await L(page, 'account.frSearch').fill(otherId);
    await expect(row()).toBeVisible({ timeout: 15_000 });
    await expect(row()).toContainText('testuser2');
    await expect(row().locator('.fr-status')).toHaveText(label, { timeout: 15_000 });
    await audit.layout({ scope: '.profile-card' });
    await audit.shot(shot);
  };
  try {
    await page.addInitScript(() => { try { localStorage.setItem('sq:profile-view', 'profile'); } catch { /* storage blocked */ } });
    await audit.goto('/', { waitFor: LANDING });
    await expectSignedIn(page, session.username);
    await L(page, 'account.profileCard').scrollIntoViewIfNeeded();
    await expect(L(page, 'account.viewTabProfile')).toHaveAttribute('aria-selected', 'true');
    // Warm-up, not measured: the page's first interaction carries one-off costs (a dev server's first-use work) that
    // would land on the first measured switch; AC-SURF-01 owns the tabs' motion on an empty panel.
    await L(page, 'account.viewTabFriends').click();
    await expect(L(page, 'account.frTabs')).toBeVisible();
    await page.waitForTimeout(800);
    await L(page, 'account.viewTabProfile').click();
    await expect(L(page, 'account.pcName')).toBeVisible();
    await page.waitForTimeout(800);

    await test.step('seed: testuser2 sends the solo account a request (API)', async () => {
      const sent = await apiCall(request, other.access, 'POST', 'send-friend-request/', { public_id: myId });
      expect(sent.status, `testuser2 -> ${session.username} send-friend-request`).toBe(201);
    });

    await test.step('pending: Profile -> Friends, the Requests tab label swaps to "Requests (1)"', async () => {
      await tabSlide(audit, 'Profile -> Friends (pending request)', '.profile-view-toggle .seg-thumb', async () => {
        await L(page, 'account.viewTabFriends').click();
        await expect(L(page, 'account.frTabRequests')).toHaveText('Requests (1)', { timeout: 15_000 });
      }, { watch: [...watchCard, '.fr-tabs'], settleMs: 800 });
      await expect(L(page, 'account.frTabFriends')).toHaveAttribute('aria-selected', 'true');
    });

    await test.step('pending: Requests shows the incoming row with Accept and Decline, Sent is empty', async () => {
      await tabSlide(audit, 'friends sub-tab Requests (pending)', '.fr-tabs .seg-thumb', () => L(page, 'account.frTabRequests').click(), { watch: [...watchCard, '.fr-stack'], settleMs: 800 });
      await expect(row()).toBeVisible({ timeout: 15_000 });
      await expect(row()).toContainText('testuser2');
      await expect(row().getByRole('button', { name: 'Accept' })).toBeVisible();
      await expect(row().getByRole('button', { name: 'Decline' })).toBeVisible();
      await expect(L(page, 'account.frEmpty')).toHaveText('No sent requests.');
      await audit.layout({ scope: '.profile-card' });
      await audit.shot('request-incoming');
    });

    await test.step('pending: a Decline that fails is told at the top of the screen, moves nothing, and stays until it is closed', async () => {
      const refused = '**/api/decline-friend-request/';
      await page.route(refused, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something went wrong."}' }));
      const said = await noticeMovesNothing({ page, audit }, ['.fr-tabs', '.fr-row', '.profile-card'], async () => {
        await row().getByRole('button', { name: 'Decline' }).click();
        await expect(L(page, 'multiplayer.notice')).toHaveCount(1, { timeout: 8000 });
      }, { tail: 5000 });
      expect(said.role, 'read out at once').toBe('alert');
      await expect(L(page, 'multiplayer.notice'), 'still there after five seconds').toHaveCount(1);
      await expect(row(), 'the request is still there').toBeVisible();
      await audit.layout({ scope: '.nt' });
      await audit.shot('action-failed');
      await L(page, 'multiplayer.noticeClose').click();
      await expect(L(page, 'multiplayer.notice')).toHaveCount(0, { timeout: 3000 });
      await page.unroute(refused);
    });

    await test.step('pending: Find shows "Sent you a request"', () => findStatus('Sent you a request', 'find-pending'));

    await test.step('seed: the solo account accepts (API)', async () => {
      const overview = await apiCall(request, session.access, 'GET', 'friends-overview/');
      const theirs = (overview.body.incoming_requests || []).find((r) => r.id === otherId);
      expect(theirs, `${session.username} has a request from testuser2 (${otherId})`).toBeTruthy();
      const accepted = await apiCall(request, session.access, 'POST', 'accept-friend-request/', { request_id: theirs.request_id });
      expect(accepted.status).toBe(200);
    });

    await test.step('friends: Friends -> Profile -> Friends remounts the panel; Friends lists testuser2, the count is gone', async () => {
      await tabSlide(audit, 'Friends -> Profile', '.profile-view-toggle .seg-thumb', () => L(page, 'account.viewTabProfile').click(), { watch: watchCard, settleMs: 800 });
      await tabSlide(audit, 'Profile -> Friends (friend)', '.profile-view-toggle .seg-thumb', async () => {
        await L(page, 'account.viewTabFriends').click();
        await expect(row()).toBeVisible({ timeout: 15_000 });
      }, { watch: [...watchCard, '.fr-stack'], settleMs: 800 });
      await expect(L(page, 'account.frTabFriends')).toHaveAttribute('aria-selected', 'true');
      await expect(row()).toContainText('testuser2');
      await expect(L(page, 'account.frTabRequests')).toHaveText('Requests');
      await audit.layout({ scope: '.profile-card' });
      await audit.shot('friend-listed');
    });

    await test.step('friends: Find shows "Friends"', () => findStatus('Friends', 'find-friend'));
    await audit.console({ allow: [...LOCAL_LOAD, /decline-friend-request/, /status of 500/] });
  } finally {
    await clearFriendshipChecked(audit, request, session.username, otherId);
  }
  await audit.done();
});

test('[AC-ONLINE-01] @perf Play online on a game\'s page opens Play online with that game; Play 1v1 shows the searching screen with Cancel; Cancel returns to the choices with animation, twice', async ({ page, audit, vp }) => {
  test.setTimeout(180_000);
  // Each viewport searches in a different game, so parallel workers never match each other.
  const games = playableGames().filter((g) => g.online);
  const game = games[Object.keys(VIEWPORTS).indexOf(vp.id) % games.length];
  await audit.goto(game.path, { waitFor: '.stage-col .idle' });
  await expectSignedIn(page);
  await expect(L(page, 'account.mpPlayOnline')).toBeVisible();
  await expect(L(page, 'account.mpFriendButton')).toBeVisible();
  await audit.layout({ scope: 'aside.game-aside' });
  await audit.shot('idle');
  await L(page, 'account.mpPlayOnline').click();
  await expect(page).toHaveURL(new RegExp(`/online\\?game=${game.id}`), { timeout: 10_000 });
  await expect(L(page, 'multiplayer.onlineGameName')).toHaveText(game.name);
  await expect(L(page, 'guest.mpLoginBtn'), 'signed in: no log-in link').toHaveCount(0);
  const play = L(page, 'multiplayer.onlinePlay');
  await expect(play).toBeVisible();
  await page.waitForTimeout(600);
  await audit.layout({ scope: '.stage-col' });
  await audit.shot('picked');

  for (const via of ['Cancel', 'Cancel again']) {
    await test.step(via, async () => {
      await play.click();
      await expect(L(page, 'account.mpSearchingStage')).toBeVisible({ timeout: 15_000 });
      await expect(L(page, 'account.mpSearchingStage')).toContainText('Finding an opponent');
      await expect(L(page, 'account.mpSearchingStage').locator('.sb-next-name')).toHaveText(game.name);
      await expect(L(page, 'account.mpSearchingCancel')).toHaveText('Cancel');
      await page.waitForTimeout(500);
      if (via === 'Cancel') { await audit.layout({ scope: '.stage-col' }); await audit.shot('searching'); }

      const frames = await recordFrames(page, '.om-stage--compact', async () => {
        await motionStep(audit, `${via} -> idle`, async () => {
          await L(page, 'account.mpSearchingCancel').click();
          await expect(play).toBeVisible({ timeout: 10_000 });
        }, { watch: ['.stage-col', '.stage-shell'], settleMs: 700 });
      }, { tail: 400 });
      const fade = fadeSummary(frames);
      if (fade.intermediate < 1 && !fade.blind) audit.violation('snap', { selector: '.om-stage--compact', measured: `${via}: no part-way frame among ${fade.frames} sampled while the searching screen left`, expected: 'an animated exit' });
      await expect(L(page, 'account.mpSearchingStage')).toHaveCount(0);
      await expect(play).toBeVisible();
      await expect(play).toBeEnabled();
      if (via === 'Cancel') await audit.shot('after-cancel');
    });
  }
  await audit.console({ allow: LOCAL_LOAD });
  await audit.done();
});
