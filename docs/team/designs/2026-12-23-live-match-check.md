# Design — Live match check: two hidden test players play each other on the live site

Card `t-20261223-live-match-check-two-hidden-test` · slug `live-match-check-two-hidden` · 2026-12-23 · one pass.
Base: `origin/dev` as it is. Nothing in this card, its build or its verification may reach production
(swishquest.com, the deployed API, the Railway relay) or dispatch a workflow.

## 1. Decision summary

Engine: mixed (opus for the hiding rule, the command, the guard, the check and the runner; sonnet for the
migration, the tests with a fixed list, the workflow file and the docs).

- **Hidden accounts**: one column `CustomUser.is_test` (`default=False, db_default=False`). One rule,
  `leaderboard.real_users()`, under `_ranked()` / `_is_ranked()`; friend search and the admin overview and list
  call it. The flag leaves Django only in the account's own `/api/me/` answer, and only when true.
- **No stored password**: `manage.py live_test_accounts open|lock`. `open` creates or re-stamps the two accounts,
  sets a fresh random password, writes them to a 0600 file and prints `::add-mask::` lines; `lock` makes the
  passwords unusable and blacklists the sessions.
- **The check** `MP-LIVE-01` is a new Playwright project `mp-live` in `scripts/ui-check` with its own guard
  policy (`guardLive(context, { policy })`); every other live check keeps today's guard byte for byte.
- **The relay** gets one hunk: `findMatch` answers `matchError` for an account whose verified `/api/me/` says `is_test`.
- **When it runs**: a new workflow `live-match.yml` listens (`workflow_run`) to "Logic live probes" and "Relay deploy",
  plus `push` to main, a daily cron and `workflow_dispatch`. **`dev-ci.yml` and `relay-deploy.yml` are not edited.**
- **Failure**: `scripts/live-match/run.mjs` retries once in a fresh process; two failures open one inbox item
  (key `live-match`), the next pass closes it.
- No new service, no new secret, no paid resource, no `src/` change.

## 2. Interfaces

**Database** — `users_customuser.is_test boolean NOT NULL DEFAULT false` (migration `0017_customuser_is_test`,
one `AddField`; the default lives in the database through `db_default`, so an INSERT from the old code succeeds).

**Python**
- `backend/users/leaderboard.py`: `real_users() -> QuerySet` = `User.objects.filter(is_test=False)`.
  `_ranked()` = `real_users().filter(banned_at__isnull=True)`. `_is_ranked(user)` = not banned and not `is_test`.
  `record_score` tests `not _is_ranked(user)` instead of reading `banned_at` itself.
- `user_payload()` adds the key `"is_test": True` **only** for a test account; a real account's payload is unchanged.
- `python manage.py live_test_accounts open --out <file>` → JSON `[{"label":"A","email","username","password"}, {"label":"B",…}]`,
  file mode 0600. stdout: first one `::add-mask::<value>` line per password and per email, then `opened 2 test accounts`.
  `python manage.py live_test_accounts lock` → stdout `locked N test accounts`. Exit 1 (`CommandError`, nothing
  written) when one of the two emails belongs to an account with `is_test=False`.
- Constants in the command: emails `live-check-a@swishquest.invalid`, `live-check-b@swishquest.invalid`
  (RFC 2606: can never receive mail, so no reset mail can be read); usernames `LiveCheckA`, `LiveCheckB`.

**Relay** — `findMatch` from a test account: `matchError { message: "Test accounts can't play random matches." }`,
nothing queued. No new event, no new env var.

**Guard** — `guardLive(context, { block = true, policy = null })`. `policy` is
`{ isGuarded(url) -> boolean, classify(method, url) -> 'read'|'allow'|'quiet'|'note'|'block' }`. With `policy` null
the function behaves exactly as today. `scripts/ui-check/lib/live-match.mjs` exports
`liveMatchPolicy({ site, api, relay, forbidden = [] })`:

