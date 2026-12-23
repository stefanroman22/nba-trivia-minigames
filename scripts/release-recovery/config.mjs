// Release recovery (docs/testers/README.md, "After a release fails a check"). THE ONE PLACE TO CHANGE: which checks stop
// players, how a check is run again, and the limits. Adding a check family or a result source is one line here.
// Imports nothing on purpose. Ids: scripts/{logic-check,ui-check}/CHECKS.md and scripts/seo/audit.mjs (IX-).

/** A failure here stops players: the last good release goes back first. The first match wins, over DOES_NOT_STOP too. */
export const STOPS_PLAYERS = [
  { family: 'login', match: /^(LC-AUTH-0[12]$|LC-AUTH-GOOGLE-|AC-LOGIN-01$|AC-GOOGLE-|LC-LIVE-05$)/, why: 'players cannot log in' },
  { family: 'session', match: /^(LC-AUTH-0[34]$|AC-LOGIN-02$)/, why: 'players do not stay signed in' },
  // a game's own scenarios (GM-<game>-perfect, …), its data, and the points of a finished game
  { family: 'game', match: /^(GM-(?!SHELL-|LATENCY-|SHARE-ALL-|streak-)(?!.*-(share|adapter)$)|LC-GAMEDATA-0[124]$|LC-LIVE-03$)/, why: 'a game does not load or finish' },
  { family: 'online', match: /^(MP-|AC-ONLINE-|LC-ROOMS-|LC-LIVE-06$)/, why: 'online play does not work' },
  { family: 'page', match: /^(LC-PAGES-|LC-LIVE-0[12]$)/, why: 'a page does not open' },
];

/** A failure here gets the ticket and the fix at once, but nothing is put back. */
export const DOES_NOT_STOP = [
  { family: 'seo', match: /^(IX|OP)-/, why: 'a search engine finding' },
  { family: 'slow', match: /^(LC-LIVE-07$|G-PERF-|GM-LATENCY-)/, why: 'slow, but it works' },
  // around the games and the account: layout, motion, sharing, streaks, sign-up, profile, friends, leaderboard
  { family: 'other', match: /^(G-|AC-|GM-|LC-AUTH-|LC-SIGNUP-|LC-PROFILE-|LC-FRIENDS-|LC-GAMEDATA-|LC-LIVE-)/, why: 'players can still log in and play' },
];

/**
 * How one check is run again, per stack: `live` reads the released site, `local` runs a checkout (`repo`). null = it
 * cannot run there. argv arrays for node, never a shell string. The runners exit 0 passed, 1 failed, anything else = it
 * could not run.
 */
export const SOURCES = [
  { match: /^LC-LIVE-/, live: (id) => ['scripts/logic-check/run.mjs', '--live', '--only', id], local: null },
  { match: /^LC-/, live: null, local: (id, repo) => ['scripts/logic-check/run.mjs', '--only', id, '--mode', 'dev', '--repo', repo] },
  { match: /^(G|AC|GM|MP)-/, live: null, local: (id, repo) => ['scripts/ui-check/run.mjs', '--only', id, '--vp', 'all', '--mode', 'dev', '--repo', repo] },
  { match: /^IX-/, live: (id) => ['scripts/seo/audit.mjs', '--only', id], local: null },
];

/** Fix attempts per failure; after the last one the owner is told and nothing starts again (owner's card, 2026-12-23). */
export const MAX_ATTEMPTS = 2;

/** How long the restore waits for `security/pr-scan` on its commit. Past it the restore has failed and the fix starts. */
export const GATE_TIMEOUT_MIN = 20;

/** Migration operations the old code can live with: nothing it reads or writes changes. AddField counts only with null=True. */
export const SAFE_MIGRATION_OPS = ['CreateModel', 'AddIndex', 'AlterModelOptions'];

/** Closed emergencies kept in release-recovery.json. */
export const HISTORY_KEPT = 20;
