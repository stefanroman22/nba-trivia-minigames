# Which checks a release runs

`scripts/release-select/select.mjs` reads what a release changes and prints the checks it has to run, each with its
reason. A small, isolated release runs the checks its changes can affect. A big or unclear one runs everything, and so
does anything the script cannot work out. Numbers and lists, each with its reason: `scripts/release-select/config.mjs`.

The checks side by side use it on every push to `dev` (`PARALLEL_CHECKS.md`). **The release gate does not yet**: it is still on `review/release-gate-no-release-goes`; "Using it
in a gate job" below is the contract for when that is on `dev`. The Sunday run is not touched: it stays complete.

## Use

```
node scripts/release-select/select.mjs --base origin/main --head origin/dev --last-full last-full.json --out selection.json
node scripts/release-select/select.mjs --base origin/main --head <hotfix branch> --last-full last-full.json
node scripts/release-select/select.mjs holes --selection selection.json --failed AC-PROFILE-01,LC-AUTH-01
node --test "scripts/release-select/*.test.mjs"
```

- **Hotfix**: the same command with the hotfix branch as `--head`. The branch is cut from `main`, so the range is the fix.
- **After a release**: use the `selection.json` made before it. Afterwards `main..candidate` is empty, which is a full run.
- `--last-full`: `{ "result": "pass", "at": "2026-12-20T05:57:40Z" }`, the last complete run on this line. Without the
  file, or with a failed or older one, the run is full. `checks-parallel.yml` keeps it as the artifact `checks-passed-full`.
- Check out the candidate with its whole history (`fetch-depth: 0`). A shallow clone is a full run, and so is a checkout
  whose game list or `CHECKS.md` differs from the candidate's.
- A flag with an empty or blank value (an unset shell variable: `--head "$SHA"`) is a full run, never the default range.
- The exit code is 0 whatever is chosen (1 only when `--out` cannot be written). The last line is the summary, also added
  to `$GITHUB_STEP_SUMMARY`: `release-select: small|full — why — left out: …`.

## What decides

1. **Always**: log in and stay signed in, one game to the end, one private-room match, every page opens (`ALWAYS`).
2. **Everything**, when a changed file has no clear mapping, was removed or renamed, or is shared (`SHARED`) or used by
   something shared; more than 4 services; more than 10 commits; the last full run failed, is unknown or is older than 7 days.
   The checkers' own files (`scripts/ui-check`, `logic-check`, `check-core`, `smoke`, this directory) are a full run too.
3. **Only the always-run set** for documentation, agent and pipeline files (`NO_CHECKS`).
4. Otherwise the services the files reach. In `src/` the imports are followed up to the pages and games that use the file.
   A backend file maps by its URLs (`API`). The relay is rooms, matchmaking and every online game. The checks come from
   the `services` column of the two `CHECKS.md` files, plus those that look at a service (`ALSO`) or a page
   (`ROUTE_CHECKS`) without its tag: the home page brings the daily streak checks and the username check.

In `multiplayer_server/` only `src/`, `test/` and `scripts/` are mapped. The socket protocol (`src/index.js`), the sign-in
(`src/identity.js`) and everything that decides how it is built (`Procfile`, `.railwayignore`) are a full run.

`/credits` is the one public page no check opens, so neither a small nor a full run would notice it broken.

Backend test files have no mapping, so a backend change that comes with its test is a full run.
`src/styles/FanFavorites.css` is a full run: the answer review, which every page can open, imports it directly.

## Output (`--json`, `--out`)

| Field | |
|---|---|
| `version` | 1 |
| `mode` | `small` or `full` |
| `base`, `head`, `commits` | the range |
| `reasons` | `[{ code, text, file? }]`, at least one |
| `services` | the services reached |
| `checks` | `[{ id, kind: logic\|ui, why }]` |
| `logic`, `ui` | the same ids as lists for the checkers' `--only` (`*` within an id). Never empty |
| `leftOut` | the ids not chosen; `[]` when full |
| `summary` | the one line |

A full selection lists whole families (`LC-*`, `GM-*`, …), which include the live-only and self-test rows: a caller with
its own full list runs that list.

### Using it in a gate job

`narrow(job.logic, selection, universeOf())` from `scripts/release-select/lib/select.mjs` returns the ids both lists name
(the same for `job.ui`). A full selection returns the job's list as it is. For the held gate:

- The narrowed list replaces `const JOBS = GATE_JOBS` in `scripts/release-gate/run.mjs`, the same for `matrix`, `job` and
  `verdict`. Drop a job with nothing left; keep a job that has a `command`.
- Add `LC-PAGES-01` to a gate job: today none has it, so "every page opens" would not run.
- The gate can only run what its jobs list. A chosen check that is in no job (for Wordle: `GM-SHELL-01`,
  `GM-LATENCY-wordle`, `GM-streak-*`) needs the after-release checks or a job of its own.

## A hole in the mapping

A check that was left out before a release and fails after it is a hole. `holes` names each one (exit 1). **Fix the
mapping in the same ticket as the failure**: add the missing link in `config.mjs` and a case in `select.test.mjs`.