| request | verdict |
|---|---|
| GET, HEAD, OPTIONS to any origin | `read` |
| POST `<api>/api/login/`, the refresh endpoint, the logout endpoint (exact paths read from `src/utils/Api.tsx` / `backend/users/urls.py`) | `allow` |
| `<relay>/socket.io/` — polling POST and the websocket | `allow` |
| POST `<api>/api/activity/`, POST `<api>/trivia/log-guesses/` | `quiet` (aborted, no violation) |
| any other non-read to `site`, `api` or `relay` | `block` (aborted, `live-write` violation, the check fails) |
| a non-read to any other origin (telemetry) | `note` (aborted, an audit note with origin + path, no failure) |
| any request to an origin in `forbidden` | `block` |

**Runner** — `node scripts/live-match/run.mjs --url <site> --api <api> --relay <relay> [--trigger release|relay|daily|manual]
[--release <sha>] [--run-url <url>] [--wait-live <sha>] [--no-notify]`. Env: `LIVE_MATCH_ACCOUNTS` (path of the
JSON above), `LIVE_MATCH_PRODUCTION=1` (required for any non-localhost `--url`; only the workflow sets it).
Exit 0 pass (first or second attempt) or skipped, 1 failed twice, 2 could not run. Writes
`live-match-out/result.json` `{ ok, attempts: [{ ok, step, message, ms }], release, trigger }` and
`live-match-out/*.png` (failure screenshots only).
- `scripts/live-match/lib/outcome.mjs`: `decide({ attempts, openItem }) -> { status: 'ok'|'failed', open: item|null, close: boolean }`
  and `inboxItem({ step, release, runUrl, trigger }) -> { division: 'testers', kind: 'failed', key: 'live-match', title, why, look }`.
  `sanitize(text, secrets[]) -> string` (replaces each secret, each email of the accounts file and any `eyJ…` token by `***`).
- `scripts/notify.mjs resolve --key <key> [--note <text>]`: closes every open inbox item with that key
  (`by: "live-match"`), prints `{ closed: n }`, exit 0 when there is none.

**Workflow** `.github/workflows/live-match.yml`, name `Live match check`, concurrency group `live-match`
(`cancel-in-progress: false`: the two accounts are shared, two runs must never overlap).
Triggers: `schedule` (`23 5 * * *`), `workflow_dispatch`, `push: branches: [main]`,
`workflow_run: { workflows: ["Logic live probes", "Relay deploy"], types: [completed] }`.
Check ids: `MP-LIVE-01` (the match), `ST-LIVEMATCH-GUARD` (selftest of the policy).

## 3. File plan

Backend
- `backend/users/models.py` — field `is_test` with a one-line docstring-style comment.
- `backend/users/migrations/0017_customuser_is_test.py` — generated.
- `backend/users/leaderboard.py` — `real_users()`, `_ranked()`, `_is_ranked()`, `record_score`, `friends_board` (its own `User.objects.filter(banned_at…)` becomes `_ranked().filter(pk__in=ids)`).
- `backend/users/friends.py` — `search_users` starts from `leaderboard._ranked()`.
- `backend/users/admin_users_api.py` — `admin_users_overview` (`users = …`), `_period`, `_annotated_users()` start from `leaderboard.real_users()`. `_target` is not changed (an admin who knows the id can still open and ban the account).
- `backend/users/views.py` — `user_payload` only.
- `backend/users/management/commands/live_test_accounts.py` — new.
- `backend/users/test_test_accounts.py` — new (flat module, BE-17).

Relay (minimal, another tab edits this directory)
- `multiplayer_server/src/index.js` — one hunk at the top of the `findMatch` handler.
- `multiplayer_server/test/testaccount.integration.test.js` — new.
- `multiplayer_server/package.json` — the new file appended to the `test` script.

