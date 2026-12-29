# Logic Check

Logic Check proves that the app's actions work: every sign-up, login, profile, friends, game-data and room action is
called through the API or a socket.io client and its answer is checked (status, error text, data, points, events),
the public pages answer with the app shell and hydrate, and a read-only live suite watches swishquest.com. It never
looks at layout, motion or styling: that is UI check (`docs/ui-check/README.md`). It runs before UI check every week
and tells UI check which services are broken, so the same defect reaches the board once.

Design: `docs/superpowers/specs/2026-10-15-checks-prod-logic-design.md` §4-§8. Catalogue: `scripts/logic-check/CHECKS.md`.
Notes the triage agent reads: `scripts/logic-check/notes/logic.md`. Shared code: `scripts/check-core/README.md`.

## How it fits together

```
 run.mjs ── Playwright projects: live (the live site, GET/HEAD only) · pages (1 Chromium) · api (node fetch) · rooms (2 socket.io clients)
   │          on a local stack built from a checkout of main (prod mode, local sqlite), one worker
   ▼
 <uicHome>/runs/<YYYYMMDD-HHmm>-logic/ results.json, digest.md (FAIL sections, capped), run-meta.json (checker logic)
   │
   ▼  only when the digest has FAIL sections
 logic-check-triage (one Sonnet agent) ── digest slice + notes/logic.md + the cited constraint sections, probe.mjs per
   │                                       API case, real files; files the owner advisories once
   ▼
 findings/logic.json ── report.mjs --validate (each acceptance FAILS now) ── findings.json + REPORT.md
   │
   ▼
 board-push --checker logic ── one [logic-check] card per cluster (Target main), deduped by Source
   │
   ▼
 channel.mjs block-run ── <uicHome>/channel.json blocks the services of the failing checks
   │
   ▼
 UI check (next in the weekly run) skips and defers every check tagged with a blocked service
```

## Suites and what each checker owns

| suite | ids | runs | proves |
|---|---|---|---|
| live | `LC-LIVE-` | live site, GET/HEAD only, also twice a day (06:00 and 18:00 UTC) on GitHub Actions | public routes 200 + shell, API health, each game's data source, public leaderboard consistency, Google sign-in config, relay handshake, TTFB |
| pages | `LC-PAGES-` | local, 1 browser | the same routes on the checkout, plus hydration (a click works) |
| auth | `LC-AUTH-` | local, API (+1 browser case) | login by username / email / Name#ID, `/me/`, refresh rotation + blacklist, logout, throttle config, Google login's bad input, Google sign-in and sign-up against a stand-in for Google, a deleted account's tokens |
| signup | `LC-SIGNUP-` | local, API (+1 browser case) | the validation matrix (`lib/matrix.mjs`), frontend/backend rule agreement, the happy path, the form showing the backend's error |
| profile | `LC-PROFILE-` | local, API | username change, photo upload with no age gate, the age route gone, photo removal, export, account deletion |
| friends | `LC-FRIENDS-` | local, API, actor ↔ peer | requests arrive on both sides, accept / decline / cancel / remove / block / unblock, symmetric lists, search |
| game-data | `LC-GAMEDATA-` | local, API | each visible game's data sources, `log-session` credit, leaderboard rank, the Wordle daily gate |
| rooms | `LC-ROOMS-` | local, socket.io client ×2 | the relay protocol: identify, friend rooms, matchmaking, scores and results, leaving, play-again proposals |

No-overlap matrix (spec §5; `node scripts/ui-check/catalog.mjs` rejects a Logic spec that calls
`audit.layout/motion/a11y/perf` and a UI spec that imports `scripts/logic-check/lib`):

| feature | Logic Check owns | UI check owns |
|---|---|---|
| signup / login | validation matrix, statuses, tokens, throwaway lifecycle | form layout, tab motion, rule text updating live, busy states |
| profile | that each change persists and is enforced | the card's motion and layout while changing |
| friends | that requests arrive and lists are symmetric (all actions via API) | the panel's rendering of states seeded via API (no UI sends) |
| games | data loads, score logged once, daily gate | playing through the UI: shell rules, motion, end states |
| rooms / matches | the socket protocol end to end, points credit (`LC-ROOMS-08/10`) | the two-browser UI of rooms, results, proposals, the "+N pts" toast |
| pages | HTTP status, shell present, hydration | layout, overflow, perf, a11y, permissions UI |