Two kinds of failed id are named apart, because the mapping is not at fault:

- **Never runs before a release**: the live-site suite (`LC-LIVE-*`), the checkers' self-tests, a game's stand-in row. The
  failure still needs its own ticket. Exit 0 when there is nothing else.
- **Unknown**: in neither `CHECKS.md`, so probably misspelled. Exit 2 when there is no hole.

## How long it takes (estimates)

**The always-run set: 6 minutes or less, install included.** It has not been timed as a set. The estimate adds up
recorded GitHub steps that each contain more than is needed:

| Step | Recorded | Source |
|---|---|---|
| Build, start, all 11 games on one viewport | 1 min 50 s | gate test run 51364580100, "Every game, desktop" |
| Build, start, every login, signup and profile check | 2 min 11 s | same run, "Login, signup, profile" |
| One private-room match | about 57 s | same run, "Online play: every game": 9 min 33 s for 10 games |
| Install | up to 59 s | same run |

That is just under 6 minutes with the build counted twice, which leaves room for `LC-PAGES-01`, `LC-ROOMS-07` and
`LC-ROOMS-08`. As a cross-check, the daily smoke step (run 51335236193) took 5 min 06 s for 10 logic checks, every game on two
viewports, login, profile and a match. Only `LC-AUTH-04` and `MP-GAME-series-winner` are not in it.

**The full gate: about 11 minutes** (89 checks, jobs of 3 to 11 minutes in parallel, run 51364580100). A small release
with only the always-run set saves about 5 minutes. The gain is time, not money: the runners are free.

## Replay: the last 10 releases

Made on 2026-12-23. A release is the step between the commits of two successive successful "Dev CI and Promote" runs
started by `workflow_dispatch` (11 commits, 10 steps); a hotfix pushed to `main` in between falls inside a step. Each is replayed with
a last full run that passed the day before, and with today's `CHECKS.md`. "All" is every family of both catalogues.

The replay called `select()` from `lib/select.mjs` directly, with each range's changed files, commit count and the tree of its
last commit. The command itself cannot replay old ranges from a newer checkout: when the game list or a `CHECKS.md` differs from
the candidate's it answers with a full run. Repeated after the review fixes of the same day: same results.

| # | Range | Commits | Files | Result | Why (first reasons) | Checks | Time saved (estimate) | Regression ticket |
|---|---|---|---|---|---|---|---|---|
| 1 | `b30b8bbb..a03aee9c` | 1 | 3 | full | the game page and `GameUtils.tsx` | all | 0 | none |
| 2 | `a03aee9c..4d357252` | 1 | 2 | full | `FanFavorites.css` is also used by the answer review | all | 0 | none |
| 3 | `4d357252..875670c5` | 1 | 11 | full | `MiniGame.tsx`, `RenderGame.tsx`; 6 services | all | 0 | none |
| 4 | `875670c5..9680e307` | 1 | 8 | full | `models.py`; `awarding.py`, `views.py` serve several areas | all | 0 | none |
| 5 | `9680e307..9c4c06e7` | 1 | 7 | full | `MiniGame.tsx`; 17 services | all | 0 | none (A, B followed it) |
| 6 | `9c4c06e7..c6aa97b6` | 1 | 3 | full | the UI checker changed | all | 0 | none |
| 7 | `c6aa97b6..f13cf042` | 1 | 2 | full | the UI checker changed | all | 0 | none |
| 8 | `f13cf042..1bddb9d6` | 1 | 1 | **small** | only `docs/team/RETRO.md` | the 8 always-run checks | about 5 min | none (C, D followed it) |
| 9 | `1bddb9d6..6a4dbbd2` | 20 | 69 | full | 20 commits; workflow, dependencies, migration | all | 0 | none |
| 10 | `6a4dbbd2..8099a09b` | 3 | 29 | full | `MiniGame.tsx`, `ui.css`; 10 services | all | 0 | none |

A ticket counts as a release's regression only when its cause is in that release's diff. **None does, so this replay
shows no missed regression, and it does not prove the mapping catches one either.** Four tickets were filed from check
failures in the period. All four are faults in the checks, set off by app behaviour older than the first range:

| | Ticket | Checks | Cause |
|---|---|---|---|
| A | `t-20261213-check-bug-gm-wordle-daily-lock-gm` | `GM-wordle-daily-lock`, `GM-contexto-daily-lock` | countdown format of `d2a89b98` (2026-12-07) |
| B | `t-20261213-check-bug-gm-wordle-share-gm-contexto` | `GM-wordle-share`, `GM-contexto-share` | the button's hover lift, in `Button.tsx` before `b30b8bbb` |
| C | `t-20261216-check-bug-gm-contexto-perfect-gm` | `GM-contexto-*`, `GM-who-are-ya-*` | name lookup of `a96c28fa`, before `b30b8bbb` |
| D | `t-20261220-check-bug-g-a11y-01-g-a11y-01-runs-axe` | `G-A11Y-01` | the leaderboard's fade-in, in `Leaderboard.tsx` before `b30b8bbb` |

The checks of C and D were left out of release 8. That release changed one documentation file, so it cannot have caused them.