Check
- `scripts/ui-check/lib/fixtures.mjs` — `guardLive` takes `policy`; default path untouched.
- `scripts/ui-check/lib/live-match.mjs` — new: `liveMatchPolicy`, `stage()`, the pair builder, masked screenshots.
- `scripts/ui-check/specs/live/match.spec.mjs` — new: `[MP-LIVE-01]`.
- `scripts/ui-check/specs/selftest/live-match.spec.mjs` — new: `[ST-LIVEMATCH-GUARD]`.
- `scripts/ui-check/playwright.config.mjs` — project `mp-live` (`testDir ./specs/live`, `env: 'live'`, `serviceWorkers: 'block'`, `trace: 'off'`, `video: 'off'`, one worker, test timeout 140 s). No other project matches `specs/live`.
- `scripts/ui-check/CHECKS.md` — rows `MP-LIVE-01`, `ST-LIVEMATCH-GUARD`.
- `scripts/ui-check/fixtures/stub-relay.mjs` — new, about 25 lines: a socket.io server that accepts the connection and answers nothing (the "old relay" stand-in for the proof run).

Runner and reporting
- `scripts/live-match/run.mjs`, `scripts/live-match/lib/outcome.mjs`, `scripts/live-match/outcome.test.mjs`, `scripts/live-match/workflow.test.mjs` — new.
- `scripts/notify.mjs` — command `resolve`.
- `package.json` — `"test:live-match": "node --test \"scripts/live-match/*.test.mjs\""`.
- `.github/workflows/live-match.yml` — new.

Docs
- `docs/testers/README.md` — section "The live match check".
- `docs/constraints/AUTH_CONSTRAINTS.md` — one short rule: any query that lists, ranks or counts players starts from `leaderboard.real_users()` / `_ranked()`.
- `docs/team/DECISIONS.md` — this round's entry.

Not touched: `.github/workflows/dev-ci.yml`, `.github/workflows/relay-deploy.yml`, `scripts/ui-check/run.mjs`, anything under `src/`, `multiplayer_server/src/identity.js`, `scripts/team/`.

## 4. Risks

1. **New code on the old schema would break every sign-in** (`CustomUser` selects `is_test`). It cannot happen on a
   promotion: the backend's Vercel `DATABASE_URL` is set for production only and `backend/vercel.json`'s `buildCommand`
   runs `migrate`, so the production build adds the column before the new code serves. Nothing is run by hand, and dev
   builds do not touch the production database. Old code on the new schema, during that build, is safe (`db_default`).
2. **Migration number**: a held branch may also carry a `users` `0017`. At rebase, renumber and fix `dependencies` (RETRO, difficulty-t1).
3. **The flag leaking to other players**: the relay keeps the `/api/me/` user in `players`. Step 5 reads `publicUser`
   (index.js line 253): if it copies named fields, nothing more is needed; if it spreads the object, `is_test` is
   dropped in `onIdentified`'s existing destructure (`{ email: _email, is_test: _t, ...user }`) and `findMatch` reads the
   flag from the verdict as designed. The relay test asserts no payload received by the other player contains `is_test`.
4. **A real player in the test room**: a friend room is joinable by anyone who guesses its code while it is open
   (about a minute, join attempts are rate-limited). The check uses a game whose room holds two players, asserts the
   lobby lists exactly the two test names before Start, and fails at once (leaving the room) if any other name appears.
   Closing this fully needs a relay change that is outside this card: reported as a follow-up.
5. **Secrets in public logs**: no trace, video or HAR for `mp-live`; screenshots mask the login inputs
   (`page.screenshot({ mask })`) and are taken only on failure; only `live-match-out/` is uploaded, never Playwright's
   output directory (socket frames carry the access token); every line the runner prints or writes goes through
   `sanitize`; the workflow masks passwords and emails before the browser step starts.
6. **False alarm while a relay deploy is in flight** (new site, old relay): a run started by a release skips itself
   when a "Relay deploy" run is queued or in progress; the run that follows that deploy covers the release.
