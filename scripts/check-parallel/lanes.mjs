// Every Logic Check and UI check, divided over machines that work side by side (docs/testers/PARALLEL_CHECKS.md). THE ONE
// PLACE TO CHANGE the division: the workflow, the lanes and the report read this file, and lanes.test.mjs fails when a test
// is in no lane or in two. Each lane is one GitHub runner with its own site, database, relay and test accounts, so lanes
// never meet and nothing has to be left out to save time.
//
//   id, title   the job's name; its name in plain words
//   logic       Logic Check ids (`*` within an id)
//   ui          UI check: { suites, vp, only, perf }. perf 'skip' | 'only': the timing tests (@perf, one worker) are lanes of
//               their own, because anything beside them distorts them. Online play: vp = pairs, always one worker.
//   small       no browser: the app's own small tests, and whether the checks still match the app (small.mjs). Runs every time.
//   minutes     what the tests took on 2026-12-25 divided by the workers, without install and build (about 3 minutes)
// To add a check: nothing, its family's lane picks it up. A new family or a new size: give it a lane, the test names it.
export const LANES = [
  { id: 'logic', title: 'Backend: accounts, profile, friends, game data, pages', minutes: 5,
    logic: ['LC-PAGES-*', 'LC-AUTH-*', 'LC-SIGNUP-*', 'LC-PROFILE-*', 'LC-FRIENDS-*', 'LC-GAMEDATA-*'] },
  { id: 'logic-rooms', title: 'Backend: rooms and matchmaking', minutes: 4, logic: ['LC-ROOMS-*'] },

  { id: 'account', title: 'Log in and profile', minutes: 2, ui: { suites: 'account', vp: 'all', only: ['AC-*'], perf: 'skip' } },
  { id: 'pages-phone', title: 'Pages on phones', minutes: 5, ui: { suites: 'guest', vp: 'phone-320,phone-360,phone-390,phone-414,sideways-844,keyboard-390', only: ['G-*'], perf: 'skip' } },
  { id: 'pages-wide', title: 'Pages on tablets and computers', minutes: 5, ui: { suites: 'guest', vp: 'tablet-768,tablet-820,tablet-1024,tablet-1280,desktop-1366,desktop-1920', only: ['G-*'], perf: 'skip' } },

  { id: 'games-phone', title: 'Games on a phone', minutes: 6, ui: { suites: 'games', vp: 'phone-390', only: ['GM-*'], perf: 'skip' } },
  { id: 'games-computer', title: 'Games on a computer', minutes: 6, ui: { suites: 'games', vp: 'desktop-1366', only: ['GM-*'], perf: 'skip' } },
  { id: 'games-tablet', title: 'Games on a tablet and with the keyboard open', minutes: 6, ui: { suites: 'games', vp: 'tablet-768,keyboard-390', only: ['GM-*'], perf: 'skip' } },
  { id: 'games-phones', title: 'Games on other phones', minutes: 5, ui: { suites: 'games', vp: 'phone-360,phone-414', only: ['GM-*'], perf: 'skip' } },
  { id: 'games-wide', title: 'Games on wide screens', minutes: 5, ui: { suites: 'games', vp: 'tablet-1280,desktop-1920', only: ['GM-*'], perf: 'skip' } },
  { id: 'games-edges', title: 'Games on the smallest phone, sideways and in-between sizes', minutes: 5, ui: { suites: 'games', vp: 'phone-320,sideways-844,tablet-820,tablet-1024', only: ['GM-*'], perf: 'skip' } },

  { id: 'online-games', title: 'Online play: a match of every game', minutes: 9, ui: { suites: 'multiplayer', vp: 'pairA', only: ['MP-GAME-*'] } },
  { id: 'online-rooms', title: 'Online play: rooms, results, lost connections', minutes: 13, ui: { suites: 'multiplayer', vp: 'pairA', only: ['MP-LOOK-*', 'MP-MATCH-*', 'MP-NET-*', 'MP-PROP-*', 'MP-RES-*', 'MP-RESULT-*', 'MP-ROOM-*', 'MP-TABS-*', 'MP-TIMEOUT-*'] } },
  { id: 'online-b', title: 'Online play: small phone with a wide computer', minutes: 8, ui: { suites: 'multiplayer', vp: 'pairB,pairE', only: ['MP-*'] } },
  { id: 'online-c', title: 'Online play: two tablets', minutes: 8, ui: { suites: 'multiplayer', vp: 'pairC,pairF', only: ['MP-*'] } },
  { id: 'online-d', title: 'Online play: two phones', minutes: 7, ui: { suites: 'multiplayer', vp: 'pairD', only: ['MP-*'] } },

  { id: 'speed-account', title: 'Speed: log in and profile', minutes: 10, ui: { suites: 'account', vp: 'all', only: ['AC-*'], perf: 'only' } },
  { id: 'speed-games', title: 'Speed: pages and games', minutes: 11, ui: { suites: 'guest,games', vp: 'all', only: ['G-*', 'GM-*'], perf: 'only' } },

  { id: 'small', title: 'Small tests, and whether the checks match the app', minutes: 6, small: true },
];

/** Runs before the lanes: can the site, the game data, sign-in and the relay be reached at all? If not, no lane starts. */
export const FIRST = { id: 'reach', title: 'Backend reachable', minutes: 1, logic: ['LC-PAGES-01', 'LC-GAMEDATA-01', 'LC-AUTH-01', 'LC-ROOMS-01'] };

/** More failing checks than this in one lane: something basic is broken, none is run a second time. */
export const RETRY_CAP = 8;
/** A lane's limit: its tests three times over, plus install, build and second tries. */
export const timeoutMin = (lane) => 15 + 3 * lane.minutes;
