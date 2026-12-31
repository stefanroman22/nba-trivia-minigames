// Online play as a person sees it, on every pair and on the look pairs (E: 320 px phone + phone sideways, F: the two
// tablets): after each change of state, what the player needs next is on the screen, and each screen is laid out well.
import { test, expect, L } from '../../lib/fixtures.mjs';
import { nextNeeds, realUserAgent, scanLongest } from '../../lib/game-driver.mjs';
import { gameById } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { both, checkResults, createRoom, finishBoth, joinRoom, layoutBoth, openPair, planGame, releasePair, reviewRoundTrip, shotBoth, waitState } from '../../lib/mp.mjs';
import { onlineNeeds, playBoth } from '../../lib/mp-play.mjs';

test.use({ userAgent: realUserAgent });
test.afterEach(async () => { await releasePair(); });

const CARD = '.stage-inner .on-lobby ';

/** The longest user names the sign-up form accepts (20 letters), on both players of a screen for a moment. The zero-width
 *  spaces stand where PlayerName puts its <wbr>: the scan writes one text node. */
const longNames = (selector) => ['Basketball_\u200BFanatic20', 'Triple\u200BDouble\u200BMachine1'].map((text, nth) => ({ selector, text, nth }));
const LONG = { seats: longNames(`${CARD}.fp-seat-name`), cards: longNames('.stage-inner .om-pc-name') };

const long = async (p, names, scope) => { if (!(await scanLongest(p.audit, names, scope))) p.audit.violation('not-measured', { selector: names[0].selector, measured: 'not both names there', expected: 'the screen is also scanned with the longest names' }); };

test('[MP-LOOK-01] friend room from code to results: what each player needs next is on the screen, every screen laid out well', async ({ mp }) => {
  test.setTimeout(300_000);
  const g = gameById('name-logo'), adapter = adapterFor(g.id);
  const pair = await openPair(mp, '/online');
  const { host, joiner } = pair;

  const code = await createRoom(host);
  await host.page.waitForTimeout(900); // the stage's height glide
  await host.audit.inView('after Create room', [
    { selector: `${CARD}.on-go > button.btn-primary`, what: 'Send link' },
    { selector: `${CARD}.on-code-copy`, what: 'the room code' },
    { selector: `${CARD}.on-foot button.btn-ghost`, what: 'Close room' },
  ]);
  await joinRoom(joiner, code);
  await expect(L(host.page, 'multiplayer.seats')).toHaveCount(2);
  await joiner.page.waitForTimeout(900);
  await joiner.audit.inView('after joining the room', [{ selector: `${CARD}.fp-seats`, what: 'the list of players' }]);
  await planGame(pair, g);
  await host.page.waitForTimeout(600);
  await host.audit.inView('with a friend in the room', [{ selector: `${CARD}.on-plan`, what: 'the game that is planned' }, { selector: `${CARD}.on-go > button.btn-primary`, what: 'Start' }]);
  await layoutBoth(pair);
  await both(pair, (p) => p.audit.scrollCover());
  await shotBoth(pair, 'lobby');
  await both(pair, (p) => long(p, LONG.seats, '.stage-inner'));

  await L(host.page, 'multiplayer.roomStart').click();
  pair.type = 'friend';
  // "Match found" stays for a few seconds: scan it with long names once its cards are in, on both at once.
  await Promise.all([host, joiner].map(async (p) => {
    await waitState(p, 'intro');
    await p.page.waitForTimeout(500);
    await long(p, LONG.cards, '.stage-inner');
  }));
  await both(pair, async (p) => {
    await waitState(p, 'playing', 30_000);
    await expect(L(p.page, 'multiplayer.gameRoot')).toBeVisible({ timeout: 30_000 });
    await p.page.waitForTimeout(900);
    await p.audit.inView('when the match starts', onlineNeeds(nextNeeds(adapter)));
    await p.audit.shot('match-start');
  });
  const { h, j } = await playBoth(pair, adapter, { host: 'perfect', joiner: 'wrong' });
  await both(pair, async (p) => {
    await L(p.page, 'multiplayer.headline').waitFor({ timeout: 30_000 });
    await p.page.waitForTimeout(400);
    await p.audit.layout({ scope: '.stage-inner' });
    // The host decides what comes next; the joiner is told that they wait for it.
    const next = p === pair.host ? { selector: '.om-stage--results .om-result-actions button', what: 'Play again' } : { selector: '.om-stage--results .om-prompt-text', what: 'who decides what comes next' };
    await p.page.locator(next.selector).first().waitFor({ timeout: 5000 }).catch(() => {}); // the buttons fade in after the headline
    await p.page.waitForTimeout(300);
    await p.audit.inView('when the results open', [{ selector: '.om-stage--results .om-headline', what: 'the result' }, next]);
    await p.audit.shot('results-open');
  });
  await checkResults(pair, { host: { outcome: 'win', score: h.expected }, joiner: { outcome: 'loss', score: j.expected } });
  await layoutBoth(pair);
  await shotBoth(pair, 'results');
  await both(pair, (p) => long(p, LONG.cards, '.stage-inner'));
  await reviewRoundTrip(host, h.expected);
  await finishBoth(pair);
});