7. **Production time floors**: the live relay refuses rounds finished at machine speed. The proof run uses a relay
   with production defaults (no `MIN_FINISH_SCALE` override) and the check paces its answers to pass them.
8. **A production-only POST the local stack never sends** (analytics, ads): third-party non-reads are aborted and
   noted, not failed. A first-party one fails with origin and path in the message; the first production run is by hand.
9. **`npm run dev` falls back to the deployed backend when :8000/:4000 are down.** The proof run starts Django and
   the relay first through ui-check's stack starter, and passes the three production origins as `forbidden`, so a
   request to them fails the run instead of leaving the machine. The runner refuses a non-localhost `--url` without
   `LIVE_MATCH_PRODUCTION=1`.
10. **Consent or age gate after login**: an account created outside signup may get a modal that blocks the flow.
    `open` stamps the same consent and age fields a finished signup writes, to the current `TERMS_VERSION`, on every run.
11. **A crashed runner leaves a usable password**: it is 32 random bytes nobody has seen (masked, 0600 file on a
    discarded runner); the next run rotates and locks it. Accepted.
12. **Cloud QA**: if no online game deals in the sandbox (RETRO: the data hosts are refused), the proof cannot run
    there. The game is picked from the relay's Django deal path with a bundled fallback (Series Winner, as MP-RESULT-01);
    if it still cannot deal, the card fails at QA for environment and is proven on the owner's PC, not reshaped.

## 5. Test plan

Gate 1 (unchanged): `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm run build`,
`DATABASE_URL="" python manage.py check && python manage.py test users trivia`.

New tests the engine adds and runs once before reporting:
- `python manage.py test users.test_test_accounts` and `python manage.py makemigrations --check --dry-run`.
- `cd multiplayer_server && npm test` (the new file plus every existing sim).
- `npm run test:live-match` (outcome and workflow tests).
- `npx playwright test -c scripts/ui-check/playwright.config.mjs --project selftest -g "ST-LIVEMATCH-GUARD|ST-LIVEGUARD"`.

