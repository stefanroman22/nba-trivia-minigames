// What a release has to run (docs/testers/RELEASE_SELECTION.md). THE ONE PLACE TO CHANGE: every number and list, each
// with its reason. Rule of the whole directory: when unsure, run everything. Paths are repository paths with `/`;
// in a pattern `*` matches within one folder and `**` across folders (globToRegExp of scripts/team/lib/qa-map.mjs).
// Imports nothing on purpose: a full run must be possible when everything else fails.

// Owner, 2026-12-27: a check runs only when the changes can affect what it looks at. So the size of a release does not count,
// only what its files reach. A wrong mapping stays hidden for a week at most: the Sunday run is always complete.

/** Run whatever changed: the site opens, somebody logs in and stays logged in, one game is played to the end. Nothing online:
 *  that runs only when something it uses changed. */
export const ALWAYS = {
  logic: [
    'LC-PAGES-01', // every page opens (each game's page included; not /credits, which no check opens)
    'LC-AUTH-01', //  log in
    'LC-AUTH-04', //  stay signed in (the session refresh)
  ],
  ui: [
    'AC-LOGIN-01', //             log in through the form, survive a reload, log out
    'GM-series-winner-perfect', // one game played to the end
  ],
};

/** A full run: every family of both catalogues. Constants, so a full run needs no git and no file. */
export const FULL = { logic: ['LC-*'], ui: ['G-*', 'AC-*', 'GM-*', 'MP-*'] };

/** Rows that are never a release check: the harness's own tests, acceptance runs, the live-site suite (it can only look
 *  at what is already released), and the row that stands in for a game the checker cannot play yet. */
export const NOT_A_RELEASE_CHECK = /^(ST-|LC-ST-|ACCEPT|LC-LIVE-|TS-|GM-.+-adapter$)/;

/** A change to one of these = full, and so is a change that reaches one through imports: everything stands on them. */
export const SHARED = [
  // the server's tokens, sessions and user model
  'backend/users/authentication.py', 'backend/users/google_auth.py', 'backend/users/identity.py',
  'backend/users/session_cookie.py', 'backend/users/tokens.py', 'backend/users/models.py', 'backend/trivia/models.py',
  // dependencies, build and framework config, settings, migrations, workflows
  '**/package.json', '**/package-lock.json', '**/requirements*.txt', '**/.python-version',
  'next.config.*', '**/tsconfig*.json', 'postcss.config.*', '**/vercel.json', '**/.vercelignore', '**/.env*',
  'backend/backend/**', '**/migrations/**', '.github/**',
  // pipeline files this selection itself runs on (NO_CHECKS would skip them)
  'scripts/team/lib/qa-map.mjs', 'scripts/team/lib/touched.mjs', 'scripts/seo/lib/seo-paths.mjs',
];

/**
 * Shared by the whole site but not by the servers: a change here, or one that reaches it through imports, runs whole
 * families instead of everything. First match wins.
 */
export const GROUPS = {
  // what the screens do: the game shell, the API client, the store, the session, the client's end of online play
  site: {
    files: ['src/views/Trivia/MiniGame.tsx', 'src/components/GameArea.tsx', 'src/utils/Api.tsx', 'src/store/**', 'src/utils/session.ts', 'src/components/LogInSignUp.tsx', 'src/socket.ts', 'src/utils/onlineWire.ts', 'src/app/providers.tsx'],
    checks: ['G-*', 'AC-*', 'GM-*', 'MP-*'],
  },
  // the admin panel: only the owner sees it, so only whether it works and who may open it (owner, 2026-12-30: "no need for
  // extensive UI check, just functionalities")
  admin: {
    files: ['src/components/admin/**', 'src/views/Admin.tsx', 'src/app/admin/**', 'src/styles/Admin*.css'],
    checks: ['AC-ADMIN-*', 'AC-PERM-01', 'G-PERM-01'],
  },
  // how every screen looks: styles every page loads, pictures, and the frame around it (header, footer). Of online play only its look:
  // rooms, matchmaking and results do not depend on it. (One game's own stylesheet in src/styles is not here.)
  look: {
    files: ['src/index.css', 'src/App.css', 'src/styles/GlobalStyles.css', 'src/styles/theme.css', 'src/styles/ui.css', 'src/styles/MiniGame.css', 'src/app/layout.tsx', 'src/components/Navigation.tsx', 'src/assets/**'],
    checks: ['G-*', 'AC-*', 'GM-*', 'MP-LOOK-*'],
  },
  // the game server: rooms, matchmaking and every online game, nothing a player does alone. Anything beside these folders
  // (Procfile, .railwayignore, …) decides how it is built, so it is a full run.
  online: {
    files: ['multiplayer_server/src/**', 'multiplayer_server/api/**', 'multiplayer_server/test/**', 'multiplayer_server/scripts/**'],
    checks: ['LC-ROOMS-*', 'MP-*'],
  },
};

/** Nothing a player loads: these alone run only ALWAYS. The checkers themselves (scripts/{ui-check,logic-check,check-core,
 *  smoke,release-select}) are deliberately absent: a changed checker has to prove itself on everything. */