## Running it

| what | how |
|---|---|
| full check + triage + cards + blocks | the `logic-check` skill (`.claude/skills/logic-check/SKILL.md`) |
| suites only | `node scripts/logic-check/run.mjs --suite all --ref main --keep-stack --live` (`npm run logic:check -- …`) |
| some checks | `node scripts/logic-check/run.mjs --only LC-AUTH-01,LC-ROOMS-* --ref main` |
| the live suite only | `node scripts/logic-check/run.mjs --live` (`npm run logic:live`; default https://swishquest.com) |
| one API case on a run's stack | `node scripts/logic-check/probe.mjs --api '<json>' --run <runId> --keep-stack` |
| validate the triage's findings | `node scripts/ui-check/report.mjs --run <runId> --validate` |
| Board tickets | `node scripts/check-core/board-push.mjs --run <runId> --checker logic --target main [--dry-run]` |
| blocks for the pushed findings | `node scripts/check-core/lib/channel.mjs block-run --run <runId> [--dry-run]` |
| stop a kept stack | `node scripts/logic-check/run.mjs --stop [--ports …]` |
| harness selftests | `npm run logic:selftest` |

`<runId>` is the run's id including `-logic` (`20261017-0200-logic`). `run.mjs` exits 0 when everything passed, 1 when
a check failed, 2 on infra (arguments, checkout, stack, nothing ran). `--suite all` includes the live suite.
`--ports django=…,socket=…,web=…` picks the stack's ports (default prod 8200/4200/5374); `--repo <dir>` runs an
existing checkout instead of `--ref`. `--skip-blocked` (opt-in) leaves out Logic's own blocked checks; by default
Logic re-runs them, because that is how it sees a fix land.

## Test users

One registry for both checkers (`scripts/check-core/lib/accounts.mjs` `ROLES`), minted in the local sqlite only
(`mint_tokens.py` refuses any other database):

| role | username | used by |
|---|---|---|
| ui.host / ui.joiner | testuser1 / testuser2 | UI multiplayer |
| ui.solo pool | testuser3, testuser3w1..w15 | UI account + games |
| logic.actor / logic.peer | testuser4 / testuser5 | Logic auth, profile, friends, game-data, rooms |
| logic.admin | testuser6 (`promote_admin`) | Logic admin API checks, the third seat of `LC-ROOMS-09` |
| throwaways | `uic<digits>` (UI), `lgc<digits>` (Logic) | made by one check, deleted by it, swept at teardown |

`lgc` throwaways are `lgc<12 digits of the process start><2-digit slot>`; the slots in use are listed in
`notes/logic.md` (matrix 01-26, game-data 41, profile 60-63, browser 70-73, `LC-AUTH-08` 80, `LC-SIGNUP-05` 90).

## Findings and the fix loop

Findings use the shared schema (`scripts/ui-check/findings.schema.json`) with `checker: "logic"`, the Logic suites and
personas, `where.viewports` `["api"]` / `["socket"]`, and acceptance made of Logic checks (`{"lc": "LC-…"}`) and API
assertions (`{"api": {persona, method, path, body?, headers?}, "expect": {status, json?, headers?}}`). Owners:
`backend` (API, status, data, relay), `ci` (deploy, config, env), `frontend` (the site calls the wrong endpoint or
shows another text). Engines follow "Fixing a Logic-check finding" in `.claude/agents/backend-engine.md` /
`frontend-engine.md`: `node scripts/ui-check/verify.mjs <id> --run <runId> --repo <worktree> --keep-stack` locally,
`verify.mjs --from <attached findings.json>` on a pipeline card. Live-only criteria (`LC-LIVE-…`) wait for the live cron
after promotion; `verify.mjs --live` evaluates them on the live site.

## The channel and the catch-up loop

`<uicHome>/channel.json` (`scripts/check-core/lib/channel.mjs`) is how Logic Check tells UI check what is broken:

- **blocks** `{service, by: LC-id, finding, card, runId, since}`: written by `channel.mjs block-run` after board-push,
  one per service of each pushed finding's failing `lc` checks (CHECKS.md `services` column). A violation note
  `service games.<id>` (`LC-LIVE-03`, `LC-GAMEDATA-01`) blocks `games.<id>` instead of all of `game-data`. A card
  closed by hand (Done without a Commit: a won't-fix) is never re-blocked.
- **deferred**: UI check (`--skip-blocked`, on by default) skips every check tagged with a blocked service, records it
  here and lists it under the digest's Coverage gaps as `blocked by LC-… (card …)`.
- **resolve** (start of every weekly run, or `node scripts/check-core/lib/channel.mjs resolve` by hand): a block is
  resolved when its card is Done and the card's Commit is an ancestor of `origin/main` (`board.mjs get-card`, then
  `git merge-base --is-ancestor`), or Done without a Commit (closed by hand). It prints `catchup-logic <LC ids>` and
  `catchup-ui <ids>` (the deferred UI checks it released). `catchup-logic` is every local Logic check tagged with a
  resolved service, never an `LC-LIVE-` check (catch-up runs on local main; the live site may not carry the fix yet,
  the live cron confirms it); a `games.<id>` block also re-runs `LC-GAMEDATA-01`, and for an online game the rooms
  checks that deal a round (`LC-ROOMS-07`, `LC-ROOMS-10`), so a game's UI catch-up is always gated by a Logic re-run.
- **catch-up**: Logic re-runs the `catchup-logic` ids first; only when they pass does UI check run the `catchup-ui`
  ids (`--only … --vp all`). Then the normal nightly run follows. Catch-up runs are not judged and not pushed (the full
  runs that follow cover the same checks); they are ordinary runs for retention, so they count toward each checker's
  last 5.

The loop: Logic finds → card → the pipeline fixes → main → Logic confirms → UI check catches up.
`node scripts/check-core/lib/channel.mjs show` prints the blocks and pending deferrals of this home. The durable copy,
shared by the cloud run, the PC run and the live probes, is the state store (branch `checks-state`, "The weekly run"
below): `node scripts/check-core/state.mjs sync` merges this home's channel with it, `state.mjs show` prints it.

## The weekly run

Sundays 02:00 Europe/Paris (CET/CEST), `scripts/check-run.mjs`, from one of two places that share one state store:

- **GitHub Actions** (`.github/workflows/checks-weekly.yml`, ubuntu runner): the PC can be off. Active once the workflow
  is on `main` (GitHub runs scheduled workflows only from the default branch).
- **The PC** (Task Scheduler task `nba-checks`, `scripts/check-run.ps1` → `check-run.mjs`; register with
  `scripts/register-check-cron.ps1`, remove with `scripts/unregister-check-cron.ps1`). It runs only while the owner is
  logged on; a missed Sunday runs at the next logon (StartWhenAvailable) and exits at once if the cloud already ran.

Design, start-time precision and the activation checklist: `docs/superpowers/specs/2026-10-17-checks-cloud-design.md`.

**Start time (cloud): once per week, whenever the trigger arrives.** GitHub fires this repo's crons 3-23 h late (and
can drop one), so there is no start-time window. The week's period starts at the slot (Sunday 02:00 Paris = 01:00 UTC in
winter, 00:00 UTC in summer); two crons fire after it in either DST variant (Sun 01:05 UTC, backup Sun 07:35 UTC), and
the workflow's first step (`node scripts/check-core/lib/weekly-slot.mjs plan`, over `lib/period.mjs`) runs the week
unless `weekly.json` shows a run of this period that finished ok, or one in flight. The job is serialized, so two late
triggers make one run; a run that ended `failed` is retried by the next trigger. A skipped trigger costs about one
runner minute. "Run workflow" skips a week that already ran ok unless its `force` input is set.

