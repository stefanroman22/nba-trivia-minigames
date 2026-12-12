# Design — Weekly security scan 2026-12-12: 38 findings in 7 groups (2026-12-12)

Card `t-20261212-security-weekly-scan-2026-12-12-38-new` · slug `security-weekly-scan-2026-12` · P0 · tier hard ·
areas frontend, backend, multiplayer, data · risk high. Target `dev`. Base: `dev@b30b8bb`.
Rules quoted by the brief: BE-14 (secrets from env, never literals), BE-8 (classic views keep `500`), BE-12 (the
`{"error": str(e)}` pattern this card retires for unauthenticated views), MP-1 (players keyed by verified `uid`).
The card touches the relay (`multiplayer_server/src/index.js`) and `.security/`, so the owner gate holds it on
`review/<slug>`; nothing here ships to `main` by itself.

## 1. Decision summary
- **Group 1 (2 leaked credentials): no literal exists in the current tree.** Checked on this base: line 318 of
  `backend/backend/settings.py` is a comment and line 309 of `scripts/seo/onpage.test.mjs` is a test's closing line; a
  key-shaped-literal grep over both files and over their reachable history finds nothing. The checkout is shallow and
  the scan covers every branch's full history, so the leak sits in a commit this worktree does not have. The pipeline
  therefore changes no code for group 1, mutes nothing (a real secret is never muted or allowlisted,
  `docs/security/README.md`), and reports the three owner actions. The two fingerprints keep reporting until the owner
  rotates and purges; that is correct, not a failed card.
- **Groups 2–5 (dependencies): a four-rung ladder, never a cross-major override.** (A) in-range `npm update`;
  (B) newer release of the direct dev parent inside its current major; (C) an `overrides` entry only when the forced
  version stays in the major the dependent declares; (D) what is left and is dev-only goes into
  `.security/ignore.json` per fingerprint, with the reason and `until: 2027-03-12`. A lock entry without `"dev": true`
  is never muted. Python: one `idna>=3.15` floor in `backend/requirements.txt`; `requirements-pipeline.txt` inherits it
  through its `-r requirements.txt` line.
- **Group 6 (exception text): all six `str(e)` responses in `trivia/views.py` and `trivia/dynamic_data/players.py`**
  become constant bodies plus `logger.exception`, not only the four flagged ones: the card's acceptance line says "no
  unauthenticated trivia endpoint", and lines 251 and 306 are the same root cause in the same file. Keys and status
  codes are unchanged.
- **Group 7 (relay): the answer to a non-member is computed from the caller's own seat history only.** `roomGone()`
  and the non-member branch of `submitScore` stop reading `rooms.get(code)` and `closedRooms`. A new per-uid record of
  the rooms a player recently left replaces `closedRooms`. No throttle is added: with identical answers for live and
  never-allocated codes there is nothing to learn by probing, and sharing the join window would lock a player with a
  stale screen out of joining. No event name, payload shape or client file changes.
- Engine: mixed

## 2. Interfaces
No endpoint, socket event, prop, table or env var is added or renamed.

**HTTP bodies (status 500 in every row, logged with `logger.exception` first):**

| View (file) | Path | Body on exception |
|---|---|---|
| `get_all_players` (`dynamic_data/players.py`) | `/trivia/all-players/` | `{"error": "Could not load players."}` |
| `get_random_nba_teams` (`views.py:113`) | `/trivia/name-logo/` | `{"error": "Error fetching NBA team logos", "message": "Error fetching NBA team logos"}` |
| `get_mvps` (`views.py:144`) | `/trivia/guess-mvps/` | `{"error": "Error fetching MVP data", "message": "Error fetching MVP data"}` |
| `get_wordle` (`views.py:199`) | `/trivia/wordle/` | `{"error": "no wordle words available"}` |
| `wordle_daily_play` (`views.py:251`, the `ValueError` branch) | its existing path | `{"error": "Daily word unavailable."}` |
| `get_fan_favorites` (`views.py:306`) | its existing path | `{"error": "No fan favorites questions available."}` |

