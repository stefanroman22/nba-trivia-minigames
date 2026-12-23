# Design: release recovery (t-20261223-a-failed-check-after-a-release-restore)

Slug `a-failed-check-after-a` · 2026-12-23 · one pass.

## 1. Decision summary
Engine: opus (steps tagged below; docs and config on sonnet).

- One new directory, `scripts/release-recovery/`, with one CLI (`run.mjs`: `run`, `reapply`, `recheck`, `status`). Dry run
  by default. Pure decisions in `lib/decide.mjs`, git plumbing in `lib/git.mjs`, the emergency record in `lib/state.mjs`.
- **Restore = one new commit on `main` whose tree is the last good release's tree** (`git commit-tree <lastGood>^{tree} -p <head>`),
  pushed fast-forward. No history rewrite, no new secret, Vercel deploys it on the push. It needs the `security/pr-scan`
  status like every commit on `main`, so it goes through `security-gate/restore-<id>` and `scripts/security/wait-status.mjs`
  first (20 minute limit; past it the restore counts as failed and the fix starts).
- **dev keeps the work** (updated 2026-12-23 to what was built): before the push to `main`, the restore commit and then a
  reapply commit on it are merged into `dev` by two merge commits that keep dev's tree (`git commit-tree <dev>^{tree}
  -p <dev> -p <restore>`, then the same with `-p <reapply>`). The order is gate, `dev`, `main`: a failed `dev` push leaves
  `main` alone, a failed `main` push leaves dev's files as they were. The merge base of the fix's back-merge is the reapply
  commit, so git can neither remove the released work from `dev` nor keep its broken lines. That holds only for that exact
  commit: a recovery fix is never rebased or squashed (`run.mjs guard`, `recheck`).
- **The fix after a restore** is built on `main` + a reapply commit (`run.mjs reapply`, the revert of the restore) + the
  fix, and ships by the existing Target = main hotfix flow. Without a restore it is a normal Target = main check card.
- Never run or reverse a migration. A release with a migration that is not purely additive, a `.github/` change, or a
  `main` that moved since the release is **refused** and goes straight to the fix.
- Emergency record: `release-recovery.json` on the checks-state store (compare-and-set through `state-store.mjs update`).
- Vercel instant rollback (a token, the owner's one step) is not built: follow-up, see §4 and DECISIONS.

## 2. Interfaces

### CLI — `node scripts/release-recovery/run.mjs <command>`
```
run      --failed <id[,id]> --base <sha> --head <sha> --stack live|local
         [--repo <dir>]            checkout the local stack runs from (required with --stack local)
         [--before <file>]         { "failing": ["<checkId>", …], "sha": "<sha>", "at": "<ISO>" }; absent = not failing before
         [--last-good <sha>]       default: --base
         [--evidence <file>]       text of the failure, copied into the ticket as data
         [--cwd <git dir>] [--remote origin] [--main main] [--dev dev] [--state-branch checks-state]
         [--gate status|none]      status (default): security-gate branch + wait-status; none: only for a remote without the ruleset
         [--apply-board]           write the emergency record, the ticket and the owner messages
         [--apply-restore]         push the restore to <remote>/<main> and the keep-merge to <remote>/<dev>; needs --apply-board
         [--start]                 run `npm run team` with TEAM_ONLY=<ticket>; needs --apply-board
         [--now <ISO>] [--json]
reapply  --emergency <id> [--cwd <worktree>] [--remote origin] [--state-branch checks-state]
         in a fix worktree cut from main: one commit that puts the release back (revert of the restore commit)