**The state store** (orphan branch `checks-state`, `scripts/check-core/lib/state-store.mjs`, CLI
`scripts/check-core/state.mjs`): `channel.json`, `board-cards.json` (the cards ledger, without ticket titles: the repo is public; a store that still
holds only the old `notion-cards.json` is read as the ledger until the next sync writes the new name),
`logic-live-state.json`, `weekly.json` (the run lease and history) and the agents' notes. Every writer (the cloud run,
the PC run, the live probes, a skill run) syncs its home with it: its own changes since its last sync are merged onto
the store as it is now (3-way, per block / deferral / ledger entry) and pushed fast-forward only, retried on a race, so
no writer clobbers another. `state.mjs show` prints it; `state.mjs sync` after a manual skill run shares its channel
and ledger changes. `--no-state` runs on the home alone (the old behaviour).

**One run a week.** The run takes the store's lease first: a live lease of another run (the PC and the cloud started
together) → exit 0; a run of this week's period (from Sunday 02:00 Paris time) that finished ok → exit 0 unless `--force` (`-Force` on the PC,
the `force` input on Actions). The lease expires after 7 h, so a killed run never blocks the next.

**Where it runs.** The tooling (these scripts, the skills, the agents) is a checkout of `dev`: on Actions a fresh one;
on the PC the worktree `<worktreeRoot>\checks-nightly` on branch `checks-nightly` (created by the register script, with
junctions `backend\.venv` and `multiplayer_server\node_modules` to the main checkout's; fast-forwarded from
`origin/dev` each run, else rebased; a conflict stops the run). The app under test is always `--ref main` (a worktree
`check-main`, local sqlite). On the PC `UI_CHECK_HOME` is pinned to `%LOCALAPPDATA%\nba-ui-check` (shared with the
skills) and git's own credentials push the board and the run record (branch `team-state`, docs/team/BOARD.md); on
Actions the job's token does (`TEAM_STATE_TOKEN`), and the home is `<checkout>/.ui-check`. `check-run.mjs` refuses the PC's main checkout unless `--allow-main-checkout`.