The `message` key stays on the two views that had it, so no reader of the old shape breaks. Module logger in both
files: `logger = logging.getLogger(__name__)`.

**Relay state (`multiplayer_server/src/index.js`, module scope):**
- `seatHistory: Map<uid, Map<code:number, { at:number, away:boolean }>>` — rooms this player was seated in and left
  within `AWAY_NOTICE_MS`. Written only when a real seat ends.
- `noteLeft(uid, code, away)` — sets the entry; an existing `away: true` for that code is not downgraded to `false`.
- `seatNote(uid, code)` → `"away" | "left" | null`.
- `closedRooms` is deleted (its only reader was `roomGone`), with its comment and its line in the sweep.
- `awayRemoved` is unchanged: it still drives the one notice at `identify`.

**Answer table for a caller who is not a member of the room it names** (checked in this order; none of the rows
reads whether the code is a live room):

| # | Caller's own state | `roomGone` (ten room-scoped handlers) | `submitScore` |
|---|---|---|---|
| 0 | code is not a positive integer | silent | `opponentLeft` "This match is no longer running." (unchanged) |
| 1 | seated in a live room (any) | silent | silent |
| 2 | `seatNote(uid, code) === "away"` | `roomLeft` `AWAY_MESSAGE` | `roomLeft` `AWAY_MESSAGE` |
| 3 | `seatNote(uid, code) === "left"` | silent | `opponentLeft` "This match is no longer running." |
| 4 | none of the above | `roomLeft` `GONE_MESSAGE` | `opponentLeft` "This match is no longer running." |

**`.security/ignore.json` entry shape** (parser: `scripts/security/lib/finding.mjs:170`):
`{ "fingerprint": "<16 hex from the card>", "reason": "<text>", "until": "2027-03-12" }`.

## 3. File plan
- `backend/trivia/dynamic_data/players.py` — constant error body, module logger.
- `backend/trivia/views.py` — five constant error bodies, `import logging`, module logger.
- `backend/trivia/tests/test_error_responses.py` — new, six tests.
- `backend/requirements.txt` — one line, `idna>=3.15`, beside the `urllib3` and `certifi` floors.
- `backend/requirements-pipeline.txt` — unchanged unless step 4's check shows the floor is not inherited.
- `multiplayer_server/src/index.js` — `seatHistory`, `noteLeft`, `seatNote`, new `roomGone`, `submitScore` branch, sweep.
- `multiplayer_server/test/hardening.integration.test.js` — one new test.
- `multiplayer_server/package-lock.json` — `engine.io` ≥ 6.6.13, every `ws` ≥ 8.23.0.
- `multiplayer_server/package.json` — only if `socket.io-adapter` still pins `ws ~8.21.0`: `"overrides": { "ws": "^8.23.0" }`.
- `package-lock.json` — regenerated by npm 10 (10.9.9 here), never hand-edited.
- `package.json` — dev parents bumped inside their major where rung B needs it; `overrides` where rung C needs it.
- `.security/ignore.json` — rung D entries only.
- `docs/constraints/BACKEND_CONSTRAINTS.md` — Rule BE-12 title and example: constant message plus `logger.exception`.
- `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` — one sentence at the `roomLeft` description (line 465).
- `backend/backend/settings.py`, `scripts/seo/onpage.test.mjs` — read and verified, not edited (see step 1).

## 4. Risks
- **A cross-major override breaks the tool it is forced into.** `ajv` 8 under eslint 9, `minimatch` 10 and
  `brace-expansion` 5 under eslint and typescript-eslint, `glob` 14 under `rimraf` 2/3, `uuid` 13 and `tmp` 0.2 under
  `@lhci/cli`, `zod` 4 under `chromium-bidi`, `picomatch` 4 under `micromatch`, `basic-ftp` 6 under `get-uri`,
  `ws` 8 under lighthouse's `^7`, `body-parser` 2 under express 4. The plan forbids all of them by name (step 9).
