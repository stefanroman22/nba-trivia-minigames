// Games suite: every visible game × every scenario of its adapter (games/<id>.mjs), played by lib/game-driver.mjs.
// All scenarios on the core viewports. Every other size, the look sizes included, plays `[GM-<id>-look]` once: a miss and
// a right answer, the end, Play again (so each state is measured at each size), without the log-session assertion (the
// score-submit throttle is 60/h per account). A scenario the adapter cannot drive is
// a skipped test with the adapter's reason (coverage gap); a visible game without an adapter is one skipped
// `[GM-<id>-adapter]` test. Skips are declared at describe level, so a skipped test opens no browser context.
import { test } from '../../lib/fixtures.mjs';
import { CORE } from '../../lib/viewports.mjs';
import { playableGames } from '../../lib/guest.mjs';
import { adapterFor } from '../../games/index.mjs';
import { GAMES_LOCAL_LOAD, SCENARIOS, realUserAgent, runScenario } from '../../lib/game-driver.mjs';

test.use({ userAgent: realUserAgent });

const WHAT = {
  perfect: 'every answer right',
  wrong: 'every answer wrong (or out of lives)',
  partial: 'finish with lives to spare (a mix of right and wrong)',
  timeout: 'the clock runs out',
  giveup: 'give up',
  'daily-lock': 'the daily lock after a finished play',
};

for (const g of playableGames()) {
  const adapter = adapterFor(g.id);
  if (!adapter) {
    test.describe(() => {
      test.skip(true, 'no adapter yet');
      // @catalog-family GM-<game>-adapter
      test(`[GM-${g.id}-adapter] ${g.name}: scenarios`, async () => {});
    });
    continue;
  }
  for (const scenario of SCENARIOS) {
    // One life: the "all but one" misses of `partial` would be none, i.e. `perfect` again.
    const can = scenario === 'partial' && adapter.lives === 1 && adapter.partialMisses == null ? 'partial needs more than one life or guess (it would equal perfect)' : adapter.scenarios[scenario];
    test.describe(() => {
      test.skip(can !== true, typeof can === 'string' ? can : `adapter declares no "${scenario}" scenario`);
      test.skip(({ vpId }) => !CORE.includes(vpId), 'core viewports only (the other sizes play GM-<id>-look)');
      // @catalog-family GM-<game>-<scenario>
      test(`[GM-${g.id}-${scenario}] ${g.name}: ${(adapter.labels && adapter.labels[scenario]) || WHAT[scenario]}`, async ({ page, audit, cap, fiber, vp }) => {
        test.setTimeout(240_000);
        await runScenario({ page, audit, cap, fiber, vp }, adapter, scenario);
        await audit.console({ allow: GAMES_LOCAL_LOAD });
        await audit.done();
      });
    });
  }

  test.describe(() => {
    const how = adapter.scenarios.partial === true ? 'partial' : adapter.scenarios.wrong === true ? 'wrong' : 'perfect';
    test.skip(({ vpId }) => CORE.includes(vpId), 'the core viewports play every scenario');
    // keyboard-390 is for the games whose answer is typed on the phone's own keyboard.
    // @catalog-family GM-<game>-look
    test(`[GM-${g.id}-look] @sizes${adapter.typed === false ? '' : ' @keys'} ${g.name}: every state at this size (${how}, the end, Play again)`, async ({ page, audit, cap, fiber, vp }) => {
      test.setTimeout(240_000);
      await runScenario({ page, audit, cap, fiber, vp }, adapter, how, { full: true, logSession: false });
      await audit.console({ allow: GAMES_LOCAL_LOAD });
      await audit.done();
    });
  });
}