Order:

0. take the lock and the lease; stop whatever still runs on the run's ports (`8210/4210/5384`); push a killed run's
   notes and drop its notes overlay; update the tooling (PC only); pull the store (channel, ledger, notes overlay);
1. `channel.mjs resolve` → resolved blocks and catch-up lists; push the store;
2. catch-up: Logic `--only <catchup-logic>`, then (if green) UI check `--only <catchup-ui> --vp all`;
3. Logic Check `--suite all --ref main --live` → triage (only on FAIL sections) → `report.mjs --validate` →
   `board-push --checker logic` → `channel.mjs block-run`; push the store;
4. UI check `--suite all --ref main`, then `--live` → the four judges (only on FAIL sections) → validate →
   `board-push --checker ui`; push the store;
5. `retain.mjs --home <uicHome>`;
6. stop the stack; push the store with the notes the agents and retention changed, restore the checkout's own notes;
   record the outcome on the lease; the run record; release the lock.

**Notes.** The store holds the canonical notes: a run overlays them into `scripts/{ui,logic}-check/notes/`, the agents
append, the end of the run merges the edits back (`git merge-file --union`). A notes edit on dev flows in at the next
run (the store remembers origin/dev's version in `notes-base/`). To bring the store's notes to dev:
`node scripts/check-core/state.mjs notes-export` in a branch checkout, then a PR. `checks-nightly` no longer gets notes
commits.

**Run record.** One per run on the board (`check-summary.mjs --record`: division `checks`, name `checks-weekly`,
docs/team/BOARD.md), which the admin page shows: status `ok` (both checkers ran, whatever they found), `partial` (a
checker or an agent did not finish, a store push failed), `failed` (the run aborted), `skipped` (a trigger found the
week already done), and one plain sentence such as "The weekly checks ran on the live code and filed 2 new tickets
for the pipeline." (a quiet week: "… and found no new problem."). Its counts hold filed, regressions, blocked and
deferred; its items are the tickets filed. The technical line (duration, the
catch-up runs, each checker's run id and exit code, tickets per checker, blocks, deferred checks, notes such as
`triage needed`, `agent timed out: <step>`) goes to the log and the job summary. Nothing reaches the owner's inbox:
tickets go to the pipeline.

**Agents** run through `claude -p --model sonnet` (prompt on stdin): the triage with the logic-check skill's step 2, the
judges with the ui-check skill's steps 2-3. On Actions they authenticate with the repo secret `CLAUDE_CODE_OAUTH_TOKEN`
(the owner's Max subscription, no API key; a preflight step checks it and the run goes on without agents when it
fails). Each agent runs under a watchdog: after `--agent-timeout-sec` (default 2700 s) its process tree is killed and
the step is noted as `agent timed out: <step>`; validation and the push still run on what it wrote. Without `claude`
the run record is `partial` and its technical line says "triage needed" / "judges needed".

**Exits.** Every run writes `<uicHome>/logs/check-<ts>.log` (child output and agent transcripts, never the console:
the Actions log is public) and the `.json` state the run record is built from; on Actions both, with each run's digest,
REPORT.md and findings.json (no screenshots), are a 14-day artifact. `<uicHome>/check-run.lock` keeps two runs on one
machine from overlapping. Exit 0 = the run did its job (findings are not failures) or was skipped; 1 = aborted or an
infra failure (the lease records `failed`, so a backup cron may retry); 2 = refused or bad arguments. A hard kill (the
6 h limit) leaves the stack up until the next run's step 0 and the lease until it expires.
`node scripts/check-run.mjs --dry-run` (`check-run.ps1 -DryRun`) prints the plan and runs nothing; `--ports …` moves
the run to another port set; `--logic-suite`, `--ui-suite`, `--ui-vp`, `--ui-live`, `--board dry`, `--record off`,
`--agents off`, `--state-branch <test branch>` narrow a test run (the workflow's `smoke` scope and its push trigger on
`ci-test/checks-weekly**` use them with the store `checks-state-test`).

The live suite also runs twice a day on GitHub Actions (`.github/workflows/logic-live.yml`): a run record each run
(division `checks`, name `logic-live`), a ticket (owner `ci`, scripted triage `lib/live-triage.mjs`, no agent) only when
the same check failed in two consecutive runs, deduped by Source, and then the card's blocks through the store (`channel.mjs block-run`), so the next weekly UI
check defers those services. Its failure state lives in the store too. Active once the workflow file reaches `main`.

## Planned: checks after a push to main (not active)

The owner wants the checks to confirm a release once it is live. Nothing below is wired yet; this is the plan, so
switching it on is a small change, not a design.

**Trigger.** Vercel's production deployment of `main` succeeding (the GitHub `deployment_status` event, state
`success`, environment `Production`), not the push itself: the push lands minutes before the new build serves.

