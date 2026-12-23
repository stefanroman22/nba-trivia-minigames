# Design: release gate (t-20261223-release-gate-no-release-goes-live)

Date 2026-12-23 · base dev@f4ab8ea · brief `.team/run/release-gate-no-release-goes/brief.md` · held for the owner
(`.github/`, the ship skill).

## As built (2026-12-23)
Where the build differs from the text below, this list is what is true.

- **Two workflow files.** The gate is `release-gate-run.yml` (`workflow_call` only, `contents: read`: plan, checks,
  verdict). `release-gate.yml` holds the triggers (`security-gate/**`, PRs to `main`) and posts the status. The run record
  and inbox item come from `gate-report` in `dev-ci.yml`. GitHub refuses a called workflow that asks for more than its
  caller grants, so one file with write jobs could not have been called read-only by the test run.
- **Selection.** `MP-CLIPPED-*` is out (no such check in CHECKS.md; only a selftest has the name), `AC-GOOGLE-02` is in, and
  an entry can have `gaps`: ids whose mere presence blocks (`GM-*-adapter`, a visible game the gate cannot play). The file
  exports six names, not seven. `run.mjs` reads the list in one place (`JOBS`).
- **`job` exits 1** when it blocks and the verdict job is red when the gate blocks, so a blocked run looks blocked.
- **Whole families.** For `EVERY`, each documented id must have a result; one that is missing blocks (a `<placeholder>`
  row is covered by its pattern only).
- **Time-outs.** `gate-<id>.json` is written after each checker and before the retries, always in a state that blocks, and
  uploaded with `always()`: a job that runs out of time still names what failed.
- **Skip.** `gate-skip` reads its run record back from the board and fails without it. In `gate-report` the status is
  required; the run record and the inbox item are best effort.
- **Inbox title** is `Release blocked: checks failed on <sha7>`, without a count: the board finds an open item by its title.
- **`main` ahead of `dev`.** The promotion stops when its merge commit would differ from the tested commit.
- **Guards.** `scripts/release-gate/*.test.mjs` runs in the `lint` job of `dev-ci.yml` (a need of `promote`) and in the
  pipeline's gate 1; `scripts/release-gate/` and `smoke-state.mjs` are owner-only (`gate` in `owner-rules.mjs`).
- **One check fixed.** `MP-RES-01` scanned the resumed screen while its notice was still up; it now waits for the notice to
  clear, and fails when it never does.
- **Vercel and ci-test pushes.** The ignored build step skips building every branch except `main` and `dev`, but each push
  still creates a deployment in both projects that counts against the daily limit. A commit with
  `"git": { "deploymentEnabled": false }` in `vercel.json` and `backend/vercel.json` avoids it; the CI proof used such commits.
- `node --test <directory>` does not work on Node 22: use `node --test scripts/release-gate/*.test.mjs`.

## 1. Decision summary
Engine: mixed (opus for the workflows, the runner and the CI proof; sonnet for the selection, docs and skills).

- One reusable workflow, `.github/workflows/release-gate.yml`, holds the gate. `dev-ci.yml` calls it between the
  security gate and `promote`; the other ways to `main` start the same file by a branch push or a PR. The card says
  "a reusable job in dev-ci.yml": read here as a reusable workflow that dev-ci.yml calls, as it already calls
  `security.yml`, because a job inside dev-ci.yml could not serve the ship flow or a PR to `main`.
- The gate checks out exactly the commit it is given, builds it in production mode on a local stack (sqlite, local
  relay, no secret) and runs that commit's own check scripts against it. The list is one file,
  `scripts/release-gate/lib/selection.mjs`; each entry of `GATE_JOBS` becomes one parallel job (a matrix).
- A failing check is run once more on its own. Twice failed = blocked. Passed on the retry = flaky, listed. Anything
  the gate cannot read (a job that did not report, a pattern that ran nothing, a selected check that was skipped) is
  blocked too: the gate fails closed.