Gate 2 (QA assertions). No page changes, so there is no selector triple; one flow:
```json
[
  {"flow": "Local stack only, never swishquest.com. Start Django (sqlite, DJANGO_DEBUG=True, migrate), the relay with production defaults and the web app through the ui-check stack starter; run `python manage.py live_test_accounts open --out <tmp>/accounts.json`; run `LIVE_MATCH_ACCOUNTS=<tmp>/accounts.json node scripts/live-match/run.mjs --url http://localhost:<web> --api http://localhost:<django> --relay http://localhost:<socket> --no-notify`. Expect exit 0 and result.json ok:true with one attempt. Count GameSession, DailyActivity and GuessLog rows before and after: equal. Then three failing runs, each exit 1 with the named step: relay process stopped -> step 'connect to online play'; accounts file with a wrong password -> step 'log in'; scripts/ui-check/fixtures/stub-relay.mjs on the socket port -> step 'create a private room'. Last, `python manage.py live_test_accounts lock` and a login with the old password is refused."}
]
```

## Implementation plan

1. `[sonnet]` **Column and migration.** `backend/users/models.py`: `is_test = models.BooleanField(default=False, db_default=False)` with a comment (hidden test player of the live match check; never set by any API). Run `makemigrations users -n customuser_is_test`. Done: `python manage.py sqlmigrate users 0017` shows `DEFAULT` on the column; `makemigrations --check --dry-run` is clean.

2. `[opus]` **The one rule.** `backend/users/leaderboard.py` as in section 2 (including `record_score` and `friends_board`). `backend/users/friends.py` `search_users`: `leaderboard._ranked().exclude(pk=me.pk)` in place of `User.objects…filter(banned_at__isnull=True)`. `backend/users/admin_users_api.py`: the three places in section 3. `backend/users/views.py` `user_payload`: `**({"is_test": True} if user.is_test else {})`. Then `grep -rn "User.objects\|get_user_model()" backend --include=*.py` outside tests and migrations: every hit that lists, ranks or counts players for a board, a total or a statistic starts from the rule; hits that act on one account (auth, erase, retention, strikes, the admin detail) stay. List each changed and each deliberately unchanged hit in `build-report.json` `assumed`. Done: step 3's tests pass.

3. `[sonnet]` **Hiding tests**, `backend/users/test_test_accounts.py`, with `FakeRedis` from `users/test_leaderboard.py`. A test account holding the highest points and a real account below it: absent from `leaderboard.top()`, `weekly_board()` (give it an awarded `GameSession`), `friends_board(real)` (create the `Friendship` row directly), the ladder payload; `total()` counts only the real one; `rank_of(real) == 1`; `rank_of(test)` returns what a banned account gets; `record_score(test)` writes nothing to the fake set; `sync_leaderboard` leaves it out; `admin_users_overview` totals and `admin_users_list` rows exclude it; `search_users` by its name and by its public id returns no row; `GET /api/me/` as the test account has `is_test: true`; as the real account the key is absent; no leaderboard, ladder, friends or search response contains the string `is_test`. Done: `python manage.py test users.test_test_accounts` passes.

4. `[opus]` **The command**, `backend/users/management/commands/live_test_accounts.py`. `open`: look up both emails (`email__iexact`); if either exists with `is_test=False`, `CommandError` before any write. In one transaction per run: create a missing account with `is_test=True`, `is_staff=False`, `is_superuser=False`, and the consent, terms-version and age fields `signup_view` writes (read `signup_view` and `consent.py`; re-stamp them on every run); `set_password(secrets.token_urlsafe(32))`. Print the `::add-mask::` lines first, write the JSON with `os.open(…, 0o600)`. `lock`: for accounts with those emails and `is_test=True`, `set_unusable_password()` and blacklist every outstanding token with the helper `ban_user` / logout-all already uses; missing accounts are not an error. Tests in the same test module: two accounts created; a second `open` changes both passwords; a normal account on one of the emails makes `open` fail and neither account changes; after `lock` the password check fails and a refresh with the old token is refused; `open` never prints a password outside an `::add-mask::` line. Done: those tests pass.

5. `[opus]` **Relay refusal.** `multiplayer_server/src/index.js`, in `findMatch` directly after the `if (!uid) { … }` block: read the cached verdict (`const me = await identity.verifyToken(socket.token);`), and `if (me.ok && me.user.is_test)` emit the `matchError` of section 2 and return. Apply risk 3's rule for `publicUser`. No other line of the directory changes except the new test file and the `test` script. `multiplayer_server/test/testaccount.integration.test.js` (same harness as `hardening.integration.test.js`: fake Django, real relay process): a test account's `findMatch` gets that `matchError` and a real player searching the same game at the same time stays unmatched until its own search ends; the test account creates a friend room, a second test account joins, and no payload either receives contains the key `is_test`; a real account's `findMatch` still pairs. Done: `cd multiplayer_server && npm test` passes, old sims included.

6. `[opus]` **Guard policy.** `scripts/ui-check/lib/fixtures.mjs` `guardLive`: when `policy` is given, `policy.isGuarded` replaces `isRemote` in the three predicates and `policy.classify` decides per request (`read` and `allow` pass and are counted; `quiet` aborts; `note` aborts and records a note; `block` aborts and records `live-write`); the websocket route is registered only for sockets the policy does not allow. With `policy` null, no branch changes. `scripts/ui-check/lib/live-match.mjs`: `liveMatchPolicy` per the table in section 2, URL matching on origin + pathname only. `scripts/ui-check/specs/selftest/live-match.spec.mjs` `[ST-LIVEMATCH-GUARD]`, on fake `.invalid` origins served by `page.route` as `live.spec.mjs` does: login, refresh and logout POSTs pass; socket.io polling POST passes; activity and log-guesses POSTs are aborted with no violation; a POST to `<api>/api/update-profile/` is aborted and is a `live-write`; a third-party POST is aborted and is a note; a GET to a `forbidden` origin is a `live-write`. Done: that selftest and the existing `ST-LIVEGUARD` pass.

7. `[opus]` **MP-LIVE-01.** `scripts/ui-check/playwright.config.mjs`: project `mp-live` as in section 3; origins come from env `UI_CHECK_LIVE_URL`, `LIVE_MATCH_API`, `LIVE_MATCH_RELAY`, with production defaults imported from the module the LC-LIVE probes already use (no second copy of the hosts). `scripts/ui-check/specs/live/match.spec.mjs`: two fresh contexts (desktop-1366 host, phone-390 joiner), each under `guardLive(context, { policy })` with `isGuarded` true for every http(s)/ws(s) URL, so the local stand-in is guarded like production. Stages, each wrapped in `stage('<name>', fn)` from `lib/live-match.mjs` (the name of the stage that throws goes to `live-match-out/result.json`): `open the site` · `log in` (the real form, by email; both players) · `stay signed in after a reload` · `connect to online play` (socket identified) · `create a private room` · `join the room with the code` (lobby lists exactly the two test usernames, else fail and leave) · `start the game` · `play one round` (Series Winner, host all right, joiner all wrong, paced for the relay's time floors) · `see the right result` (host win, joiner loss, mirrored scores, reusing `checkResults` from `lib/mp.mjs`) · `start a second game` (the host's Play again; both reach the playing screen of a new round; it is not played out) · `leave the room` (joiner leaves, host closes; both idle) · `log out` (both; the nav shows signed out). Reuse `createRoom`, `joinRoom`, `startRoom`, `playBoth`, `checkResults` from `lib/mp.mjs` / `lib/mp-play.mjs`; build the pair object they expect in `lib/live-match.mjs` rather than changing them. The spec never calls a helper that presses Play 1v1. On failure only: one masked screenshot per player into `live-match-out/`. `scripts/ui-check/CHECKS.md`: the two rows. Done: step 10's passing run.

8. `[opus]` **Runner and reporting.** `scripts/live-match/lib/outcome.mjs` and `scripts/live-match/run.mjs` per section 2: refuse a non-localhost `--url` without `LIVE_MATCH_PRODUCTION=1`; for a localhost `--url`, require localhost `--api` and `--relay` and pass the three production origins as `forbidden`; `--wait-live <sha>` polls the commit's Vercel statuses with `frontendState` from `scripts/team/relay-deploy.mjs` for at most 10 minutes and ends the run as skipped (exit 0, no inbox item) when they do not turn green; for `--trigger release`, skip when `gh run list --workflow relay-deploy.yml` shows a queued or in-progress run; attempt = one `npx playwright test … --project mp-live` child process with the env `scripts/ui-check/run.mjs` `runLive` passes, 140 s cap; a failed first attempt is followed by exactly one more; then `decide`, and unless `--no-notify`: `notify.mjs fail <file>` for `open`, `notify.mjs resolve --key live-match` for `close`, and one run record (`notify.mjs run --division testers --name live-match`). The inbox text, in plain words: which step failed, twice; the release it followed (short sha and subject) or "the daily run"; the link to the run with the screenshot; how to go back (the rollback line of `.claude/skills/promote-to-prod/SKILL.md`, quoted, and for a relay release "run Relay deploy on the previous commit"). `scripts/notify.mjs`: `resolve`; check in `scripts/lib/board-model.mjs` whether `openItem` already reuses an open item with the same `key`, and if not, have `decide` return `open: null` when `openItem` is set. `scripts/live-match/outcome.test.mjs` with a fake check and a fake inbox: fail then pass opens nothing; fail, fail opens exactly one item naming the step and the release; fail, fail again while it is open opens no second one; the next pass closes it; `sanitize` removes a password, an email and a JWT from a message. Done: `npm run test:live-match` passes.

9. `[sonnet]` **Workflow.** `.github/workflows/live-match.yml` as in section 2, permissions `contents: write` (branch `team-state` only), `actions: read`, `statuses: read`; job timeout 15 minutes; checkout `ref: main`. Steps: setup Node and Python, `npm ci`, `npx playwright install --with-deps chromium`, `pip install -r backend/requirements.txt`; **Decide** (trigger kind: `workflow_run` of "Logic live probes" counts only when `github.event.workflow_run.event == 'workflow_dispatch'`, of "Relay deploy" only when its conclusion is `success`; a `push` passes `--wait-live $GITHUB_SHA`); **Open the test accounts** (`working-directory: backend`, env `DATABASE_URL` and `DJANGO_SECRET_KEY` exactly as `ops-manage.yml` passes them, `live_test_accounts open --out "$RUNNER_TEMP/live-accounts.json"`); **Play the live match** (env only `LIVE_MATCH_ACCOUNTS`, `LIVE_MATCH_PRODUCTION: "1"`, `GH_TOKEN`; no database secret, no job-level `env`); **Lock the test accounts** (`if: always()`, database env, `live_test_accounts lock`); upload `live-match-out/` on failure. Header comment in the house style: what it does, that it is inert until it is on main, that the logs are public. `scripts/live-match/workflow.test.mjs` reads the file as text and asserts: the four triggers and both workflow names (matching the `name:` lines of `logic-live.yml` and `relay-deploy.yml` read from disk); the concurrency group; `DATABASE_URL` and `DJANGO_SECRET_KEY` appear only inside the open and lock steps; the lock step has `if: always()`; `git diff origin/dev -- .github/workflows/dev-ci.yml .github/workflows/relay-deploy.yml` is empty. Done: `npm run test:live-match` passes. Never dispatch it.

10. `[opus]` **Proof on the local stack** — the flow of section 5, by hand, once: the passing run, the row counts, the three failing runs with their step names, the lock. Record each command and its result in `build-report.json` `did`. If the sandbox cannot deal an online game, stop and report it as an environment block; do not weaken the check.

11. `[sonnet]` **Docs.** `docs/testers/README.md`, new section "The live match check": what it proves (sign-in on the real form, the three deployments talking to each other, one private-room match, a second game, sign-out), when it runs, what the owner sees when it fails twice, that the two players are hidden everywhere and can never be matched with a stranger, that a random 1v1 match is tested only on the local copy (`MP-MATCH-01`, the daily smoke), the first run in production (nothing by hand: the production build migrates), and add it to "What runs when". `docs/constraints/AUTH_CONSTRAINTS.md`: the short rule of section 3. Done: both files read correctly against the code.

12. `[sonnet]` **Report.** `.team/run/live-match-check-two-hidden/build-report.json` with `did`, `touched`, `testsAdded`, and in `assumed`: the friend-room code follow-up (risk 4); that `scripts/team/release-workflows.mjs`, when it lands, should start `live-match.yml` itself and the `workflow_run` on "Logic live probes" can then go; a by-hand "Logic live probes" run also starts this check; the accounts are created in production only by the workflow's first run after the owner released this.

## Self-review

Coverage: scope 1 → steps 1-3; 2 → 4, 9; 3 → 6, 7; 4 → 5; 5 → 8, 9; 6 → 8; docs → 11; each Done-when line → 3, 4, 5, 8, 9, 10, 11.
Ambiguities settled here: "a rematch or a second game" = the second round starts and both reach its playing screen;
"not in any public API" = only in the account's own `/api/me/`, only when true; admin = left out, not labelled;
third-party non-reads are aborted and noted, not failed; "after each release" on dev = `workflow_run` after the probes
the promote job already starts, plus `push` for a direct merge or hotfix.
