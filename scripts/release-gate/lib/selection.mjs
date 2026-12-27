// What a release to production has to pass (docs/testers/README.md "Release gate"). THE ONE PLACE TO CHANGE: the
// workflow's parallel jobs, the verdict's list of jobs that must report and the summary all read this file. Nothing new is
// tested here; every entry is a check id of scripts/logic-check/CHECKS.md or scripts/ui-check/CHECKS.md, `*` matches
// within an id. The daily smoke has its own, smaller list (scripts/smoke/lib/selection.mjs).
//
// To add
//   a check or a family   put its id in one job's `logic` or `ui` list. A family that must run whole also goes in EVERY:
//                         gate.test.mjs then fails when CHECKS.md gets an id of it that no job runs, or two do.
//   a @slow check         nothing special: the gate never passes --skip-slow. Raise the job's timeoutMin if it needs it.
//   a whole job           one more GATE_JOBS entry; no workflow edit. One that is not a list of checks has `command`.
// Never drop or narrow an entry to get a release through: a wrong check gets fixed.

/**
 * One entry = one parallel job:
 *   id, title       the job's name in artifacts; its name in plain words
 *   logic, ui       check ids. Every one must have run (on every viewport of `vp`), else the release is blocked
 *   suites, vp      UI check's --suite and --vp for `ui`
 *   gaps            ids that exist only when something cannot be checked (a visible game without an adapter): run with
 *                   `ui`; none is fine, any result blocks
 *   command         instead of logic/ui: a shell line run in the checkout; exit 0 = pass, retried once like a check
 *   postgres        an image (e.g. 'postgres:16'): a throwaway Postgres on :5432, its URL in GATE_DATABASE_URL
 *   timeoutMin      the job's limit, install and build included (default DEFAULT_TIMEOUT_MIN)
 */
export const GATE_JOBS = [
  {
    id: 'login-profile', title: 'Login, signup, profile',
    logic: ['LC-AUTH-*', 'LC-SIGNUP-*', 'LC-PROFILE-*'],
    ui: ['AC-LOGIN-01', 'AC-LOGIN-02', 'AC-SIGNUP-02', 'AC-PROFILE-01', 'AC-GOOGLE-01', 'AC-GOOGLE-02'],
    suites: 'account', vp: 'phone-390,desktop-1366',
  },
  {
    id: 'games-phone', title: 'Every game, phone',
    logic: ['LC-GAMEDATA-*'],
    ui: ['GM-*-perfect'], gaps: ['GM-*-adapter'], suites: 'games', vp: 'phone-390',
  },
  {
    id: 'games-desktop', title: 'Every game, desktop',
    ui: ['GM-*-perfect'], gaps: ['GM-*-adapter'], suites: 'games', vp: 'desktop-1366',
  },
  {
    id: 'online-rooms', title: 'Online play: rooms, matchmaking, results',
    logic: ['LC-ROOMS-*'],
    ui: ['MP-MATCH-*', 'MP-ROOM-*', 'MP-RESULT-*', 'MP-PROP-*', 'MP-RES-*', 'MP-TIMEOUT-*'],
    suites: 'multiplayer', vp: 'pairA', // desktop-1366 + phone-390
  },
  {
    id: 'online-drops', title: 'Online play: lost connections, a second device',
    ui: ['MP-NET-*', 'MP-TABS-*'], suites: 'multiplayer', vp: 'pairA',
  },
  {
    id: 'online-look', title: 'Online play: small phone and sideways screens',
    ui: ['MP-LOOK-*'], suites: 'multiplayer', vp: 'pairE,pairF', // the only pairs that have it
  },
  {
    id: 'online-games', title: 'Online play: every game',
    ui: ['MP-GAME-*'], suites: 'multiplayer', vp: 'pairA',
  },
];

/** Families that run whole: every id of them in a CHECKS.md is in exactly one job (gate.test.mjs). */
export const EVERY = ['LC-AUTH-', 'LC-SIGNUP-', 'LC-PROFILE-', 'LC-GAMEDATA-', 'LC-ROOMS-', 'MP-'];

/** Runs on production after a release, so never here: the live match check (docs/testers/README.md). */
export const AFTER_RELEASE = /^MP-LIVE-/;

/** Its own port set, so a run by hand never meets the smoke (8220/…), the weekly run (8210/…), the checkers or a lane. */
export const GATE_PORTS = 'django=8230,socket=4230,web=5404';

/** More failing checks than this in one job: something basic is broken, none is retried and the job blocks. */
export const RETRY_CAP = 5;

export const DEFAULT_TIMEOUT_MIN = 25;

/** The commit status the gate posts on the commit it tested. */
export const STATUS_CONTEXT = 'release-gate/functional';
