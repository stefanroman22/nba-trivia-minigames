# The testers

The automated testers of nba-minigames: what checks the app on a schedule, what it costs, how a failure becomes a card
and how the fix is re-checked. The checks themselves are Logic Check (`docs/logic-check/README.md`) and UI check
(`docs/ui-check/README.md`); the testers add one check of their own (the live match check, below) and otherwise pick and schedule those.

## What runs when

| Job | Workflow | Slot (the period starts) | Crons (UTC) | Runs |
|---|---|---|---|---|
| **Daily smoke** | `smoke-daily.yml` → `scripts/smoke/run.mjs` | every day 03:00 UTC | 03:17, backup 11:47 | a few basic checks on main (below) |
| Weekly checks | `checks-weekly.yml` → `scripts/check-run.mjs` | Sunday 02:00 Europe/Paris | Sun 01:05, backup Sun 07:35 | every Logic and UI check on main |
| Security scan | `security.yml` (weekly job) → `scripts/security/run.mjs` | Friday 12:00 Europe/Amsterdam | Fri 11:05, backup Fri 15:35 | `docs/security/README.md` |
| Live probes | `logic-live.yml` | none (no period) | every 6 h | the read-only `LC-LIVE-` checks against production |
| **Live match check** | `live-match.yml` → `scripts/live-match/run.mjs` | none (no period) | 05:23, and after every release and relay deploy | two hidden test players play one match on production (below) |

**Once per period, whenever the trigger arrives.** GitHub fires this repo's crons 3-23 h late and sometimes not at
all, so no job has a start-time window any more (the old one skipped every late trigger). Each scheduled job has a
period that starts at its slot. A trigger belongs to the period of the latest slot at or before the moment it arrives.
It runs unless the job's record in its state store shows a run of that period that finished ok, or a run in flight
(a live lease). The decision is the workflow's first step, before anything is installed; a skipped trigger costs
about one runner minute. Each job is serialized (`concurrency`), so a second late trigger decides only after the first
has recorded its outcome: two triggers never make two runs. A run that ended `failed` (infra) does not count, so the
next trigger of the same period retries it. Shared logic: `scripts/check-core/lib/period.mjs` (tests:
`scripts/check-core/period.test.mjs`, `weekly-slot.test.mjs`, `scripts/security/slot.test.mjs`).

| Job | Its record |
|---|---|
| Daily smoke | `smoke.json` on branch `checks-state` (lease, last runs, the `open` map below) |
| Weekly checks | `weekly.json` on branch `checks-state` |
| Security scan | `findings.json` runs on branch `security-state` (an ok `weekly` run of the slot) |

**Run records.** Separately from those state stores, every scheduled run leaves exactly one run record on the board
(branch `team-state`, `runs/index.json`, docs/team/BOARD.md) for the admin page: whether it ran, when, and one plain
sentence. A failed or cancelled job still gets a `failed` record (a fallback step). A trigger that finds its period
already done, or a run in flight, writes nothing: the period's own run writes its record. A run skipped for another
reason writes `skipped` (`seo-audit` when the production deploy never went green). The records only show; nothing in them reaches the owner's inbox unless
the job also opens an inbox item (named below).

| Division / name | Workflow | A normal run's sentence | Inbox item |
|---|---|---|---|
| `testers` / `smoke-daily` | `smoke-daily.yml` | "The daily smoke test passed every basic check on the live code (…)." | never |
| `testers` / `live-match` | `live-match.yml` (daily, and after a release or relay deploy) | "Two test players signed in and played a match on the live site." | two failures in a row (one item, closed by the next pass) |
| `checks` / `checks-weekly` | `checks-weekly.yml` (or the PC task) | "The weekly checks ran on the live code and found no new problem." | never |
| `checks` / `logic-live` | `logic-live.yml` (4 a day) | the live probes passed, or which checks failed and whether a ticket was filed | never |
| `security` / `security-weekly` | `security.yml` | "The weekly security scan found nothing new, …" | a leaked credential (only the owner can revoke it) |
| `seo` / `seo-weekly`, `seo` / `seo-audit` | `seo-weekly.yml`, `seo-audit.yml` (each push to main) | the pages checked and indexed; after a deploy, whether anything broke | an owner-actions change |
| `marketing` / `marketing-weekly` | `marketing-weekly.yml` | the tickets filed and the decisions waiting | each new owner decision |
| `data` / `game-data-freshness` | `game-data-freshness.yml` (daily) | "The daily game-data check found every game's published data up to date (…)." | stale games to publish (one item, refreshed daily) |
| `data` / `game-data-usage` | `game-data-usage.yml` (Mondays) | the live data version, the published files and the week's data deployments | never |
| `data` / `data-refresh`, `data` / `factory-nightly` | `data-refresh.yml`, `factory-nightly.yml` | both disabled since October 2026; the record is wired for when the owner turns one back on | a failed dataset build or validation, an unmerged dataset PR |

