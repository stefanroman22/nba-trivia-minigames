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
| Speed | 2 | the timing tests, alone on their machine with one worker, because anything beside them distorts them |

A free account may use 20 machines at a time, so there is room for one more lane.

## When

| | Runs |
|---|---|
| A push to `dev` | what the changes since the last passed run on `dev` can touch (`scripts/release-select`, `RELEASE_SELECTION.md`). Everything when that is unclear, or when the last full pass is unknown or older than 7 days |
| "Run workflow" | everything, unless "affected" is chosen. Before a release: run it on `dev` |
| A push to `ci-test/checks-parallel**` | the same as `dev`: to try a change of the workflow |

It files no ticket, posts nothing and blocks nothing. The Sunday run (`checks-weekly.yml`) and the release gate are separate.

## Results

- A failing check runs once more on its own. Passed then: listed as "failed once", and the run stays green. More than 8
  failing checks in a lane: something basic is broken, none runs again.
- A lane that crashed, ran out of time or lost a test counts as not checked, which is red.
- The digests and logs are kept for 7 days as `lane-<id>`. No screenshots: the repository is public.
- "Re-run failed jobs" repeats only the lanes that failed, then the summary.

## On your own machine

```
node scripts/check-parallel/run.mjs lane reach
node scripts/check-parallel/run.mjs lane games-phone --home /tmp/lane --ports django=8220,socket=4220,web=5394
node --test "scripts/check-parallel/*.test.mjs"
```

Two lanes at the same time need a checkout each (`--repo`): a build holds its ports.