**Two tiers, cheapest first.**
1. *Live smoke, in the cloud (no PC).* Add `deployment_status` to the `on:` list of
   `.github/workflows/logic-live.yml` (guarded by `if: github.event.deployment_status.state == 'success' &&
   github.event.deployment.environment == 'Production'`) and run the same LC-LIVE suite, plus `node
   scripts/ui-check/run.mjs --live` (guest, GET-only) for the visual smoke. A failure right after a deploy is a
   regression of that deploy: file the ticket on the FIRST failure (the twice-a-day schedule keeps its
   two-in-a-row rule), naming the deployed commit. Cost: GitHub Actions minutes, ~5 min per production deploy; on a
   private repo that counts against the free monthly minutes, so the owner decides before it is switched on.
2. *Full local re-check, on the PC.* A second scheduled task (`nba-checks-postdeploy`, every 30 min, StartWhenAvailable)
   runs a light `check-run.ps1 -IfMainMoved` that exits at once unless `origin/main` moved since the last full run
   (state `<uicHome>/last-main.json`, the SHA each run audited). When it moved, it maps the changed files to
   `services` (`scripts/check-core/lib/services.mjs`: backend → the Logic suites of the touched apps, `src/` → the UI
   suites of the touched routes and games, `multiplayer_server/` → rooms, matchmaking and the MP specs) and runs only
   those checks with `--only`, so a one-file release costs minutes and a few agent calls, not the weekly 3-4 h audit.
   The lock file keeps it from overlapping the Sunday run; it uses the weekly run's own port set.

**Already in place.** `--ref main` builds exactly what is live; `check-run.ps1` takes `-Ports`; the channel's
`resolve` already re-runs a blocked service's checks once its fix commit is on `origin/main` (that is the post-push
check for checker fixes); the board's dedupe by Source means a re-check never files the same issue twice.

**To switch it on:** owner OK on the Actions minutes → tier 1 (one workflow edit); then tier 2 (`-IfMainMoved` and the
file → service map in `check-run.ps1`, a register script for the second task, a selftest of the map).

## Known residual overlap

These still assert in both checkers (spec §5) and move in a later pass:

- `AC-GOOGLE-01` and `LC-AUTH-GOOGLE-01` both click "Continue with Google" and expect Google's window.
- `AC-PROFILE-01` reads `/me/` after a username change to prove it persisted, which is `LC-PROFILE-01`'s.
- `G-PERM-01` asserts the admin API's 401/403 statuses; there is no `LC-ADMIN-` suite yet to own them.