"Run workflow" (manual dispatch): the smoke runs at once (its `force` input is on by default); the weekly checks skip a
week that already ran ok unless `force` is set; the Security scan always runs. None ever overlaps a run in flight.
Scheduled workflows run only from `main`: a change to them takes effect once dev is promoted.

## The daily smoke

A subset of the existing checks (`scripts/smoke/lib/selection.mjs`), on a local stack of `origin/main` started the way
the weekly run starts its stack (a `check-main` worktree, the runner's own sqlite, no production secret), on its own
ports `8220/4220/5394`:

| What | Checks |
|---|---|
| every game loads and one round can be played, on one phone and one desktop | UI `GM-*-perfect` (games suite) on `phone-390` + `desktop-1366` |
| log in, change a profile field | UI `AC-LOGIN-01`, `AC-PROFILE-01`; Logic `LC-AUTH-01`, `LC-AUTH-03`, `LC-PROFILE-01` |
| one two-player match on one viewport pair | UI `MP-RESULT-01` (pair A: desktop-1366 + phone-390) |
| core API and socket | Logic `LC-PAGES-01`, `LC-GAMEDATA-01`, `LC-GAMEDATA-02`, `LC-ROOMS-01`, `LC-ROOMS-07`, `LC-ROOMS-08`, `LC-ROOMS-10` |

Logic runs first (it brings the stack up), then UI check on the same stack. The smoke ignores Logic Check's service
blocks (`--no-skip-blocked`): it checks every day whether a blocked service works again. Its runs live in their own home,
`<uicHome>/smoke` (`.ui-check/smoke` on Actions), so they never push the weekly run's runs out of retention; it keeps
its last 7 runs per checker.

## The live match check

`MP-LIVE-01` (`scripts/ui-check/specs/live/match.spec.mjs`), the only check that writes to production. The site, the API
and the relay are deployed separately; every other check tests them together only on a local copy, or reads one of them.

**What it proves.** Two players, one on a desktop and one on a phone screen, sign in on the real form, stay signed in
after a reload, connect to the relay, meet in a private room with its code, play one round of Series Winner, both see
the right result, start a second game, leave and sign out.

**What it does not prove.** A random 1v1 match is tested only on the local copy (`MP-MATCH-01` in the weekly checks,
`MP-RESULT-01` in the daily smoke): on production the opponent could be a real player. Other games, points, and how the
screens look are the other checks' work.

**When.** Every day; after a promotion (the promote job starts "Logic live probes" once the new version is live, and this
listens to that run, so starting the probes by hand starts it too); after a direct merge or hotfix to main (it waits up
to 10 minutes for the site of that commit, else records `skipped`); after every completed relay deploy, a failed one too; and with "Run
workflow". A release with a relay deploy still in progress is left to the run after that deploy.

**What the owner sees.** Nothing when it passes, or when it fails once and then passes: it retries once in a fresh browser. Two
failures open one inbox item that names the step, the release and how to go back. While it is open no second one is
added, and the next pass closes it. When the job cannot open the two accounts, nothing was checked: that opens the same
one item, with that reason. The run page keeps the result and one screenshot per player for 7 days.

**The two players.** `LiveCheckA` and `LiveCheckB` (`CustomUser.is_test`). They are on no leaderboard, in no rank, count or
statistic, and friend search does not find them; the relay refuses them a random match, so they never meet a real
player. The backend stores no game session, activity day, guess or seen question for them, and nobody can sign up with
their email domain. The check loads no ads and no page-view counter. `manage.py live_test_accounts open` creates them on
first use and gives both a random password, `lock` makes the passwords unusable and ends their sessions; the workflow
always locks. Only those two steps have the database secrets: the browser step has none.

**First run in production.** Nothing has to be run by hand. The backend's Vercel `DATABASE_URL` is set for production
only and `backend/vercel.json`'s `buildCommand` runs `migrate`, so the production build of the promotion adds the
`is_test` column before the new code serves; a dev build does not touch the production database. The check then starts
by itself after that promotion and creates the two accounts.

By hand it runs only against a local copy (Django, relay and site on localhost; a run on any other address needs
`LIVE_MATCH_PRODUCTION=1`, which only the workflow sets):

```bash
cd backend && python manage.py live_test_accounts open --out <file outside the repo>
LIVE_MATCH_ACCOUNTS=<that file> node scripts/live-match/run.mjs --no-notify \
  --url http://localhost:5273 --api http://localhost:8100 --relay http://localhost:4100
npm run test:live-match                                     # the unit tests
```

`scripts/ui-check/fixtures/stub-relay.mjs` stands in for a relay that does not understand the site's messages.

## What it costs

- **Model.** A green day uses no model: Claude Code is not even installed. A failure that no card carries yet starts
  the failing checker's own agent once (Logic triage and/or the UI judges, driven by `claude -p --model sonnet`; the
  triage subagent runs on sonnet, the UI judges on opus; `--agent-model haiku` is allowed for the driving session, a
  larger model is refused). A failure that persists is matched
  to its card and costs no model. The agents authenticate with the repo secret `CLAUDE_CODE_OAUTH_TOKEN` (the owner's
  Max subscription, no API billing).
