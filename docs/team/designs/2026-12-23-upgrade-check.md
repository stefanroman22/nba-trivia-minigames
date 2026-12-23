# Design — Upgrade check: players stay signed in and matches work while a release goes out

Card `t-20261223-upgrade-check-players-stay-signed-in` · slug `upgrade-check-players-stay` · 2026-12-23 · one pass.

## 1. Decision summary

Engine: opus

- One self-contained script, `scripts/upgrade-check/run.mjs`, plus one workflow, `.github/workflows/upgrade-check.yml`.
  It is not a logic-check suite: the suites share one sqlite stack at one version, and `--suite all` (weekly run)
  must not pick this up.
- The script checks out the versions into temporary git worktrees keyed by commit (old = `origin/main`,
  candidate = `HEAD`, old relay = the last successful `relay-deploy.yml` run's `headSha`, else an input), and runs
  them side by side against one Postgres database.
- The site and the API switch **in place on the same ports**. `localStorage` is per origin and the API URL is
  inlined at build time, so only a same-origin switch tests what a real release does to a signed-in browser.
- Six steps with ids `LC-UPG-01..06`, run in order, stop at the first failure, print
  `UPGRADE CHECK FAILED at <id> <title>` and exit 1. Setup problems (a build fails, a port is taken, the old relay
  version is unknown) exit 2 with `UPGRADE CHECK SETUP ERROR`.
- Online game for both version-mix matches: `wordle` (the relay deals it from Django `/trivia/wordle/`, no external
  data host).
- Proof: everything reproducible locally on PostgreSQL 16 first; then three `ci-test/` branches, one green and two red.

## 2. Interfaces

### Script
`node scripts/upgrade-check/run.mjs [options]`

| option / env | meaning | default |
|---|---|---|
| `--db-url <url>` / `UPGRADE_DATABASE_URL` | Postgres database the job owns. Refused unless the host is `localhost` or `127.0.0.1`. | none |
| `--pg-bin <dir>` | Start a throwaway cluster from these binaries (`initdb`, `pg_ctl`) on port 55432 in the work dir, as a non-root user, and use it. For local proof: `/usr/lib/postgresql/16/bin`. Mutually exclusive with `--db-url`. | none |
| `--old <ref>` | Old site and API. | `origin/main` |
| `--candidate <ref>` | Candidate site, API and relay. | `HEAD` |
| `--old-relay <ref>` / `UPGRADE_OLD_RELAY_REF` | Old relay, used only when no successful relay deploy is recorded. | none |
| `--work <dir>` | Worktrees, venvs, logs. | `$RUNNER_TEMP/upgrade-check` or `os.tmpdir()/upgrade-check` |
| `--keep` | Leave processes and worktrees for debugging. | off |

Exit codes: `0` pass · `1` a check step failed · `2` setup error.

Old relay resolution (`lib/versions.mjs` `resolveOldRelay`), in this order, never falling back to main:
1. `gh run list --workflow relay-deploy.yml --branch main --status success --limit 1 --json headSha,databaseId,createdAt`
   → source text `relay-deploy run <databaseId> (<createdAt>)`.
2. `--old-relay` / `UPGRADE_OLD_RELAY_REF` / workflow input `old_relay_ref` → source text `input`.
3. Neither → exit 2, `old relay version unknown: no successful relay deploy recorded and no --old-relay given`.

Log header (also written to `$GITHUB_STEP_SUMMARY`), exact labels:
```
old (main)      <sha>
candidate       <sha>   product tree equals origin/dev <sha>: yes|no
old relay       <sha>   source: relay-deploy run <id> (<date>) | input
```
`product tree equals origin/dev` is `git diff --quiet origin/dev <candidate> -- backend src multiplayer_server public package.json package-lock.json next.config.ts`.

### Ports (fixed, away from the checks' 8200/4200/5374 and dev's 8000/4000/5173)

| port | serves |
|---|---|
| 8310 | the API players use: old at baseline, candidate after the switch |
| 8311 | the old API on the migrated database (step 04 only) |
| 5410 | the site players use: old at baseline, candidate after the switch |
| 5411 | the old site after the switch (step 06) |
| 4310 | old relay |
| 4311 | candidate relay |
| 55432 | local Postgres (`--pg-bin` only) |

Builds (`next build`, env inlined by `next.config.ts`): both with `VITE_BACKEND_URL=http://localhost:8310/api`;
old site `VITE_SOCKET_URL=http://localhost:4311` (it only plays online in step 06, against the new relay);
candidate site `VITE_SOCKET_URL=http://localhost:4310` (old relay). `VITE_DATA_BASE` / `VITE_QUESTIONS_BASE` as
`scripts/check-core/lib/stack.mjs` `relayDataEnv` reads them. One old build serves both 5410 (baseline) and 5411.

### Process env (job-local test values, the same for every version)
- API: `DATABASE_URL`, `DJANGO_SECRET_KEY=upgrade-check-not-a-secret`, `DJANGO_DEBUG=True`, `REDIS_URL=`,
  `MULTIPLAYER_SHARED_SECRET=upgrade-check-relay-key`,
  `CORS_ALLOWED_ORIGINS=http://localhost:5410,http://localhost:5411`, `NBA_DEV_ENV_SKIP=1`,
  `DJANGO_SETTINGS_MODULE=upgrade_settings`, `PYTHONPATH=<repo>/scripts/upgrade-check/djsettings`.
  Started with `manage.py runserver <port> --noreload` from that version's `backend/`.
- Relay: `PORT`, `API_BASE_URL=http://localhost:8310`, `MULTIPLAYER_SHARED_SECRET` (same),
  `CORS_ORIGINS=http://localhost:5410,http://localhost:5411`, `DATA_PUBLIC_BASE`, `QUESTIONS_PUBLIC_BASE`.
- `upgrade_settings.py`: `from backend.settings import *`, then
  `DATABASES["default"].get("OPTIONS", {}).pop("sslmode", None)`. Nothing else. Reason: `settings.py` sets
  `ssl_require=True` for every `postgres` URL and a CI Postgres has no TLS. It is loaded by both versions.
- Database setup per version switch: `manage.py migrate --noinput` then `manage.py createcachetable`
  (with `DATABASE_URL` set and no Redis the app uses `DatabaseCache`, as production's build command does).

### Test data (only in the job's database)
- Users `upg-a@upgrade-check.invalid`, `upg-b@…`, `upg-probe@…`, created with the **old** checkout's
  `manage.py shell` (the pattern of `scripts/check-core/lib/prepare_sqlite.py`), password generated per run.
- Played games: through the old API over HTTP with each user's token (`log_session`, so `trivia.awarding.award`
  writes points and streak, AUTH-6): 3 solo sessions for A, 2 for B.
- Snapshot per user (`lib/snapshot.mjs` `snapshotUser`): the `/api/me/` payload minus volatile fields, the
  history payload the profile page reads, `/trivia/wordle/daily-status/`, and from SQL
  `count(*), coalesce(sum(score),0)` of `trivia_gamesession` for that user.

### Check ids (new section "Upgrade" in `scripts/logic-check/CHECKS.md`; services `auth, profile, games.wordle, rooms, relay`)

| id | step | fails when |
|---|---|---|
| `LC-UPG-01` | Baseline on old: both browsers log in on :5410 through the form, A opens the daily Wordle and enters one guess | login does not reach a signed-in header, or the guess is not accepted |
| `LC-UPG-02` | Migrate the database to the candidate, replace API :8310 and site :5410 with the candidate, both browsers reload | a browser is signed out, its public id changed, or a snapshot differs (the differing keys are printed) |
| `LC-UPG-03` | Browser B reloads with an expired access token | no refresh request answered 200, or B is signed out, or its public id changed |
| `LC-UPG-04` | Old API on :8311 against the migrated database | any probe answers 5xx or an unexpected status, or the payload misses the user |
| `LC-UPG-05` | Candidate site with the old relay: one full friend-room Wordle match (create, join, start, both finish, results on both) | the match does not reach `results` on both, or the relay's result is not credited |
| `LC-UPG-06` | Old site (:5411) with the candidate relay and candidate API: both players log in fresh, one full friend-room Wordle match | the same |

Step 03 detail: before the switch, the old checkout mints an access token for B that expired 60 s ago
(`AccessToken.for_user`, `set_exp` in the past, `auth_time` carried as `issue_session_tokens` does); the script
writes it to B's `localStorage["accessToken"]` before the reload. Browser A keeps its valid access token, which
proves the candidate accepts a token the old version signed. Step 02 covers A and the data; step 03 covers B.

Step 04 probes, as `upg-probe` (its own login, so A's and B's refresh tokens are never rotated by the probe):
`POST /api/login/` → 200 with tokens · `GET /api/me/` → 200 with the same public id · `POST /api/token/refresh/`
→ 200 · the leaderboard GET (`get_users`) → 200 · `GET /trivia/wordle/daily-status/` → 200 ·
one `log_session` POST → 2xx with an award receipt · `GET /api/me/` as A with a fresh login → 200 and A's points
equal the snapshot.

### Workflow `.github/workflows/upgrade-check.yml`
- `on: workflow_dispatch` (input `old_relay_ref`, optional) and `push: branches: ['ci-test/upgrade-check**']`.
- `permissions: { contents: read, actions: read }`. No secrets, no `environment`, no deploy or push step.
- One job `upgrade-check`, `ubuntu-24.04`, `timeout-minutes: 10`, `concurrency: upgrade-check-${{ github.ref }}`.
- `services.postgres`: `postgres:16`, `POSTGRES_PASSWORD: postgres`, `POSTGRES_DB: upgrade`, port 5432, `pg_isready` health check.
- Steps: checkout (`fetch-depth: 0`) · setup-node 22 with npm cache · setup-python (the version `dev-ci.yml` uses) with pip cache ·
  `npm ci` · Chromium the way `dev-ci.yml` installs it · `node scripts/upgrade-check/run.mjs --db-url postgres://postgres:postgres@localhost:5432/upgrade`
  with `GH_TOKEN: ${{ github.token }}` and `UPGRADE_OLD_RELAY_REF: ${{ inputs.old_relay_ref }}` ·
  upload `<work>/logs` as an artifact when the job fails.

## 3. File plan

| file | change |
|---|---|
| `scripts/upgrade-check/run.mjs` | new: argument parsing, the six steps in order, header, summary, exit codes, teardown |
| `scripts/upgrade-check/lib/versions.mjs` | new: resolve the three commits, `resolveOldRelay`, worktrees keyed by sha, installs |
| `scripts/upgrade-check/lib/procs.mjs` | new: start/stop API, relay, site, local Postgres; wait for a URL; kill only its own pids |
| `scripts/upgrade-check/lib/snapshot.mjs` | new: `snapshotUser`, `diffSnapshots` (pure) |
| `scripts/upgrade-check/lib/browser.mjs` | new: two Chromium contexts, form login, signed-in read, the friend-room Wordle match |
| `scripts/upgrade-check/djsettings/upgrade_settings.py` | new: the three-line settings overlay |
| `scripts/upgrade-check/lib.test.mjs` | new: `node --test` for `resolveOldRelay` (run found, input only, neither), `diffSnapshots`, the failure line format |
| `.github/workflows/upgrade-check.yml` | new: the workflow above (owner-only surface: the card is held for the owner) |
| `scripts/logic-check/CHECKS.md` | add the "Upgrade" section with `LC-UPG-01..06` and how to run it |
| `package.json` | add `"upgrade:check": "node scripts/upgrade-check/run.mjs"` and `"test:upgrade-check": "node --test scripts/upgrade-check/lib.test.mjs"` |
| `docs/testers/README.md` | one paragraph: what the upgrade check is, when it runs, that it is not yet in the release gate |

Not touched: `backend/`, `src/`, `multiplayer_server/`, any existing workflow, `scripts/logic-check/run.mjs`,
`playwright.config.mjs`, `suites.mjs`. Nothing is imported from the held `review/` branches. Reuse by import where it
exists on dev: `scripts/check-core/lib/stack.mjs` (`waitForUrl`, `isPortOpen`, `relayDataEnv`), `scripts/ui-check/lib/mp.mjs`
selectors and `mp-play.mjs` Wordle adapter only if they import without the ui-check fixtures; otherwise copy the few
selectors into `lib/browser.mjs` and say so in the build report.

Negative branches only (never on the team branch):
- `ci-test/upgrade-check-neg-key`: the team branch plus one commit that makes `SIMPLE_JWT["SIGNING_KEY"]` in
  `backend/backend/settings.py` differ from main's (`SECRET_KEY + "-rotated"`). Expected: red at `LC-UPG-02`.
- `ci-test/upgrade-check-neg-column`: the team branch plus one commit with a migration that drops a
  `users_customuser` column the old `user_payload` reads, the model field removed, and its candidate-side readers
  removed so the candidate itself still works. Expected: red at `LC-UPG-04`, steps 01 to 03 green.

## 4. Risks

| risk | prevention |
|---|---|
| Something reaches production | `--db-url` host must be localhost; every URL the script passes is `localhost`; the workflow has no secrets and read-only permissions; `DATABASE_URL` and `REDIS_URL` from the environment are never inherited (set explicitly). The script never calls `railway`, `vercel`, `git push`. |
| Old relay equals main only by luck, or a green relay-deploy run did not deploy | Read `scripts/team/relay-deploy.mjs` once (step 1): if a run can succeed without `railway up`, use the commit it records as deployed instead of `headSha` and name that source. Today's value: run 51342760322, `8099a09b` (= `origin/main`); the log prints the source so the reader sees it was read, not assumed. |
| 10-minute limit | Worktrees deduplicated by sha (today: old relay = main, so two trees); one venv when `backend/requirements.txt` is identical in both commits; both `next build`s and all `npm ci`s run in parallel with the Postgres baseline setup; stop at the first failed step. Print per-phase seconds. If the green run exceeds 10 minutes, cut in this order and name it: share `node_modules` for the old tree when `package-lock.json` is identical, then `next dev` for the old site on :5411 only. |
| The step that fails on a negative branch is not the intended one | Both negative cases are reproduced locally before any push; the dropped column is chosen for the fewest readers and the candidate must pass 01 to 03 with it. |
| The probe in step 04 signs a player out | The probe uses its own user and its own logins; it never sends A's or B's refresh token (rotation blacklists the predecessor, AUTH-4). |
| Access token lifetime (15 min) passes between baseline and reload | The whole run is under 10 minutes; step 02 fails with a clear message if A's token `exp` is already past at reload, as a setup error rather than a finding. |
| The cloud sandbox proxy refuses the data hosts (RETRO 2026-10-25 to 2026-12-14) | Wordle is dealt from Django. If the site still cannot render a game locally, local proof covers steps 01 to 04 and both negative cases (they fail at 02 and 04, before any match); steps 05 and 06 are proven on the GitHub run. Say which in the build report. |
| Main to dev really is incompatible | The run and the failing step are reported as a finding; no product change, no loosened check (brief assumption). |
| Leftover processes or a taken port | Fixed ports checked free before start (exit 2 naming the port); teardown kills only pids the script started; `--keep` opts out. |
| `scripts/ui-check/catalog.mjs` rejects ids that have no spec | Step 9 runs the catalogue check and adapts the section's format until it passes, without registering a suite. |
| Remote branches cannot be deleted from this environment | Three branches at most, each pushed once after local proof; fixes to the check go to `ci-test/upgrade-check` only. The handover lists the three branches for the owner to delete. |

## 5. Test plan

Gate 1 (brief: docs/config only, verify and QA skipped). The engine runs once, before handing over:
- `node --test scripts/upgrade-check/lib.test.mjs`
- `node scripts/ui-check/catalog.mjs`
- `node scripts/upgrade-check/run.mjs --pg-bin /usr/lib/postgresql/16/bin` → exit 0 (or steps 01 to 04 green with the proxy note above)
- the same on a local copy of each negative commit → exit 1 with `UPGRADE CHECK FAILED at LC-UPG-02` and `… at LC-UPG-04`

Gate 2 QA assertions: `[]` (no route, page or product behaviour changes).

Done-when evidence the engine collects: three run links (green on `ci-test/upgrade-check`, red on the two negative
branches), the green job's duration, the header lines from the green log, the workflow's `permissions` block.

## Implementation plan

1. `[opus]` Read before writing: `scripts/check-core/lib/stack.mjs` (start helpers, `relayDataEnv`), `prepare_sqlite.py`
   and `accounts.mjs` (how test users are made), `scripts/team/relay-deploy.mjs` (does a green run always mean a
   deploy; where the deployed sha is recorded), `scripts/ui-check/lib/mp.mjs` + `mp-play.mjs` (friend-room and
   Wordle selectors), `dev-ci.yml` (Python version, Chromium install), the `log_session` and history endpoints.
   Done: the build report's `assumed` names the deployed-sha source and the endpoints used.
2. `[sonnet]` `scripts/upgrade-check/lib/versions.mjs` + `lib/snapshot.mjs` + `lib.test.mjs` + the two `package.json`
   scripts. Done: `npm run test:upgrade-check` passes (run found, input only, neither → error; snapshot diff names
   the differing keys; failure line format).
3. `[opus]` `djsettings/upgrade_settings.py` and `lib/procs.mjs` (local Postgres from `--pg-bin` as a non-root user,
   API, relay, site, port checks, teardown). Done: with `--pg-bin`, the old API on :8310 answers `/api/me/` 401 on a
   migrated Postgres database and teardown leaves no process on the seven ports.
4. `[opus]` `run.mjs` setup phase: resolve and print the three commits and the relay source, worktrees, parallel
   installs and both builds, test users and played games through the old version. Done: the header prints all three
   lines and A's `/api/me/` on :8310 shows points greater than 0.
5. `[opus]` `lib/browser.mjs` + steps `LC-UPG-01`, `-02`, `-03`: form login in two contexts, the daily Wordle guess,
   snapshots, in-place switch of :8310 and :5410, reload, expired access token for B. Done: locally all three print
   `ok`, and the refresh request for B is logged with status 200.
6. `[sonnet]` Step `LC-UPG-04`: old API on :8311 against the migrated database with the probe list in section 2.
   Done: prints one line per probe with its status, all expected.
7. `[opus]` Steps `LC-UPG-05` and `-06`: one friend-room Wordle match per mix; fresh form logins on :5411. Done:
   both reach `results` in both browsers locally, or the proxy limitation is shown by a refused data-host request
   and recorded in `assumed`.
8. `[sonnet]` `.github/workflows/upgrade-check.yml` exactly as section 2. Done: `permissions` is
   `contents: read, actions: read`, no `secrets.` reference, `timeout-minutes: 10`, push filter `ci-test/upgrade-check**`.
9. `[sonnet]` `scripts/logic-check/CHECKS.md` "Upgrade" section and the `docs/testers/README.md` paragraph. Done:
   `node scripts/ui-check/catalog.mjs` exits 0 and the six ids are listed once.
10. `[opus]` Negative cases, local first: build the two commits on local branches, run with `--pg-bin`. Done: exit 1
    at `LC-UPG-02` for the key change and at `LC-UPG-04` for the dropped column, with 01 to 03 green in the second.
11. `[opus]` GitHub proof: push the team branch head to `ci-test/upgrade-check` and wait; fix forward on that branch
    only until green in 10 minutes or less; then push `ci-test/upgrade-check-neg-key` and
    `ci-test/upgrade-check-neg-column` once each, each rebuilt on the final green commit. Done: three run links, one
    green and two red at the expected ids; the negative commits are on no other branch.
12. `[sonnet]` `build-report.json`: `did`, `touched`, the three links, the green duration, and in `assumed` the two
    follow-ups (wire into the release gate; relay restart during a match), the three `ci-test/` branches to delete,
    and anything cut.
