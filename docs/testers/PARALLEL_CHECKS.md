# The checks side by side

`.github/workflows/checks-parallel.yml` runs Logic Check and UI check on many GitHub machines at once instead of one
after the other. Nothing is left out: every test of both checkers is in exactly one lane, and `lanes.test.mjs` fails
when one is not.

## Order

1. **Plan**: everything, or only what the changes can touch.
2. **Backend reachable**: builds the site once and checks that the pages, the game data, log in and the relay answer. When
   this fails, no lane starts.
3. **The lanes**, all at once. Each is a machine of its own, with its own site, database, relay and test accounts.
4. **Summary**: one page with what failed, what could not be checked and what failed only once. Red unless all passed.

## What runs where

The one place to change it is `scripts/check-parallel/lanes.mjs`.

| Group | Lanes | |
|---|---|---|
| Backend | 2 | accounts, profile, friends, game data, pages; rooms and matchmaking |
| Log in and profile | 1 | every size. Includes "the screen says what the backend has" (`AC-DATA-01`, `AC-DATA-02`) |
| Pages | 2 | phones; tablets and computers |
| Games | 6 | phone, computer, tablet, other phones, wide screens, smallest and in-between sizes |
| Online play | 5 | pairs of players; pair A in two |
| Small tests | 1 | no browser: the app's own small tests, and whether the checks still match the app (`CHECK_COVERAGE.md`). Runs every time |
| Speed | 2 | the timing tests, alone on their machine with one worker, because anything beside them distorts them |

A free account may use 20 machines at a time, and one is left for whatever else runs, so there is no room for another lane: join two before adding one.

## When

Never on a push to `dev` (owner, 2026-12-27).

| | Runs |
|---|---|
| A release (`dev-ci.yml`, "Run workflow") | what the changes since the live version can touch (`RELEASE_SELECTION.md`) |
| A hotfix (`release-gate.yml`: a PR to `main`, a `security-gate/**` branch) | the same |
| "Run workflow" on this one | the same, or everything when "full" is chosen |
| A push to `ci-test/checks-parallel**` | the same: to try a change of the workflow. Promotes nothing |

**After a fix.** The summary leaves a verdict (artifact `release-gate-verdict`, 14 days). The next run on that branch uses it when
the live version is still the same, the commit is an ancestor and every part had finished: only the checks that failed, what
the commits since can touch, the small tests and the always-run set run again. Otherwise it starts over.

It files no ticket. The Sunday run (`checks-weekly.yml`) is separate and complete.

## Results

- A failing check runs once more on its own. Passed then: listed as "failed once", and the run stays green. More than 8
  failing checks in a lane: something basic is broken, none runs again.
- A lane that crashed, ran out of time or lost a test counts as not checked, which is red.
- The digests and logs are kept for 7 days as `lane-<id>`. No screenshots: the repository is public.
- "Re-run failed jobs" repeats only the lanes that failed, then the summary.

## Game data

The checks open a fresh browser per test, so against the real game data host a full run cost thousands of requests, and
those count against the hosting plan (1,000,000 in 30 days; passed on 2026-12-31). So every machine serves a saved copy of the
published data itself (`.github/actions/game-data`, `scripts/check-core/data-mirror.mjs`), also in the daily smoke and the
Sunday run. The copy is kept between runs as the artifact `game-data-copy` (90 days). A run asks the real host for the
manifest, once per machine, and for the files a publish changed. The host down: the saved copy counts.

On your own machine, or in a cloud session, start it before a check run that builds the site:

```
node scripts/check-core/data-mirror.mjs fill --dir /tmp/game-data
node scripts/check-core/data-mirror.mjs serve --dir /tmp/game-data &
export UI_CHECK_DATA_BASE=http://localhost:8399
```

## On your own machine

```
node scripts/check-parallel/run.mjs lane reach
node scripts/check-parallel/run.mjs lane games-phone --home /tmp/lane --ports django=8220,socket=4220,web=5394
node --test "scripts/check-parallel/*.test.mjs"
```

Two lanes at the same time need a checkout each (`--repo`): a build holds its ports.