export const NO_CHECKS = [
  'docs/**', '*.md', '.claude/**', 'scripts/team/**', 'scripts/board.mjs', 'scripts/board.test.mjs', 'scripts/notify.mjs',
  'scripts/notify.test.mjs', 'scripts/lib/board-*', 'scripts/marketing/**', 'scripts/seo/**',
  // the release's own steps (a lane that changed is not here: scripts/check-parallel), and lint
  'scripts/release-gate/**', 'scripts/test-site/**', 'scripts/check-*.mjs',
  // run at every release whatever changed (scripts/check-parallel/small.mjs)
  'scripts/check-coverage/**', 'scripts/test-*.mjs',
  // server code no request reaches
  'backend/**/management/**', 'backend/**/tests/**', 'backend/**/test_*.py', 'backend/users/tests.py', 'backend/scripts/**',
];

/**
 * Backend file → the services its URLs serve (backend/users/urls.py, backend/trivia/games/__init__.py). A file that serves
 * several areas (views.py, urls.py, awarding.py) is not listed, so it is a full run.
 *   importedBy  the server modules that use it, already counted in `services`. One more that is not named here = full,
 *               until someone has looked at what it adds.
 */
const game = (id) => ({ services: [`games.${id}`], importedBy: [] });
export const API = {
  'backend/trivia/games/bingo.py': game('bingo'),
  'backend/trivia/games/career_path.py': game('career-path'),
  'backend/trivia/games/connections.py': game('connections'),
  'backend/trivia/games/contexto.py': game('contexto'),
  'backend/trivia/games/heatmap.py': game('heatmap'),
  'backend/trivia/games/imposter.py': game('imposter'),
  'backend/trivia/games/nba_grid.py': game('nba-grid'),
  'backend/trivia/games/pack_five.py': game('pack-five'),
  'backend/trivia/games/superdraft.py': game('superdraft'),
  'backend/trivia/games/tictactoe.py': game('tictactoe'),
  'backend/trivia/games/who_are_ya.py': game('who-are-ya'),
  'backend/trivia/games/who_would_win.py': game('who-would-win'),
  // admin_users_api shows a player's relation to the admin; no check covers it, and it only reads
  'backend/users/friends.py': { services: ['friends'], importedBy: ['backend/users/urls.py', 'backend/users/admin_users_api.py'] },
  // the account export and deletion clear the friends cache
  'backend/users/friends_cache.py': { services: ['friends', 'profile'], importedBy: ['backend/users/friends.py', 'backend/users/account_data.py'] },
  // points, ranks, bans and account deletion all move a player on the board; auth for the last two
  'backend/users/leaderboard.py': {
    services: ['leaderboard', 'profile', 'auth'],
    importedBy: ['backend/users/views.py', 'backend/users/ladder.py', 'backend/users/strikes.py', 'backend/users/account_data.py', 'backend/trivia/awarding.py'],
  },
  // the photo is part of every signed-in user's answer (views.py), hence auth
  'backend/users/photos.py': { services: ['profile', 'auth'], importedBy: ['backend/users/urls.py', 'backend/users/views.py'] },
};

/** Server-side code that no request reaches (maintenance commands, the question writer, the data build, tests): it may
 *  import an API file without making it serve more. */
export const OFFLINE_PY = ['backend/**/management/**', 'backend/trivia/questions/**', 'backend/trivia/data_pipeline/**', 'backend/trivia/data_static/**', 'backend/**/tests/**', 'backend/**/test_*.py', 'backend/users/tests.py', 'backend/scripts/**', 'backend/**/validate_*.py', 'backend/**/*_validate.py'];

/** Route folder or file under src/app → what a player does there. A route that is not listed = every screen (GROUPS.site). */
export const ROUTES = {
  'src/app/page.tsx': ['pages', 'friends', 'auth'], // the home page: friends panel, log-in card (its playable game is GameArea, in GROUPS.site)
  'src/app/all-games/page.tsx': ['pages'],
  'src/app/random-game/page.tsx': ['pages'],
  'src/app/online/page.tsx': ['pages', 'friends'],
  'src/app/leaderboard/page.tsx': ['pages', 'leaderboard', 'friends'],
  'src/app/profile/page.tsx': ['profile'],
  'src/app/privacy/page.tsx': ['pages'],
  'src/app/terms/page.tsx': ['pages'],
  'src/app/credits/page.tsx': ['pages'], // no check opens it, in a full run neither
  'src/app/coming-soon/page.tsx': ['pages'],
};

/** Route → checks that look at that page but are tagged with another service. */
export const ROUTE_CHECKS = {
  'src/app/page.tsx': [
    'GM-streak-first', 'GM-streak-seeded', 'GM-streak-blocked', // the daily streak line on the home page; tagged Wordle
    'AC-PROFILE-01', // a new username shows on the home page's card; tagged profile
  ],
};

/** Files that hold every game at once. Their import of one renderer says "this is that game", not "this affects all";
 *  reached any other way they are followed like any file (and end in a full run). */
export const DISPATCHERS = ['src/Game Renderers/RenderGame.tsx', 'src/components/review/BoardReviews.tsx', 'src/components/review/RoundReviews.tsx'];

/** Checks that also look at a service but are not tagged with it (tagging them would defer them on every block). */
export const ALSO = {
  'games.*': [
    'GM-SHELL-01', //    plays every visible game and measures its layout; tagged game-data only
    'LC-GAMEDATA-01', // each game's data source answers; tagged game-data only
  ],
  'games.name-logo': ['MP-PROP-02', 'MP-ROOM-03'], // they switch a match or a room to this game and start it
  'games.series-winner': ['MP-MATCH-01', 'MP-RESULT-01', 'MP-PROP-01', 'MP-PROP-02', 'MP-RES-01', 'MP-TIMEOUT-01'], // they play this game
  profile: ['G-LAYOUT-01', 'G-PERM-03'], // the logged-out view of /profile
};