- **Runner minutes.** The repo is public, so GitHub-hosted runner minutes are free and do not count against an
  allowance. For the record: a green smoke is about 15-20 min on Actions (install, build of main, the checks; the job
  times out at 75), so about 450-600 min a month, plus about 30 min a month of skipped backup triggers. A new failure
  adds the agents (at most 2 × 20 min). Were the repo private, that alone would be a quarter of the free plan's 2,000
  min, and the weekly checks (up to about 6 h a week) would exceed it: making the repo private is a money decision.
- **Run record.** Every run that the day's plan starts ends with one run record on the board (division `testers`,
  name `smoke-daily`, docs/team/BOARD.md), which the admin page shows; the workflow writes a `failed` one when the job
  stopped before the runner could. A green day reads "The daily smoke test passed every basic check on the live code
  (games, login and profile, a two-player match, the API)."; a bad one names the failing checks and the tickets filed
  (`partial` when a failure could not be turned into a ticket). The smoke never asks the owner anything: tickets go to
  the pipeline. A day skipped because it already ran leaves no second record.

## How a failure becomes a ticket, and gets re-checked

1. **A check fails.** The smoke looks it up in `smoke.json`'s `open` map (check id → the card that carries it).
   - Its card is open, closed by hand (Done without a Commit), or Done with a fix not yet on `origin/main` → **known**:
     no agent, one `seen again in run <id>` comment on an open card (none on a card in QA). A failure that lasts a week
     is one card with a comment a day, not seven cards.
   - No card yet, or its card is Done and the fix is on main (a regression) → **unknown**: the checker's agent turns the
     run into validated findings (`report.mjs --validate`), then `scripts/check-core/board-push.mjs --target main` files
     them as board tickets (`scripts/board.mjs`), deduped by Source exactly as for the weekly run (an open card with the same Source gets a comment instead,
     a shipped one a `Regression` card), and `check-bugs.mjs` files a broken check. The cards it names are recorded in
     `open`.
2. **The pipeline fixes it.** The cards are check cards (`Source` starts with `logic-check` / `ui-check`, `Target =
   main`): the team pipeline builds the fix, its QA runs `verify.mjs` on the attached findings.json, and the fix ships
   to main by the hotfix flow (CLAUDE.md, "Shipping").
3. **The next smoke re-checks it.** A check that passes again leaves `open`, and its card gets `re-checked: <check>
   passes again in smoke run <id>`. If it fails again after the fix shipped, it is a regression: step 1 makes a new
   card.

The run's outcome: exit 0 when every failure is known or carded, 1 on an infra failure or on failures nobody carded
(agents off or unavailable, an agent that did not finish, a push error). A failed run is retried by the day's next
trigger; its failures are asked about again the next day.

## Running it by hand

```bash
npm run smoke -- --dry-run                                  # prints the plan, runs nothing
npm run smoke -- --board dry --record off --agents off --no-state   # main, prod mode, no ticket, no record, no store
npm run smoke -- --mode dev --ref . --board dry --record off --agents off --no-state --ports django=9100,socket=9200,web=9300
node scripts/smoke/run.mjs plan --event schedule            # would today's trigger run? (reads checks-state)
npm run test:smoke                                          # the unit tests
```

Flags: `--ref main|dev|.|<sha>` or `--repo <dir>` (the app under test; cards of a non-main run get `Target = dev`),
`--mode prod|dev`, `--ports`, `--home <dir>`, `--state-branch <b>` / `--no-state`, `--board live|dry`, `--record on|off`,
`--agents on|off`, `--agent-model sonnet|haiku`, `--agent-timeout-sec`, `--force`, `--keep-stack`. A run by hand with
the store on takes the day's lease like the scheduled one, so it counts as the day's run. Its log is
`<uicHome>/smoke/logs/smoke-<ts>.log`; on Actions the log, digests, REPORT.md and findings.json are a 7-day artifact
(no screenshots; the repo is public, so the console shows check ids and card ids only).

Testing the workflow: push a branch `ci-test/smoke-daily…` (store `checks-state-test`, board dry run, no run record, force), or
"Run workflow" with `state_branch`, `board` and `record` set.