- **The relay's WebSocket server changes minor version** (`ws` 8.21 → 8.23, `engine.io` 6.6.11 → 6.6.13). Gate 1 only
  runs `node --check` on the relay, so step 7 runs the relay's own suite; a red suite is a blocker.
- **`browserslist` moves 4.25 → 4.28**, which can change autoprefixer's output by a few prefixes. Accepted: it is the
  fix the card names, and `npm run build` in verify proves the CSS still compiles.
- **A muted finding hides a real one.** Mutes are limited to `"dev": true` entries, carry `until`, and each is listed
  in `build-report.json` `assumed` so the owner sees them at review.
- **`roomGone` change strands a player on a dead screen.** The two existing behaviors that matter are kept and
  already covered: an unknown code after a relay restart still gets `roomLeft` (`rooms.integration.test.js:978`), and
  a player removed while away is still told twice (`rooms.integration.test.js:529-536`). Both tests must pass
  unchanged.
- **One behavior differs on purpose.** A player who left a still-live room by their own action and whose stale event
  arrives afterwards used to get `roomLeft` "away too long"; now the event is silent (row 3). They already left.
  A player removed while away whose room then closed gets a second `AWAY_MESSAGE` instead of silence; the client
  treats a repeated `roomLeft` as a no-op (the "toldAgain" test).
- **A test asserts the old exception text.** `wordle_daily_play`'s `ValueError` text may be asserted somewhere; step 2
  names what to do.
- **Cloud QA cannot load game pages** (RETRO 2026-10-28 … 2026-12-12: external hosts refused). QA triples use `/` only.