## Retention

`node scripts/check-core/lib/retain.mjs --home <uicHome>` runs at the end of every nightly run (`--dry-run` prints what it
would do). It keeps the last 5 runs of each checker plus every run an open card references (the cards ledger
`<uicHome>/board-cards.json`); older runs lose `shots/` first, then the directory; directories that are not run ids are
never touched. Notes bullets (`scripts/{ui,logic}-check/notes/*.md`) dated by run id or `(YYYY-MM-DD)` and older than
90 days, naming no open finding, move to `notes/archive/<file>.md`; a file over 150 lines then moves its oldest dated
bullets older than 30 days, and is otherwise reported, never cut. `channel.json` drops resolved blocks and deferrals after 30 days; the cards ledger
drops Done entries after 60 days (and the entries of the old Notion ledger). The board is never pruned.

## Owner advisories

Decisions for the owner that are not failing checks live in `notes/logic.md` "Owner advisories": the guest throttles
keyed on a client-supplied X-Forwarded-For (minor, `ci`) and the replayable `log-session` with its 1000-point fallback
for unknown games (minor, `backend`). The triage files each once (`scripts/logic-check/lib/advisories.mjs`): fixed
fingerprints, an API acceptance that fails on today's code, and no second filing once the cards ledger knows them.
Validating them is cheap: the X-Forwarded-For case sends 11 empty sign-ups (each with its own header value, so no
real bucket is spent and no account is created); the log-session case spends one of testuser4's `score-submit` POSTs
and credits it 1000 points on the local sqlite.

## Running checkers in parallel

Two checker runs at the same time (two agents, a skill run while the nightly runs, Logic and UI check side by side)
each need **their own port set** (`--ports`) **and their own throwaway slots**: a stack's sqlite is shared by
everything that runs on it, Logic's teardown sweep deletes every `lgc<digits>` account in it, and two processes using
the same slot in one sqlite are the same account. Logic runs share `logic.actor` / `logic.peer`, so two Logic runs never
share a stack. Port sets in use here: prod 8200/4200/5374 (interactive skill runs), 8210/4210/5384 (the nightly's own, so a stack a
session left on the default set never stops it at `stack-setup`), 8300/4300/5474 and 8400/4400/5574 for agent
work, the pipeline's QA lanes 8100/4100/5273 and 8101/4101/5274. A run that finds another checkout's Django on its
ports stops at `stack-setup` ("serves a different sqlite") instead of testing the wrong code. Two **prod** stacks also
need **their own checkout**: `next build` writes one `.next` per checkout with the API base baked in, so a second port
set from the same checkout (e.g. two `--ref main` runs, both in `check-main`) would rebuild `.next` under the first
stack's running `next start` — which then serves a build pointing at the other Django and every signed-in and game
test fails. `ensureStack` refuses that ("already serves the … stack from its .next"); run the second checker from a
worktree of its own (`--repo`) or after the first stack is stopped.

## Adding a check

1. Pick the suite (its prefix and project: `scripts/logic-check/lib/suites.mjs`) and the next free id `LC-<SUITE>-NN`.
2. Put the test in `scripts/logic-check/specs/<project>/<name>.spec.mjs`, titled `[LC-<SUITE>-NN] …`, using the `api` /
   `lc` fixtures (`scripts/logic-check/lib/fixtures.mjs`): one test per check, `lc.violation(...)` for every problem,
   `await lc.done()` at the end; cases as `test.step`. Prefer the API or a socket client; open a browser only for what
   has no API. Never call `audit.layout/motion/a11y/perf`.
3. Clean up in `finally` (names, photos, friendships, rooms: `close()`); a throwaway gets an unused slot (add it to
   `notes/logic.md`), and the throttle budget of the accounts it uses is noted there.
4. Add its row to `scripts/logic-check/CHECKS.md` with a `services` column (`pages, auth, signup, profile, friends,
   leaderboard, games.<id>, game-data, rooms, matchmaking, relay`); a per-game violation carries the note
   `service games.<id>`.
5. `node scripts/ui-check/catalog.mjs` must print `catalog: ok`; run the check with `run.mjs --only <id>` and prove it
   fails on a deliberately wrong expectation before trusting a pass.