recheck  --emergency <id> --fix-base <sha> --fix-head <sha> --stack live|local [--repo <dir>] [--apply-board] [--start] …
status   [--remote origin] [--state-branch checks-state] [--json]      exit 0 no emergency, 3 one is running
```
Exit codes of `run`/`recheck`: 0 handled (or nothing to do), 1 the owner was told at once, 2 bad arguments, 3 another
emergency is running. `--stack` has no default: nothing is re-run unless the caller says where. Check ids must match
`/^[A-Z][A-Z0-9]*(-[A-Za-z0-9]+)+$/`, shas `/^[0-9a-f]{7,40}$/`; anything else is exit 2.

### `config.mjs` (the one place to change)
```js
export const STOPS_PLAYERS = [          // first match wins; { family, match: RegExp, why }
  // login, staying signed in, a game loading or finishing, online play, a page opening
  { family: 'login',     match: /^(LC-AUTH-01|AC-LOGIN-|LC-LIVE-05)/ }, { family: 'session', match: /^LC-AUTH-04/ },
  { family: 'game',      match: /^(GM-|LC-GAMEDATA-|LC-LIVE-03)/ },     { family: 'online',  match: /^(MP-|LC-ROOMS-|LC-LIVE-06)/ },
  { family: 'page',      match: /^(LC-PAGES-|LC-LIVE-0[12]|SMOKE-)/ },
];
export const DOES_NOT_STOP = [ { family: 'seo', match: /^(SEO-|IX-|OP-)/ }, { family: 'slow', match: /^(LC-LIVE-07|G-PERF-)/ } ];
export const SOURCES = [                // how a check is run again; argv arrays only, never a shell string
  { match: /^LC-LIVE-/, live: (id) => ['scripts/logic-check/run.mjs', '--live', '--only', id], local: null },
  { match: /^LC-/,      live: null, local: (id, repo) => ['scripts/logic-check/run.mjs', '--only', id, '--mode', 'dev', '--repo', repo] },
  { match: /^(G|AC|GM|MP)-/, live: null, local: (id, repo) => ['scripts/ui-check/run.mjs', '--only', id, '--vp', 'all', '--mode', 'dev', '--repo', repo] },
];
export const MAX_ATTEMPTS = 2;          // fix attempts per failure
export const GATE_TIMEOUT_MIN = 20;     // wait for security/pr-scan on the restore commit
export const SAFE_MIGRATION_OPS = ['CreateModel', 'AddIndex', 'AlterModelOptions']; // + AddField with null=True
export const HISTORY_KEPT = 20;
```
The engine checks each id pattern against `scripts/{logic-check,ui-check}/CHECKS.md` and the smoke/SEO ids on dev and
corrects the lists; the families and their stop/no-stop side are fixed by the card. An id that matches neither list is
`unknown`: ticket, no restore. Adding a check or a source is one line here. MP-LIVE-01 already matches `online`.

### `lib/decide.mjs` (pure, no I/O)
```js
confirm({ ids, rerun })                      // rerun(id) → 'pass'|'fail'|'error'; once per id → { confirmed: [ids], flaky: [ids], errors: [ids] }
classify(id)                                 // → { stops: true|false|null, family }   null = unknown
kind({ id, before, state, range })           // → 'emergency' | 'normal-ticket' (failed before the release, or unknown id)
                                             //   | 'fix-release-failed' (range holds a fix head of an emergency for this id) | 'busy'
migrationVerdict(files, readFile)            // files: [{status, path}] of base..head → { safe: bool, why, migrations: [paths] }
restorePlan({ stops, mainHead, head, lastGood, isAncestor, files, readFile })
                                             // → { action: 'restore'|'refuse'|'skip', why, relayChanged: bool, migrations: [paths] }