## 5. Test plan
Gate 1:
- `cd backend && DATABASE_URL="" python manage.py check && python manage.py test users trivia`
- `node --check multiplayer_server/src/index.js`
- `cd multiplayer_server && npm ci && npm test`
- `npm run lint`
- `npx next typegen && npx tsc --noEmit`
- `npm run build`
- `npm audit --package-lock-only` at the root and in `multiplayer_server/` (osv-scanner is not on PATH here; the
  authoritative proof is the security workflow's re-scan)

Gate 2 (QA assertions, copied into the brief):
```json
[
  { "route": "/", "selector": ".app-shell", "expect": "visible" },
  { "route": "/", "selector": ".games-grid3 .gtile", "expect": "count>=5" }
]
```

New tests the engine adds:
- `backend/trivia/tests/test_error_responses.py` — six cases, step 3.
- `multiplayer_server/test/hardening.integration.test.js` — one case, step 6.

## Implementation plan
1. `[sonnet]` **Group 1, verify only.** Files read: `backend/backend/settings.py`, `scripts/seo/onpage.test.mjs`.
   Run a key-shaped-literal grep on both (`(key|secret|token|passw|api|auth)\w*['"]?\s*[:=]\s*['"][A-Za-z0-9_/+=-]{16,}['"]`,
   case-insensitive). Expected: no hit, no edit. If a hit exists because the base moved: in `settings.py` replace it
   with `os.environ.get("<NAME>")` with no default and add the name to `backend/.env.example` and
   `docs/DEPLOYMENT.md` (BE-14); in the test file replace it with the string `"dummy"`. Add nothing to
   `.security/ignore.json` or `.gitleaks.toml` for these two fingerprints. Done: grep prints nothing; `assumed` in the
   build report says "group 1: no literal in the tree at this base; fingerprints fa812a6572e2713b and 27795bd17d5909c5
   stay open until the owner rotates the credentials, purges history and updates docs/CREDENTIALS.md".
2. `[sonnet]` **Constant error bodies.** Files: `backend/trivia/dynamic_data/players.py`, `backend/trivia/views.py`.
   Add `import logging` and `logger = logging.getLogger(__name__)` to each. In the six `except` blocks of §2's table,
   call `logger.exception("<view name> failed")` and return exactly the body in the table with `status=500`. If an
   existing test asserts the old `ValueError` text of `wordle_daily_play`, change that assertion to
   `"Daily word unavailable."` and name the test in `assumed`. Done:
   `grep -n "str(e)" backend/trivia/views.py backend/trivia/dynamic_data/players.py` prints nothing.
3. `[sonnet]` **Tests.** File: `backend/trivia/tests/test_error_responses.py` (Django `TestCase`, `self.client.get`,
   `unittest.mock.patch`). One test per row of §2's table: patch `Player.objects.values_list` (all-players),
   `Team.objects.all` (name-logo), `Mvp.objects.order_by` (guess-mvps), `Player.objects.annotate` (wordle),
   `wordle_daily.get_or_create_daily_word` raising `ValueError` (daily play), and the first ORM call of
   `get_fan_favorites`, each raising `OperationalError('connection to server at "pooler.example" failed')` unless
   noted. Assert status 500, `res.json()` equals the table's body, and `"pooler.example"` is not in
   `res.content.decode()`. Done: `python manage.py test trivia.tests.test_error_responses` passes with 6 tests.
4. `[sonnet]` **idna floor.** File: `backend/requirements.txt`. Add `idna>=3.15  # requests' IDNA codec; advisories <3.15`
   after the `certifi` line. Done: `pip install --dry-run --ignore-installed -r backend/requirements-pipeline.txt`
   lists `idna` at 3.15 or later. If it does not, add the same line to `backend/requirements-pipeline.txt`.
5. `[opus]` **Relay answer table.** File: `multiplayer_server/src/index.js`. Add `seatHistory`, `noteLeft`, `seatNote`
   as in §2. Call `noteLeft(uid, room.code, false)` in `removeMember` (line 538) and for every member still seated in
   `destroyRoom` (line 481); call `noteLeft(uid, room.code, true)` at the two grace-timeout sites, right after
   `awayRemoved.set` (lines 1416 and 1427). Rewrite `roomGone` (line 905) to rows 0–4 of the table. Rewrite the
   non-member branch of `submitScore` (lines 1230–1238) to its column. Delete `closedRooms` (lines 161–164, 497, 782,
   914) and sweep `seatHistory` in the same interval with `AWAY_NOTICE_MS`, deleting empty inner maps. Then read every
   other `rooms.get(` site (1063 `joinFriendRoom` is the throttled, intended one; 1376; 1403) and confirm none answers
   a non-member differently for a live code and an unknown one; fix any that does the same way. Done:
   `grep -n "closedRooms" multiplayer_server/src/index.js` prints nothing; inside `roomGone` there is no `rooms.get(n)`;
   `node --check multiplayer_server/src/index.js` passes.
6. `[sonnet]` **Relay test.** File: `multiplayer_server/test/hardening.integration.test.js`. New test "a non-member
   gets the same answer for a live room code and an unused one": Ann creates a friend room
   (`createFriendRoom { game: { id: "name-logo" } }`, code from `friendRoomCreated`); Bea is identified and not seated;
   Bea records every incoming event with `onAny`. For each of `startRoomNow`, `setRoomSize`, `changeFriendGame`,
   `stopMatch`, `restartRoom`, `turnAction`, `reportProgress`, `proposeAgain`, `proposeSwitch`, `respondProposal`,
   `cancelProposal`, `submitScore`: emit with Ann's code, wait 300 ms, take the recorded list, clear it; emit with
   `999998`, wait 300 ms; `assert.deepEqual` the two `[event, payload]` lists. Ann records too and must receive
   nothing. Use two names no other test in the file uses. Done: step 7's `npm test` passes, including the unchanged
   `rooms.integration.test.js` tests at lines 529 and 978 and `hardening` line 186.
7. `[sonnet]` **Relay dependencies.** Files: `multiplayer_server/package-lock.json`, `multiplayer_server/package.json`
   only if needed. In `multiplayer_server/`: `npm update engine.io ws socket.io-adapter`. If any `ws` entry in the lock
   is still below 8.23.0, add `"overrides": { "ws": "^8.23.0" }` to `package.json` and run `npm install`. Done: the
   lock shows `engine.io` ≥ 6.6.13 and no `ws` below 8.23.0; `npm ci && npm test` passes;
   `npm audit --package-lock-only` lists neither package.
8. `[sonnet]` **Root lock, rung A (in range).** File: `package-lock.json`. Run
   `npm update cross-spawn proxy-addr compression dompurify flatted js-yaml browserslist @humanfs/node ip-address ws qs body-parser brace-expansion minimatch picomatch glob tmp uuid zod ajv basic-ftp socket.io-client engine.io-client`.
   Done: the lock shows `cross-spawn` ≥ 7.1.1, `proxy-addr` ≥ 2.0.8, `compression` ≥ 1.8.2, `dompurify` ≥ 3.5.0,
   `flatted` ≥ 3.4.2, `js-yaml` 4.x ≥ 4.3.2, `browserslist` ≥ 4.28.7, `@humanfs/node` ≥ 0.16.8, `ip-address` ≥ 10.7.4,
   and the `ws` entries under `puppeteer-core` ≥ 8.23.0. Write the output of `npm audit --package-lock-only --json` to
   the run dir as `audit-after-a.json`; it is step 9's input.
9. `[opus]` **Root lock, rungs B, C, D.** Files: `package.json`, `package-lock.json`, `.security/ignore.json`. For each
   of the 27 fingerprints still present in `audit-after-a.json`, take the first rung that removes it:
   - B: `npm install -D` the newest release of its direct dev parent inside the current major — `eslint@^9`,
     `typescript-eslint@^8`, `lighthouse@^13`, `autoprefixer@^10`; `@lhci/cli@^0.17.0` is allowed (it is only behind
     `npm run lh:ci`, no workflow uses it). Not `eslint@10`.
   - C: an `overrides` entry scoped to the dependent, only when the fixed version is in the major the dependent
     declares: `"engine.io-client": { "ws": "^8.23.0" }` for the root `ws` 8.21.3 (a production entry, so this one must
     be fixed, not muted), `"express": { "qs": "^6.16.1" }`. The cross-major pairs listed in §4 are forbidden.
   - D: all remaining lock entries of the package have `"dev": true` → one `.security/ignore.json` entry per
     fingerprint, `until` `2027-03-12`, reason of the form "dev-only (<eslint | lighthouse> tooling), not in the
     production bundle or a deployed service; no fixed release inside <dependent>@<version>'s range". For
     `extract-zip` (fp 77d9f340230ebbc4) first confirm `grep -rn "extract-zip\|@puppeteer/browsers" scripts src` is
     empty, and say so in the reason.
   - A fingerprint whose package has a lock entry without `"dev": true` and that no rung A–C fixes: stop, change
     nothing more, and report it as the blocker.
   Done: `npm audit --package-lock-only` lists no package of the card that is not muted in step D; `npm run lint`
   passes; `npx lighthouse --version` and `npx lhci --version` print a version; every fingerprint of group 2 is either
   gone from the lock at the vulnerable version or present in `.security/ignore.json`.
10. `[sonnet]` **Constraint docs.** Files: `docs/constraints/BACKEND_CONSTRAINTS.md` (Rule BE-12, line 287: title and
    the example now say a constant message in the body and `logger.exception` for the detail; `str(e)` moves to the
    ❌ example), `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` (line 465: add "The answer to a non-member never
    depends on whether the code it names is a live room; it is computed from the caller's own seat history
    (`seatHistory`)."). Done: `grep -n "str(e)" docs/constraints/BACKEND_CONSTRAINTS.md` shows it only in a ❌ block.
11. `[sonnet]` **Build report.** File: `.team/run/security-weekly-scan-2026-12/build-report.json`. `assumed` carries:
    the group 1 sentence of step 1 and the three owner actions; every fingerprint muted in step 9 with its package and
    reason; every `overrides` entry added; any test assertion changed in step 2; the follow-up "removing `@lhci/cli`
    and `lighthouse` from devDependencies would delete most muted findings; owner decision". `testsAdded` names the two
    test files. Done: the file parses as JSON and `touched` lists every file changed.
