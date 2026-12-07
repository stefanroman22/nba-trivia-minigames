// What the daily smoke runs: a small subset of the existing checks, nothing new (docs/testers/README.md). Each entry
// is a check id from scripts/logic-check/CHECKS.md or scripts/ui-check/CHECKS.md; `*` matches within an id.
// Changing the list: keep it "very basic" (does the app load, can a game be played, can a profile be changed, does a
// match complete) and short: the daily job has to stay well under 15 minutes on GitHub's runner.

/** Logic Check (API, socket protocol, page status): seconds each, no browser except LC-PAGES-01. */
export const LOGIC_CHECKS = [
  'LC-PAGES-01', //   every public route (each game's page included) answers 200 with the app shell and hydrates
  'LC-AUTH-01', //    log in by username (and the wrong-password / unknown-user answers)
  'LC-AUTH-03', //    /me/ returns the logged-in user
  'LC-PROFILE-01', // a username change persists (and bad names are refused)
  'LC-GAMEDATA-01', // each visible game's data sources load with a non-empty pool
  'LC-GAMEDATA-02', // a finished game's score is credited once (log-session)
  'LC-ROOMS-01', //   the relay identifies a logged-in player
  'LC-ROOMS-07', //   a friend room starts a match and deals the round
  'LC-ROOMS-08', //   both scores arrive and the match result reaches both players
  'LC-ROOMS-10', //   1v1 matchmaking pairs two searchers
];

/** UI check (the real app in Chromium), on one phone and one desktop viewport. */
export const UI_CHECKS = [
  'GM-*-perfect', //  every visible game loads and one game is played to the end (every answer right)
  'AC-LOGIN-01', //   log in through the form, survive a reload, log out
  'AC-PROFILE-01', // change the username on /profile: page, nav, server and landing card follow; restored after
  'MP-RESULT-01', //  two players: a full 1v1 match is found, played and both see the result
];
export const UI_SUITES = 'games,account,multiplayer';
export const UI_VIEWPORTS = 'phone-390,desktop-1366'; // the multiplayer pair is pairA (desktop-1366 + phone-390)

/** Its own port set, so it never meets the weekly run (8210/4210/5384), the checkers (8200/…, 8000/…) or a lane. */
export const SMOKE_PORTS = 'django=8220,socket=4220,web=5394';

/** The daily period starts at 03:00 UTC (lib/period.mjs latestDailySlot); the cron fires at 03:17 UTC. */
export const SLOT = { hourUtc: 3, minute: 0 };

/** Its run record in the checks state store (branch checks-state): { lease, runs[], open{} }. */
export const STATE_FILE = 'smoke.json';