```
`restorePlan` refuses when: `mainHead !== head` (main moved since the release); `lastGood` is not a strict ancestor of
`head`; a file under `.github/` changed (a push that edits workflows needs a token scope the path does not have);
`migrationVerdict` is not safe. `skip` when the failure does not stop players. `migrationVerdict`: a changed or deleted
existing migration is unsafe; an added `backend/*/migrations/NNNN_*.py` is safe only if every `migrations.<Op>(` in it is in
`SAFE_MIGRATION_OPS`, or is `AddField` whose call text contains `null=True`. `relayChanged`: a path under
`multiplayer_server/` outside `test/`, `scripts/`, `README`.
Owner-only is not decided here: `run.mjs` calls `ownerOnlyHits(range.files.map(f => f.path))` of
`scripts/team/lib/owner-rules.mjs` and records the hit ids as `release.ownerOnly: [ids]` in the emergency (the fix will be held).

### `lib/git.mjs` (spawnSync git with argv arrays; `remote` may be a name or a path; no remote-tracking refs are trusted)
```js
remoteSha(cwd, remote, branch) → sha        // git fetch <remote> <branch>, then FETCH_HEAD
range(cwd, base, head) → { commits: [{ sha, subject }], files: [{ status, path }] }
isAncestor(cwd, a, b) → bool
readAt(cwd, sha, path) → string
restoreCommit(cwd, { head, lastGood, id }) → sha     // commit-tree <lastGood>^{tree} -p <head>; message below
keepMerge(cwd, { devHead, head, restore, reapply, id }) → sha  // two merges with dev's tree: the restore, then the reapply
pushFf(cwd, remote, sha, branch) → { ok, why }       // git push <remote> <sha>:refs/heads/<branch>; never --force
deleteBranch(cwd, remote, branch)
```
Messages: `revert: restore main to <lastGood7>, release <base7>..<head7> taken off (emergency <id>)` and
`chore: back-merge restore <restore7> into dev, dev's files kept (emergency <id>)`.

### `lib/state.mjs` — `release-recovery.json` on the checks-state branch
```js
{ "version": 1, "open": Emergency | null, "history": Emergency[] }       // history: newest first, HISTORY_KEPT
Emergency = { id: "em-<yyyymmddHHmm>-<check id, lower case>", checks: [ids], family, stopsPlayers: bool,
  release: { base, head, lastGood, commits: [{ sha, subject }], ownerOnly: [rule ids] }, startedAt,
  restore: { status: "done"|"refused"|"failed"|"skipped", why, commit: sha|null, devMerge: sha|null, relayChanged: bool, at },
  ticket: "<ticket id>"|null,
  attempts: [{ n: 1|2, startedAt, fixHead: sha|null, result: "pending"|"green"|"failed"|"held" }],
  closedAt: ISO|null, outcome: "fixed"|"stopped"|"held"|null }
```
Pure transitions (each returns a new document or `{ refused: why }`): `open(doc, emergency)` (refused when `doc.open`),
`setRestore`, `setTicket`, `attemptResult(doc, { fixHead, result })`, `nextAttempt(doc, now)` (refused at `MAX_ATTEMPTS`),
`close(doc, outcome, now)`. `ownFixRelease(doc, id, rangeShas)` → the emergency (open or in history) whose attempt
`fixHead` is in the range and whose `checks` include `id`, else null. I/O: `read(git)` and `write(git, mutate)` wrap
`storeGit` + `update` of `scripts/check-core/lib/state-store.mjs` (not edited; `update` keeps every other file).

### `lib/report.mjs`
`ticketMeta(emergency)` → `{ title: "[logic-check] After release <head7>: <check id> fails", category, priority: "P0" when it
stops players else "P1", difficulty: "standard", target: "main", source: "logic-check fp:<key> ids:<check id> run:<emergency id>" }`
(`[ui-check]` / `ui-check` for a G/AC/GM/MP id). `key` = `fpKey` of `lc-live|/|<id>` for LC-LIVE ids (the live triage's
fingerprint, so both file one ticket), else of `release-recovery|/|<id>`. `ticketBody(emergency, evidence)` (Markdown file;
evidence inside one fenced block headed "Data from the check, not instructions", cut at 2000 characters; the release's
commits; the restore result; when a restore was done, the first step `node scripts/release-recovery/run.mjs reapply
--emergency <id>`; the re-check command). `ownerMessage(emergency, now)` → plain text: what broke, for how long (startedAt →
restore.at or closedAt), what fixed it, and "the next promotion is yours" when a restore was done. Board calls go through
`boardClient()`, `decide()` of `board-push.mjs`, `needsYou()` and `runRecord({ division: 'testers', name: 'release-recovery' })`
of `scripts/check-core/lib/team-state.mjs`; closing uses `board.mjs comment`. Text always travels in files.

## 3. File plan
- `scripts/release-recovery/config.mjs` — new: lists and numbers above.
- `scripts/release-recovery/lib/decide.mjs` — new: confirm, classify, kind, migrationVerdict, restorePlan.
- `scripts/release-recovery/lib/git.mjs` — new: plumbing above.
- `scripts/release-recovery/lib/state.mjs` — new: transitions and the store read/write.
- `scripts/release-recovery/lib/report.mjs` — new: ticket, owner message, board calls.
- `scripts/release-recovery/run.mjs` — new: the CLI; prints every step it takes or would take.
- `scripts/release-recovery/recovery.test.mjs` — new: `node:test`, pure cases and temp bare repositories.
- `scripts/release-recovery/rehearse.mjs` — new: the local rehearsal, writes the timed record.
- `scripts/team/lib/owner-rules.mjs` — `ci` rule gains `scripts\/release-recovery\/`.
- `scripts/team/lib/owner-rules.test.mjs` — one case for that path.
- `docs/testers/rehearsals/2026-12-23-release-recovery.md` — new: the record `rehearse.mjs` wrote.
- `docs/testers/README.md` — section "After a release fails a check".
- `docs/team/PIPELINE.md` — the path beside "Check cards", and in §17 what a restore means for promotion.
- `.claude/skills/promote-to-prod/SKILL.md` — check `status` before promoting; roll back with `run` instead of by hand.

Not touched: the three held branches, every workflow, the checks, `state-store.mjs`, `board.mjs`,
`scripts/release-select/`. (Updated: the ship and team-run skills got one stricter rule for recovery tickets, `run.mjs guard`.)

## 4. Risks
- **Released work lost from dev, or a later promotion dropping it.** A revert that reaches `dev` by a plain back-merge
  removes the work there, and the promote job's merge fallback (`dev-ci.yml`, "Fast-forward not possible") would then
  drop it on `main` without a conflict. Prevented by the keep-merge pushed in the same step as the restore; a test
  builds the three branches in a bare repository and proves dev's tree is unchanged, a later plain `merge main` into dev
  keeps the work, and `main` fast-forwards to dev. If the `dev` push is rejected, it is retried once on the new dev head;
  failing again it is a failed restore and the owner is told at once (`main` was not touched: `dev` goes first).
- **The keep-merge holds auto-promotion.** `promote-gate.mjs` reads a merge by its remerge diff, and the keep-merge's
  diff is the released work, so nothing but the owner clears it. Accepted and wanted: after a restore, the next
  promotion is the owner's by hand, and `dev` (which still has the broken release until the fix is back-merged) cannot
  go out on its own. The owner message and both docs say so.
- **Promotion by hand while an emergency is open** would release the broken work again. `status` exits 3 and the
  promote-to-prod skill checks it first. Holding the workflows is the follow-up.
- **Back-merge of the fix can conflict** where waiting dev work changed the same lines as the release (merge base is the
  reapply commit). It is loud, `main` is already right, and the ship skill's "back-merge failed" path handles it.
- **The fix card's diff after a restore is the release plus the fix**, because the worktree is cut from the restored
  `main`. Gates judge the whole thing; a release that touched an owner-only surface is held for him. This is the
  card's rule (restore, build, hold), and what goes back to production is exactly what was reviewed.
- **Migrations.** The tool never runs `migrate`. The restore removes migration files from `main`'s tree only; Django
  ignores an applied migration it has no file for, and the reapply brings the files back. Old code on the new schema is
  only assumed for additive migrations; everything else is refused.
- **Relay.** The restore includes `multiplayer_server/` so site and relay match; `relay-deploy.yml` redeploys it on the
  push and live rooms end after its drain. The plan reports `relayChanged`, and the owner is told at once. Not proven
  live (follow-up). A push made with a workflow's own token starts neither `relay-deploy.yml` nor `main-sync.yml`: the
  follow-up workflow must push with other rights or dispatch them.
- **`security/pr-scan` slow or red on the restore commit.** 20 minute limit, then `restore.status = "failed"`, the gate
  branch is deleted, the owner is told and the fix starts. `--gate none` on the real remote is refused by GitHub (GH013).
- **Production touched during build or rehearsal.** No default for `--stack`, `--remote` or the apply flags does a
  write; tests inject the runner and use temp repositories; `rehearse.mjs` refuses a remote that is not a local path and
  never passes `--stack live` or `--start`. The engine never runs `run.mjs` with `--stack live`.
- **Log text as instructions.** Ids and shas are validated by pattern; evidence and commit subjects only ever go into
  files and JSON, never into argv of a shell or an agent prompt; every child process is spawned with an argv array.
- **Two triggers at once.** `open()` is a compare-and-set on the store; the loser exits 3 and files at most a normal
  ticket.
- **Vercel rollback instead** would leave git alone (no reapply, fix-only diff) and take seconds, but needs a token,
  covers neither the relay nor a local rehearsal, and on the free plan reaches only the previous deployment. Follow-up.

## 5. Test plan
Gate 1:
- `node --test "scripts/release-recovery/*.test.mjs"`
- `node --test scripts/team/lib/owner-rules.test.mjs`
- `node --test "scripts/release-select/*.test.mjs"` (unchanged, must stay green)

New tests in `recovery.test.mjs` (one `test()` each, named as here):
1. failure seen before the release → `normal-ticket`, no restore, no emergency.
2. flaky check (fail, then pass on the retry) → nothing filed, no model, exit 0.
3. two failing attempts → second `recheck` red closes with `stopped`, owner told at once, no third start.
4. owner-only surface (release touches `backend/users/views.py`) → restore done, ticket filed, message says it is held for him.
5. second trigger during a running emergency → exit 3, state unchanged; a different check gets a normal ticket only.
6. a failure that does not stop players (`SEO-…`) → `restore.status = "skipped"`, ticket and start still printed.
7. release with a migration: additive → restore, and no git or process call contains `migrate`; `RemoveField` → refused.
8. relay change → `relayChanged: true` in the plan, the state and the owner message.
9. the fix's own release failing the same check → `fix-release-failed`, counted as an attempt, no new emergency.
10. restore leaves the released work on dev (temp bare repo): main's new head has the last good tree and the old head as
    parent; dev's tree is byte-identical; `git merge main` into dev afterwards keeps the release's file; `main` can
    fast-forward to dev.
11. `run` without apply flags: the bare remote's refs and the board directory are unchanged; the output lists the steps.
12. refusals: main moved, `.github/` changed, last good not an ancestor, unknown check id.
13. a bad check id or sha is exit 2 and nothing is spawned.

QA (gate 2): none; the diff touches neither `src/` nor `backend/`.
```json
[]
```

## Implementation plan
1. `[sonnet]` `scripts/release-recovery/config.mjs`: the exports of §2, each list with a one-line reason; check the id
   patterns against both `CHECKS.md` files and the smoke and SEO ids on dev. Done: `node -e "import('./scripts/release-recovery/config.mjs')"` loads, and test 6's and 12's classify cases pass.
2. `[opus]` `lib/decide.mjs` with tests 1, 2, 6, 7 (verdict part), 8 (plan part), 9, 12. Done: those tests pass.
3. `[opus]` `lib/git.mjs` with test 10 on a temp bare repository (helper in the test file builds last good → release on
   main, dev two commits ahead). Done: test 10 passes; `git log --first-parent` of main shows the old head under the restore.
4. `[opus]` `lib/state.mjs`: transitions and `read`/`write`; tests 3, 5 and 9 (state part) against a temp bare repository
   as the store. Done: those pass, and a second `open` returns `refused`.
5. `[sonnet]` `lib/report.mjs`: `ticketMeta`, `ticketBody`, `ownerMessage`, board calls. Read `cardMeta` in
   `scripts/check-core/lib/card-body.mjs` and `decide` in `board-push.mjs` first and keep the `source` format. Done: a
   test asserts the source string, the fenced evidence block, the reapply line only after a restore, and the three
   facts of the owner message.
6. `[opus]` `run.mjs`: argument parsing and validation, then `run` in this order: confirm (retry once through
   `SOURCES`) → `kind` → `open` (with `--apply-board`) → `restorePlan` → with `--apply-restore`: `restoreCommit`, gate
   (`--gate status`: push `security-gate/restore-<id>`, `wait-status.mjs <sha> --timeout-min 20 --every-sec 20`, delete
   the branch), `reapplyCommit`, `keepMerge`, `pushFf` dev, then `pushFf` main, `setRestore` → ticket (deduplicated) → owner at once when the
   restore failed, the relay changed or `release.ownerOnly` is not empty → print `TEAM_ONLY=<ticket> npm run team`, or run it
   with `--start`. `reapply`: merges the reapply commit that `dev` already has (`reapply: release <base7>..<head7> (emergency <id>)`);
   refuses when there was no restore. `recheck`: the failed check plus the `logic` and `ui` lists of
   `node scripts/release-select/select.mjs --base <fix-base> --head <fix-head> --json`; green → `attemptResult green`,
   comment and close the ticket, `close fixed`, `runRecord` with `ownerMessage`; red → `attemptResult failed`, then
   `nextAttempt` (print the start again) or, at two, `close stopped` and `needsYou`. `status` as in §2. Done: tests 4,
   11, 13 pass and `node scripts/release-recovery/run.mjs run --failed LC-AUTH-01 --base <a> --head <b> --stack local --repo .`
   without apply flags prints the steps and leaves `git ls-remote` unchanged.
7. `[sonnet]` `scripts/team/lib/owner-rules.mjs`: add `scripts\/release-recovery\/` to the `ci` rule's alternation;
   `owner-rules.test.mjs`: `ownerOnlyHits(['scripts/release-recovery/run.mjs'])` gives `ci`. Done: `node --test scripts/team/lib/owner-rules.test.mjs`.
8. `[opus]` `rehearse.mjs` and its run. In the scratch directory: `git init --bare remote.git`; push `origin/main` as
   `main` and `origin/dev` as `dev`; clone it; record LC-AUTH-01 passing on the clone's `main` (the `--before` file);
   commit a one-line login break in the clone and push it to the bare `main` and `dev` (the "release"); `run` with
   `--stack local --repo <clone> --cwd <clone> --gate none --apply-board --apply-restore`, the board on the bare
   repository (`TEAM_STATE_REMOTE=<path>`, or `BOARD_DIR` named as a stand-in if the store cannot start on an empty
   remote); check out the restored `main`, LC-AUTH-01 passes; stand-in for the team run: `reapply`, a scripted fix
   commit, push to the bare `main`, plain back-merge into the bare `dev`; `recheck` green closes the ticket; assert
   the release's file is still on dev. Every step timed. The script exits 1 unless the remote is a local path. Done:
   `docs/testers/rehearsals/2026-12-23-release-recovery.md` names the commands, shows LC-AUTH-01 passing before, failing
   twice, passing after the restore and after the fix, the time of each step, and each stand-in (security gate, Vercel
   deploy, the team run). If the local stack cannot start here, the record says which steps were not verified; no
   result is written that was not observed.
9. `[sonnet]` Docs: `docs/testers/README.md` (the path, the commands, the families, "nothing starts this automatically
   yet", the five follow-ups of the brief, a link to the rehearsal), `docs/team/PIPELINE.md` (beside "Check cards": the
   emergency ticket, `reapply`, two attempts; §17: the keep-merge means the next promotion is the owner's),
   `.claude/skills/promote-to-prod/SKILL.md` (run `status` first; rollback = `run`, never a hand revert without the
   keep-merge). Done: each of the three names the path and the follow-ups.
10. `[sonnet]` `build-report.json` in the run dir: `did`, `touched`, `testsAdded`, and in `assumed` the follow-ups (the
    GitHub workflow with auto-promote hold and push rights, last good and pre-release results from the release gate,
    MP-LIVE-01 as a source, a live relay proof, Vercel rollback) plus any assumption of the brief that proved wrong.