- The result leaves the workflow three ways: the output `result` (dev-ci.yml's `promote` needs `pass`), the commit
  status `release-gate/functional` on the tested commit (the ship skill waits for it), and the job summary.
- Dry mode is a push to a branch `ci-test/release-gate**` and nothing else. The brief assumed a dry dispatch option
  as well; it is not built: every input on the promotion dispatch is one more way to run a real promotion by
  mistake, and it could not be proven here without dispatching. To test dev without promoting:
  `git push origin origin/dev:refs/heads/ci-test/release-gate-dev` (see "As built" for what that costs on Vercel).
- Serial after the security gate, not parallel to it: the security gate may auto-fix dev, so the commit to test is
  known only when it ends. The gate itself adds about 15 minutes; dispatch-to-push is the security gate's time plus
  that. The 25-minute target is reported against real runs, not promised.

## 2. Interfaces

**`scripts/release-gate/lib/selection.mjs`** (next to `scripts/smoke/lib/selection.mjs`)
```js
export const GATE_JOBS = [
  { id: 'login-profile', title: 'Login, signup, profile', logic: ['LC-AUTH-*', 'LC-SIGNUP-*', 'LC-PROFILE-*'],
    ui: ['AC-LOGIN-01', 'AC-LOGIN-02', 'AC-SIGNUP-02', 'AC-PROFILE-01', 'AC-GOOGLE-01'], suites: 'account', vp: 'phone-390,desktop-1366' },
  { id: 'games-phone', title: 'Every game, phone', logic: ['LC-GAMEDATA-*'], ui: ['GM-*-perfect'], suites: 'games', vp: 'phone-390' },
  { id: 'games-desktop', title: 'Every game, desktop', ui: ['GM-*-perfect'], suites: 'games', vp: 'desktop-1366' },
  { id: 'online-rooms', title: 'Online play: rooms, matchmaking, results', logic: ['LC-ROOMS-*'],
    ui: ['MP-MATCH-*', 'MP-ROOM-*', 'MP-RESULT-*', 'MP-PROP-*', 'MP-RES-*', 'MP-TIMEOUT-*', 'MP-CLIPPED-*'], suites: 'multiplayer', vp: 'pairA' },
  { id: 'online-games', title: 'Online play: every game', ui: ['MP-GAME-*'], suites: 'multiplayer', vp: 'pairA' },
];
export const EVERY = ['LC-AUTH-', 'LC-SIGNUP-', 'LC-PROFILE-', 'LC-GAMEDATA-', 'LC-ROOMS-', 'MP-']; // families run whole
export const GATE_PORTS = 'django=8230,socket=4230,web=5404';
export const RETRY_CAP = 5;            // more failing checks than this in one job: no retries, blocked
export const DEFAULT_TIMEOUT_MIN = 25; // per job; an entry may set timeoutMin
export const STATUS_CONTEXT = 'release-gate/functional';
```
Optional entry fields: `timeoutMin`; and for a job that is not a list of checks, `command` (a shell line run in the
checkout; exit 0 = pass, retried once like a check) and `postgres` (an image name: the matrix job starts it as a
service container on 5432 and exports `GATE_DATABASE_URL`; without it no service starts).

How the later tickets add to it, each in this one file:
- a check id or family (the Google sign-in LC and AC ids, a new MP edge case): add it to one job's `logic` or `ui`
  list. A family that must run whole also goes in `EVERY`; the coverage test then fails when a new id of that family
  in CHECKS.md is matched by no job or by two.
- `@slow` checks: nothing to do. The gate never passes `--skip-slow`; a job that needs longer sets `timeoutMin`.
- a whole extra job (the upgrade check): one new entry, `{ id: 'upgrade', title: …, command: 'node …', postgres:
  'postgres:16', timeoutMin: 10 }`. The matrix, the verdict's list of expected jobs and the summary all read
  `GATE_JOBS`; no workflow edit.

**`scripts/release-gate/run.mjs`**
- `matrix` → prints `{"include":[{id,title,timeoutMin,postgres}]}` (also to `$GITHUB_OUTPUT` as `matrix`).
- `job <id> [--ports …] [--home <dir>] [--out <file>]` → runs the entry on this checkout (`scripts/logic-check/run.mjs`
  and `scripts/ui-check/run.mjs` with `--ref . --mode prod --keep-stack --no-skip-blocked`, never `--skip-slow`),
  retries, stops the stack, writes `gate-<id>.json`. Exit 0 always when the file was written (the verdict decides);
  2 on bad arguments.
- `verdict --dir <dir> --sha <sha> [--mode release|test]` → reads every `gate-*.json`, writes the summary to
  `$GITHUB_STEP_SUMMARY`, `verdict.json`, and `result=pass|fail`, `description=…` to `$GITHUB_OUTPUT`. Exit 0.
- `report --verdict <file> --run-url <url> [--skipped --reason <text> --actor <login>]` → the run record
  (`testers` / `release-gate`: ok, failed or skipped) and, when blocked, one inbox item.

`gate-<id>.json`: `{ job, sha, minutes, infra: null | "<why>", checks: [{ id, vp, words, outcome }] }`,
`outcome` = `pass | flaky | fail`. `words` = the check's title from results.json, else its CHECKS.md row.

Inbox item (`needsYou`, kind `failed`, division `testers`, `key: "release-gate:<sha>"`): title `Release blocked:
<n> check(s) failed on <sha7>`, why = the failing checks in plain words, look = the run URL. One item per commit: an
open item with that key is reused.

**`.github/workflows/release-gate.yml`** — uses no `secrets.*`.
- `on.workflow_call`: inputs `sha` (string, required), `mode` (`release` | `test`, default `release`); outputs
  `result` (`pass` | `fail`), `description`.
- `on.push.branches: ["security-gate/**"]` (the ship skill's gate branch; tests `github.sha`).
- `on.pull_request.branches: [main]` (ui-fix's hotfix PR, both relay PRs, any PR by hand; tests the PR's head; not
  for head `dev`, the promotion PR).
- Jobs: `plan` (matrix) → `checks` (matrix, `fail-fast: false`, `contents: read`) → `verdict` (`!cancelled()`,
  `contents: read`) → `status` (`statuses: write`; posts `release-gate/functional`) and `report` (`contents: write`,
  branch team-state only). `status` and `report` run only when `mode == 'release'` and the ref is not `ci-test/**`;
  `report` only for a promotion (workflow_call), `status` not for a fork's PR.

**`.github/workflows/dev-ci.yml`**
- `on.push.branches: [dev, "ci-test/release-gate**"]`.
- New dispatch inputs: `skip_functional_gate` (boolean, default false), `skip_reason` (string).
- `functional-gate`: `needs: security-gate`, `uses: ./.github/workflows/release-gate.yml`, `sha:
  needs.security-gate.outputs.sha`, `mode: release`; runs on a dispatch when the security gate passed and the skip is
  off.
- `functional-gate-test`: the same workflow with `sha: github.sha`, `mode: test`, `permissions: contents: read`;
  runs only on a push to `ci-test/release-gate**`. The read-only ceiling is on the calling job, so no job under it can
  write whatever its own `if` says.
- `gate-skip`: runs only when `skip_functional_gate` is set. Fails unless `inputs.auto_sha == ''`, `github.actor ==
  github.repository_owner` and `skip_reason` has at least 10 characters; then writes the reason to the summary and
  the run record (`report --skipped`; `contents: write` for the branch team-state). Output `skipped=true`.
- `promote`: `needs` gains `functional-gate` and `gate-skip`; `if` becomes dispatch && security pass &&
  (`functional-gate.result == 'pass'` || `gate-skip.skipped == 'true'`). One of the two is always skipped, and a
  job with a skipped need is skipped itself, so the `if` starts with `!cancelled()` and then names every need's
  result (`needs.lint.result == 'success'`, `needs.security.result == 'success'`, the security gate's `pass`): the
  implicit "all needs succeeded" is gone and must be written out. On a non-fast-forward promotion it copies
  the gate's status to the merge commit, next to `security/pr-scan`. Its "drop the unapproved run" step also covers
  `release-gate.yml`.
- `promote-dry`: stand-in for `promote` on a ci-test push: `needs: functional-gate-test`, runs only when its result
  is `pass`, prints "the gate passed: a dispatch would promote here" and nothing else. `seo-pages` is skipped on
  ci-test branches.

**`scripts/security/wait-status.mjs`**: new option `--context <name>` (default `security/pr-scan`).

## 3. File plan
| File | Change |
|---|---|
| `scripts/release-gate/lib/selection.mjs` | new: the list above |
| `scripts/release-gate/lib/gate.mjs` | new: pure logic (pattern match, coverage, outcomes, verdict, summary, inbox item) |
| `scripts/release-gate/run.mjs` | new: `matrix`, `job`, `verdict`, `report` |
| `scripts/release-gate/gate.test.mjs`, `workflow.test.mjs` | new: `node --test` |
| `scripts/security/wait-status.mjs` | `--context` |
| `.github/workflows/release-gate.yml` | new |
| `.github/workflows/dev-ci.yml` | trigger, inputs, four jobs, `promote` condition |
| `.claude/skills/ship/SKILL.md` | Target = main step 6b waits for both statuses; Relay PR notes the PR check |
| `.claude/skills/ui-fix/SKILL.md` | step 6: the `Release gate` check blocks the merge like any other |
| `.claude/skills/promote-to-prod/SKILL.md` | the gate in the runbook, what a block looks like, the skip |
| `docs/testers/README.md`, `docs/DEPLOYMENT.md` | the gate, its table rows, how to test it |
| `auto-promote.yml`, `security.yml`, the checks, `src/`, `backend/`, `multiplayer_server/` | untouched |

## 4. Every way a commit reaches main
| Path | Gated how | In code? |
|---|---|---|
| Promotion by the owner (`dev-ci.yml` dispatch) | `promote` needs `functional-gate` = pass | yes |
| Automatic promotion (`auto-promote.yml`) | the same dispatch; it passes only `auto_sha`, and `gate-skip` refuses a skip with `auto_sha` set or a non-owner actor | yes |
| Ship skill, Target = main, direct push | the `security-gate/<slug>` push starts both gates; the skill waits for both statuses before `push origin HEAD:main` | by procedure (see below) |
| Ship skill, relay PR to main | the PR runs the gate as a check, relay included (local relay of that branch); the owner merges | shown, not enforced |
| `ui-fix` hotfix PR to main | the PR runs the gate; step 6 already waits for every check and fixes a red one | by procedure |
| `ui-fix` relay PR | as the ship skill's relay PR | shown, not enforced |
| A PR merged or a push made by hand | the PR check shows; a direct push shows nothing | no |

What cannot be gated in this diff, said plainly:
- Nothing in the repository stops a push to `main` whose commit has no green `release-gate/functional`. The ship and
  ui-fix flows obey a written step; a merge in the GitHub UI obeys nobody. Only main's ruleset can enforce it, the
  same way it enforces `security/pr-scan`. That is a repository setting for the owner: add `release-gate/functional`
  as a required status on `main`. The gate already posts the status on every commit it tests, and the promote job
  copies it to a merge commit, so the setting works the day it is switched on. With it on, `skip_functional_gate`
  also needs the ruleset's bypass; that is intended.
- A PR to `main` is tested at its head commit, as the security scan is. If `main` moved since, the merge result is
  not what was tested.
- The gate does not see production's settings, its Postgres, real Google sign-in, or the Railway relay as deployed.
  `logic-live.yml` after the deploy stays the check for those. Game data published without a commit
  (`publish-game-data.yml`) and a Vercel rollback do not pass through it.
- The gate runs the tested commit's own checks and selection. A commit that weakens a check weakens its own gate;
  that is caught by review (checks and `.github/` are read there), not by the gate.

## 5. Risks
| Risk | Prevention |
|---|---|
| A test run promotes, deploys or writes to the board | ci-test runs go through `functional-gate-test` only (read-only ceiling). `promote-pr`, `security-gate`, `promote` stay `workflow_dispatch`-only. `auto-promote.yml` listens to `branches: [dev]` and re-checks `origin/dev`. Vercel builds only main and dev (a push still creates a skipped deployment, see "As built"); `relay-deploy.yml` runs on main only. `workflow.test.mjs` asserts each of these in the files. Never dispatch `dev-ci.yml` to test. |
| The gate passes because nothing ran (`--pass-with-no-tests`) | every pattern of a job must have at least one result, every literal id a non-skipped result; else `infra` and blocked |
| A broken login fails 40 checks and the retries take an hour | `RETRY_CAP`: over 5 failing checks in a job, none is retried and the job is blocked. Stricter than the card, never weaker |
| An `MP-` family added later runs in no job | `EVERY` + the coverage test against both CHECKS.md files |
| A job crashes or times out | the verdict expects one file per `GATE_JOBS` entry; a missing one blocks and is named. The owner can re-run failed jobs |
| Runner flake blocks an automatic promotion | one inbox item per commit; "Re-run failed jobs" re-tests the same commit. Not auto-retried at job level: a second silent attempt would hide it |
| `online-*` jobs run long (MP-PROP-01 allows 420 s, MP-TIMEOUT-01 waits 3 × 30 s) | pre-split in two jobs; measured in step 11; a further split is one entry |
| The promotion PR leaves a second run waiting for approval | the drop step loops over `security.yml` and `release-gate.yml`; the gate skips head `dev` |
| Cloud sandbox: data hosts and cdn.nba.com are blocked (RETRO 2026-10-25 to 11-01) | local runs here prove the runner, the retry and the verdict on `login-profile` only. Games and online checks are proven on Actions. A local failure with `ERR_TUNNEL_CONNECTION_FAILED` is the sandbox: no fix round |
| `command` and `postgres` entries are unused until the upgrade ticket | unit-tested in `matrix` and `job` with a fake command; first real run is that ticket's, in this session |

## 6. Test plan
Gate 1: `node --test scripts/release-gate/` and `node --test scripts/smoke/smoke.test.mjs scripts/security/`
(wait-status changed). Lint as usual. No product code, so no Django or build run beyond the pipeline's own.

Gate 2 (browser QA): none. QA assertions stay `[]`: no page changes.

New tests the engine adds:
- `gate.test.mjs`: pattern matching; coverage of `EVERY` and of the five AC ids against the real CHECKS.md files
  (each id in exactly one job); outcomes (pass, flaky, fail, over the cap, pattern ran nothing, skipped literal id);
  verdict (all pass, one fail, a missing job, an `infra` job); summary names failing and flaky checks in words; inbox
  item key; `matrix` shape with a `command` + `postgres` entry.
- `workflow.test.mjs` (string checks, no YAML dependency): `release-gate.yml` has no `secrets.`; `auto-promote.yml`
  never mentions `skip_functional_gate`; `promote` needs `functional-gate`; `functional-gate-test` grants only
  `contents: read`; `promote-pr` and `promote` are dispatch-only; the ci-test trigger is `ci-test/release-gate**`.

CI proof (step 11), read with `gh api`, links and minutes into `build-report.json`:
1. `ci-test/release-gate-healthy` = the task branch: every selected check passes, `promote-dry` runs.
2. `ci-test/release-gate-login` = it plus one throwaway commit that breaks login: `AC-LOGIN-01` named in the
   summary, `promote-dry` and `promote` not started.
3. `ci-test/release-gate-relay` = it plus one throwaway commit that breaks the relay's match result:
   `MP-RESULT-01` named, `promote-dry` and `promote` not started.
What these cannot show: the real `promote` job (dispatch-only, so skipped in every test run; `promote-dry` carries
the same gate condition), the status and inbox writes (no write permission in a test run; covered by unit tests and
a dry `report`), and the skip. Those are reported as not verified on GitHub, with the reason.

## Implementation plan
1. `[sonnet]` `scripts/release-gate/lib/selection.mjs` as in §2. Done: the file exports the seven names; no check id
   is invented (each literal id exists in a CHECKS.md).
2. `[opus]` `scripts/release-gate/lib/gate.mjs` + `gate.test.mjs`: `matches`, `coverage`, `outcomes` (first pass +
   retries → pass/flaky/fail, `RETRY_CAP`, the ran-nothing and skipped rules), `verdict`, `summaryMarkdown`,
   `inboxItem`, `matrix`. Reuse `checkOutcomes` from `scripts/smoke/lib/smoke-state.mjs` for reading results.json.
   Done: `node --test scripts/release-gate/gate.test.mjs` passes, the coverage test included.
3. `[opus]` `scripts/release-gate/run.mjs`: `matrix`, `job`, `verdict`, `report` as in §2. `job` runs logic first
   (it brings the stack up), then ui, then one `--only <id>` invocation per failing check with the job's `--vp`, then
   `--stop`; home `<uicHome>/release-gate/<id>`; console shows check ids only (public logs). `report` uses `runRecord`
   and `needsYou` from `scripts/check-core/lib/team-state.mjs`. Done: `run.mjs matrix` prints five entries;
   `run.mjs job login-profile` on this machine writes `gate-login-profile.json` with every check `pass`;
   `run.mjs verdict` on it prints `result=fail` naming the four missing jobs.
4. `[sonnet]` Prove the retry locally: break the login form in the worktree (uncommitted), run `job login-profile`,
   see `AC-LOGIN-01` `fail` after one retry; restore the file (`git diff` empty for `src/`). Done: both outcomes
   quoted in the build report.
5. `[sonnet]` `scripts/security/wait-status.mjs --context`. Done: default unchanged; its test (or a new one beside
   it) covers the option.
6. `[opus]` `.github/workflows/release-gate.yml` as in §2. Install steps copied from `smoke-daily.yml`, with the
   requirements read from the checkout itself; `actions/checkout` at the tested sha with `persist-credentials: false`
   in `checks`; each matrix job uploads `gate-<id>.json` and the digests (7 days, no screenshots); `verdict`
   downloads them. Done: `workflow.test.mjs` assertions for this file pass.
7. `[opus]` `.github/workflows/dev-ci.yml` as in §2, the header comment updated. Done: `workflow.test.mjs` passes;
   a read of the file shows no job that can push on a `push` event.
8. `[sonnet]` `workflow.test.mjs` completed for both files and `auto-promote.yml`. Done: `node --test
   scripts/release-gate/` passes.
9. `[sonnet]` Skills. `ship`: Target = main step 6b, after the security wait: `node scripts/security/wait-status.mjs
   <SHA> --context release-gate/functional --timeout-min 40`; exit 1 → delete the gate branch, `SHIP-FAIL release
   gate: <its description>`; exit 3 → `SHIP-FAIL release gate timed out`; step 7's "main moved" repeat re-runs it;
   [CLOUD] fallback `gh api repos/…/commits/<SHA>/statuses`. Relay PR: one line, the PR shows the gate. `ui-fix` step
   6: one sentence. `promote-to-prod`: the gate, a blocked run, the skip (owner only, reason required). Done: each
   skill names `release-gate/functional` or the `Release gate` check; no other step changed.
10. `[sonnet]` `docs/testers/README.md` (a "Release gate" section: what runs, when, the retry and flaky rule, how to
    test it with `git push origin <sha>:refs/heads/ci-test/release-gate-<name>`, table rows for the run record and
    the inbox item) and `docs/DEPLOYMENT.md` (the promotion sequence with the gate, the skip, the ruleset setting as
    an owner action). Done: both name the selection file and §4's limits.
11. `[opus]` CI proof as in §6: push the three `ci-test/release-gate-*` branches, read the runs with `gh api`,
    record links, per-job minutes and the total; if a job passes 15 minutes, split its entry and run again. Delete
    the three branches afterwards (the runs stay). Never dispatch `dev-ci.yml`. Done: the three Done-when lines of
    the brief are answered with links, or reported as not verified with the reason.
