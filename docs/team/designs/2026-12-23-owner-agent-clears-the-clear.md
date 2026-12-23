# Design — Owner agent clears the clear cases itself, security fixes included

Card `t-20261222-owner-agent-clears-the-clear-cases` · slug `owner-agent-clears-the-clear` · 2026-12-23 · one pass.

> **Changed after code review 1 (2026-12-23).** `docs/team/PIPELINE.md` §17 and the code are the current rules; where
> §3 to §8 below differ, they win. Only class 1 promotes (J1 reversed). Class 2 allows the flag and the publisher id
> only in known forms. A lockfile may not bring a package the advisory does not name or a new install script, or go back.
> Class 3 may only move an existing schedule and never touches `security.yml`, `auto-promote.yml` or `dev-ci.yml`.
> Class 6 needs the decision `approved` (J5 reversed) and the same file text before and after. An advisory counts for
> 30 days, and the modules that publish or curate question data are never cleared. Replay 24 therefore holds on its
> lockfile, which brings 22 packages its advisory does not name; the rest of it clears.

## 1. Decision summary

Engine: mixed (opus for the gate logic, sonnet for fixtures and docs).

- The hold stays by path. What changes: a path hit can be **cleared by a class**, and a class is a pure function of
  the diff plus one record the gate trusts, the private advisory. No class reads the agent's verdict, the ticket text, the run
  directory or the build report. The agent's `approve` is still required on top; a class never replaces it.
- Three script classes clear an owner surface for the agent: `security-fix` (class 1), `ads-off` (class 2),
  `inert-workflow` (class 3), plus `fixture-mute` for false positives. Class 6 (`same-as-approved`) clears for the
  owner, on `dev` only. Classes 4 and 5 open **no** path through an owner surface: they are review rules, bounded by
  the script (class 5 is refused as soon as the diff has any owner hit).
- The trusted record for class 1 is the **private draft security advisory** (format of
  `origin/review/security-findings-details-in`). The gate trusts that record and reads it itself; it never reads `.team/run/<slug>/advisory.md`.
  A card with no readable advisory (every ticket in the old public format) is held, as today.
- `promotable()` never trusts a trailer for an owner surface: it **re-proves the class from the commit's own diff**
  (and, for class 1, from the advisory named in a `Security-Advisory:` trailer). No proof, no promotion.
- Seven surfaces can never be cleared by a class: legal, auth, migration, relay, timing, the gate itself, question
  data. A new content hit `ads-on` holds any diff that sets the ads flag or writes a publisher id, on any path.
- Unprovable means held. Every default in the new code is a hold.

## 2. Threat model (what each rule is for)

A wrong, careless or prompt-injected ticket or agent can: write any file in the worktree and the run directory, write
any verdict, type any commit trailer, and write the public board (`team-state`). It cannot
change a commit already on `origin/main`, or change the diff after the gate hashed it (patch id). The gate trusts the
advisory record.

| Attempt | Stopped by |
|---|---|
| Ticket claims "security fix" to bump a dependency or edit a workflow | class 1 needs a readable draft advisory that names that exact file; the ticket only selects which real advisory is read |
| Advisory text copied into the run directory and edited | the gate calls `readAdvisory` itself with the read-only token |
| Lockfile "update" that pulls a tarball from elsewhere or jumps a major | `depsWithinMajor`: registry.npmjs.org + sha512 only, direct dependencies keep their major, a new top-level package must be named in the advisory |
| Advisory names an auth file, a migration, the relay, the gate | never-clearable surfaces are checked before any class |
| "Ads" card hardcodes a publisher id or sets the flag in a script, workflow or env file | `ads-on` content hit on every added line of every file, class or no class |
| Workflow "comment fix" that adds a step to leak a secret already in the job | class 3 allows comment and cron lines only; class 1 on a workflow allows only sha pins and narrower permissions; any `run:`, `env:`, `with:`, `secrets.` line is a hold |
| Muting a real finding in `.security/ignore.json` | `.security/` joins the gate surface; only an appended entry whose fingerprint a draft advisory lists as a secret in a test-fixture path is cleared |
| Forged `Owner-Review: agent` trailer with a class | `promotable()` recomputes the class; the trailer carries no class |
| "He already approved this" with new content slipped in | class 6 compares the owner-only files line by line with `origin/review/<slug>`; one extra line is a hold; class 6 never promotes |
| Editing the rules in the same card | gate files, the new modules, `patch-id.mjs`, `CLAUDE.md`, the owner skills stay on the `gate` surface, never clearable |

Residual, accepted and written into §17: (a) a ticket can cite any open draft advisory, so a class 1 clear is bounded
by the files that advisory names, not by the ticket; (b) a Claude-review finding's file name is model output, so a
finding provoked by repository text can name a file; the never list, the workflow rule and the reviews bound it;
(c) the board is writable by whoever can push, so class 6 is worth `dev` only, exactly like the owner's approval today.

## 3. Interfaces

### `scripts/team/lib/owner-rules.mjs` (edited)
`OWNER_ONLY` ids after the change (paths held today stay held; three paths are added):
- `legal`: as today, except `src/components/PrivacySettingsButton.tsx` moves to `ads` (`PrivacySettings(?!Button\.tsx$)`).
- `ads`: as today plus `src/components/PrivacySettingsButton.tsx`.
- `auth`, `migration`, `relay`, `game-data`, `timing`: unchanged.
- `ci` is split in three:
  - `gate` ("the pipeline's own rules"): `scripts/security/`, `.security/` (new), `.gitleaks.toml`,
    `.claude/settings.json`, `.claude/team/config.json`, `.claude/agents/(stefan|code-reviewer).md`,
    `.claude/skills/(owner-review|owner-direction|owner-feedback|ship|team-run|team-report)/`,
    `docs/team/OWNER_PROFILE.md`, `scripts/team/(lib/(owner-rules|clear-classes|diff-read|finding-scope|patch-id|touched|state)|promote-gate|owner-gate|hold|intake).mjs`
    (`clear-classes`, `diff-read`, `finding-scope`, `patch-id` are new on the list), `scripts/lib/(team-config|board-store|board-model).mjs`,
    `scripts/(board|notify).mjs`, `scripts/check-core/lib/state-store.mjs`, `CLAUDE.md`.
  - `deps` ("dependency pins"): `^package-lock\.json$`, `^backend/requirements[^/]*\.txt$`.
  - `ci` ("CI or deploys"): `.github/`, `infra/`, `moderation_service/`, `(backend/)?vercel.json`, `next.config.*`.
- `export const NEVER_CLEARED = ["legal", "auth", "migration", "relay", "timing", "gate"]` (plus data files of `game-data`, see `classClears`).
- `export function contentHits(changes)` → `[{ id: "ads-on", why: "switches ads on or sets a publisher id", files }]`:
  an added line matching `/NEXT_PUBLIC_ADS_ENABLED\s*[=:]|NEXT_PUBLIC_ADSENSE_PUB_ID\s*[=:]|ca-pub-\d{6,}/` in a file
  that is not `docs/`, `*.md`, `scripts/test-*.mjs`, `scripts/**/*.test.mjs` or `scripts/ui-check/`. Never clearable.
- `readVerdict()` additionally returns `untested: string[]` (class 5; default `[]`).
- `decide({ files, verdict, round, maxRounds, ownerDecision, changes = null, scope = null, approved = null, offered = "", checkCard = false })`
  → today's shape plus `classes: Array<{ file, class }>` and `advisories: string[]`. Order of checks for a verdict `approve`:
  1. `contentHits(changes)` non-empty → hold.
  2. `v.untested.length` and (`hits.length` or `checkCard` or `v.checked.length < 3`) → hold
     (`why`: "not tested here and it touches … / is a check card / fewer than 3 proven screens").
  3. no hits → ship, trailer `agent` (today's line).
  4. `changes === null` → hold (today's line: an old caller clears nothing).
  5. `approved` given: `sameAsApproved({ approved, now: changes, offered })` covers every owner-only file → ship,
     trailer `owner`, `promotable: false`, `why: "the change Stefan approved, rebased"`.
  6. `classClears({ hits, changes, scope })` leaves nothing held → ship, trailer `agent`, `promotable: true`,
     `classes`, `advisories: scope?.ids ?? []`. Otherwise hold, `why` = "ready, but it changes <why of the held hits>"
     with the first proof failure appended (`: package-lock.json: react 19 → 20 changes its major`).
  A mix (some files by class 6, some by a class) is a hold: one rule clears the whole card or none does.
- `promotable(commits, { mode })`: a commit with owner hits is no longer always blocking. It passes when
  `clearedBy(c) === "agent"`, `c.changes` is present, `contentHits(c.changes)` is empty and
  `classClears({ hits, changes: c.changes, scope: c.scope ?? null })` leaves nothing held. An `owner` trailer on an
  owner surface blocks as today. Commits without owner hits: unchanged, plus the `contentHits` check when `c.changes` is given.

### `scripts/team/lib/clear-classes.mjs` (new, pure, no imports beyond `owner-rules.mjs` constants)
```js
/** @typedef {{ path: string, before: string|null, after: string|null, added: string[], removed: string[] }} FileChange  (-U0 lines, no +/- prefix; before/after null when absent or over 4 MiB) */
/** @typedef {{ ids: string[], files: string[], secretFiles: Record<string,string>, text: string }} FindingScope */
export const CLEAR_CLASSES = [
  { id: "security-fix",   n: 1, promote: true },
  { id: "ads-off",        n: 2, promote: true },
  { id: "inert-workflow", n: 3, promote: true },
  { id: "fixture-mute",   n: 1, promote: true },
];
export const FIXTURE_RE = /(^|\/)(tests?|__tests__|fixtures)\/|\.test\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|^scripts\/test-[^/]+\.mjs$/;
export function namedFiles(advisoryText)            // → { files: string[], secretFiles: { [fp]: file } }
export function depsWithinMajor(change, scope)      // → { ok: boolean, why: string }
export function adsOff(changes)                     // → { ok, why }
export function inertWorkflow(change)               // → { ok, why }   comment / cron lines only
export function narrowedWorkflow(change)            // → { ok, why }   sha pins and narrower permissions only
export function fixtureMute(change, scope)          // → { ok, why }
export function classClears({ hits, changes, scope }) // → { cleared: [{ surface, file, class }], held: [{ surface, file, why }] }
export function sameAsApproved({ approved, now, offered }) // → { ok, files: [{ file, how: "same"|"renumbered"|"offered-row" }], why }
```
Rules, exactly:
- `namedFiles`: lines under a `### Affected files` heading matching
  ``/^- `([^`]+)` — .* \[(?:critical|high|medium|low), confidence \d+, fp ([0-9a-f]{16})\]$/``; the path is group 1
  with a trailing `:<digits>` removed; a path with `..`, a leading `/` or `(repo)` is dropped. A line under a group
  whose heading starts `Leaked secrets` also fills `secretFiles[fp] = file`. This is the format
  `weeklyAdvisories()` and `groupSection` write on `review/security-findings-details-in` (report.mjs line 73).
- `classClears`, per owner-only file (first match decides):
  1. surface in `NEVER_CLEARED` → held, except `.security/ignore.json` → `fixtureMute`.
  2. `deps` → cleared as `security-fix` iff `scope?.files.includes(path)` and `depsWithinMajor(change, scope).ok`.
  3. `ci`: only `^\.github/workflows/[^/]+\.ya?ml$` with `before !== null` (an existing workflow) can clear:
     `inertWorkflow` → `inert-workflow`; else `scope?.files.includes(path)` and `narrowedWorkflow` → `security-fix`. Everything else under `ci` → held.
  4. `game-data` → cleared as `security-fix` iff the path ends `.py` and `scope?.files.includes(path)`. Any other file there (question data) → held.
  5. `ads` → cleared as `ads-off` iff the path is one of `src/configurations/ads.ts`, `src/components/ads/**`,
     `src/components/Ads*.tsx`, `src/components/PrivacySettingsButton.tsx` and `adsOff(changes).ok`.
     `src/app/ads.txt/**` and `src/app/layout.tsx` → held (publisher id, site-wide tag).
  6. a change with `before`/`after` null where a rule needs content → held ("too large to prove").
- `depsWithinMajor`:
  - `package-lock.json`: parse `before` and `after`. Direct = keys of `packages[""]` `dependencies`, `devDependencies`,
    `optionalDependencies`, `peerDependencies`. For every direct name: the range in `packages[""]` and the version at
    `node_modules/<name>` keep their first numeric component; a direct name absent before must appear in `scope.text`
    as a whole word. For every entry of `packages` that is new or whose `version` changed (direct or transitive) and
    is not `link: true`: `resolved` starts with `https://registry.npmjs.org/` and `integrity` starts with `sha512-`.
    `lockfileVersion` unchanged. Unparseable → not ok. (Replay: item 24 changes 63 transitive majors and no direct
    one; item 37 changes six versions, none a major: both pass. Measured with a throwaway script on the real commits.)
  - `requirements*.txt`: every added line matches `/^[A-Za-z0-9_.-]+(\[[a-z,]+\])?(==|>=|~=)\d+(\.\d+)*\s*(#.*)?$/`
    (no URL, no option line, no `-e`, no `@`); a name present before keeps its major; a name absent before must
    appear in `scope.text` as a whole word. A removed line without an added line for the same name → not ok.
- `adsOff` (over every file of the diff): (1) `src/configurations/ads.ts` `after` holds exactly one line
  `export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";` and exactly one
  `export const ADSENSE_PUB_ID = process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? "";` and no other `ADS_ENABLED =` /
  `ADSENSE_PUB_ID =` (when `ads.ts` is not in the diff this rule is met);
  (2) in every changed file whose `before` and `after` were read, the count of the token `ADS_ENABLED` in `after` is not below the count in
  `before`; (3) `src/components/ads/AdSlot.tsx`, when changed, still holds the line
  `if (!ADS_ENABLED || !ADSENSE_PUB_ID) return null;`; (4) no added line outside `src/configurations/ads.ts`
  contains `googlesyndication`, `doubleclick`, `googleadservices`, `googletagservices` or `fundingchoicesmessages`,
  except in the test paths `contentHits` exempts. Legal text is not this function's job: it is on `legal`, never cleared.
- `inertWorkflow`: every added and removed line, trimmed, is empty, starts with `#`, or matches `/^- cron: "[^"]+"$/`.
- `narrowedWorkflow`: added and removed lines pair up one to one in order, and each pair is (a) inert as above,
  (b) `uses: <owner>/<repo>[/path]@<ref>` → the same `<owner>/<repo>[/path]` at a 40-hex sha (an optional trailing
  `# vX` comment allowed), or (c) `<scope>: write` → `<scope>: read` or `<scope>: none`. Anything else, an unpaired
  line included → not ok.
- `fixtureMute`: `before` and `after` parse; every key other than `ignore` is unchanged; `after.ignore` equals
  `before.ignore` followed by new entries; each new entry has a 16-hex `fingerprint`, a `reason` of at least 20
  characters and no key other than `fingerprint`, `reason`, `until`; and `FIXTURE_RE.test(scope.secretFiles[fingerprint])`.
  Otherwise not ok, `why: "mute <fp>: the advisory does not place it in a test fixture"`.
- `sameAsApproved` (owner-only files of `now` only; the other files are the agent review's, as for any card):
  - `same`: an `approved` change with the same path and the same multisets of `added` and `removed` lines.
  - `renumbered`: `now` path `backend/<app>/migrations/<N>_<name>.py` with `before === null`; `approved` has
    `backend/<app>/migrations/<M>_<name>.py` (same app, same name, `N >= M`, `before === null`) and no other
    migration of that app differs; the two `added` multisets are equal after dropping lines that match
    `/^\s*\(\s*["'][a-z_]+["']\s*,\s*["']\d{4}_[a-z0-9_]+["']\s*\),?\s*$/` (the `dependencies` tuples).
  - `offered-row`: a `legal` file; `removed` is the same multiset as in `approved` (empty when the file was not in
    it); every added line that `approved` lacks, after deleting each quoted text of `offered` (the substrings between
    `"…"` or `'…'` of at least 10 characters) from it, has no run of three or more words of letters left.
    `offered === ""` → not ok.
  - any owner-only file of `now` that fits none → `ok: false` with that file in `why`.

### `scripts/team/lib/diff-read.mjs` (new, git reads only)
`export function fileChanges(repo, from, to, { blobs = [] } = {})` → `FileChange[]`, one per changed file with its
`added` and `removed` lines (`to === null`: the worktree with untracked files, through a throwaway index as
`worktreePatchId` does). `before` and `after` are read only for the paths in `blobs` (the owner-only files), null
elsewhere. `-U0 --no-renames`, `core.quotePath=false`, 4 MiB cap per blob.

### `scripts/team/lib/finding-scope.mjs` (new)
`export async function findingScope(text, { env = process.env, read = null } = {})` → `FindingScope | null` (`read`: a reader injected by tests; default, the one below). Advisory ids from
lines `Security advisory (private): GHSA-…` in `text`; reads each with `readAdvisory` from
`scripts/security/lib/advisory.mjs` by **dynamic import** and `SECURITY_ADVISORY_READ_TOKEN` (env, then `.env.team`,
the lookup `brief.mjs` uses on that branch). Returns null when the module is missing (the branch has not landed), no
id is named, no token, any id is unreadable, or an advisory's `state` is not `draft`. Union of `namedFiles` over the
advisories; `text` = the descriptions joined. Never logs advisory text.

### `scripts/team/owner-gate.mjs` (edited, about 15 lines)
- After `touchedFiles`: `changes = fileChanges(repo, base, null, { blobs: <the owner-only files> })`, `scope = await findingScope(card.spec)`,
  and when `changedSinceApproval` and `["approved", "changes"].includes(card.held?.decision)`:
  `approved = fileChanges(repo, <merge-base origin/dev origin/<held.branch>>, origin/<held.branch>)`, `offered = card.held.offered || ""`.
  All four go to `decide()` with `checkCard` = the card is a check card with `Target = main` (the field `checkFields()`
  of `lib/check-card.mjs` already writes into `card.json`; no new field).
- State: `ownerGate.classes`, `ownerGate.advisories` next to `patchId`. Output: `classes` (`"security-fix: package-lock.json"`).
- `stamp`: one extra `--trailer "Security-Advisory: <id>"` per `ownerGate.advisories` entry. Nothing else moves.

### `scripts/team/intake.mjs` (edited, 3 lines)
`card.held` gains `offered`: the `why` of the newest answered `held` inbox item of the ticket (`board.mjs inbox --all`),
only when his recorded note starts with `With the offered text:`; otherwise it is empty.

### `scripts/team/promote-gate.mjs` (edited)
`commitsBetween()` adds to every non-merge commit `changes = fileChanges(repo, sha^, sha, { blobs: <its owner-only files> })`
(lines for every file, so `contentHits` sees a flag set on any path; blobs only where a proof needs them) and, when
it has owner hits, `scope = await findingScope(<its Security-Advisory trailer values as advisory lines>)`.
`commitsBetween` becomes async. A commit already on `dev` that sets the flag in a non-exempt file then blocks
auto-promotion until he promotes by hand: intended.

### `.github/workflows/auto-promote.yml` (edited, 1 line)
The gate step's `env:` gains `SECURITY_ADVISORY_READ_TOKEN: ${{ secrets.SECURITY_ADVISORY_READ_TOKEN }}`. Until the
owner adds that Actions secret (free, read-only token he already has) a class 1 commit blocks auto-promotion with
"Stefan promotes it by hand", as today.

### Verdict file (`owner-review.json`)
New optional field `untested: string[]` (screens or games the environment could not load). Nothing else changes.

### Commit trailers
`Owner-Review: agent|owner <patch id>` unchanged. New, written only by `owner-gate.mjs stamp`:
`Security-Advisory: GHSA-xxxx-xxxx-xxxx`. It selects which advisory the promote gate reads; it proves nothing by itself.

### `.security/ignore.json`
Two entries: `fa812a6572e2713b` ("False positive, checked by fingerprint in the report chat 2026-12-22: the name of a setting in an old
comment of backend/backend/settings.py, not a value. Nothing to revoke or purge.") and `27795bd17d5909c5` ("False
positive, checked by fingerprint in the report chat 2026-12-22: a made-up key in the test scripts/seo/onpage.test.mjs. Nothing to revoke or purge.").

## 4. The six classes, mapped

| # | Card's class | Where it is decided | Reaches main without him |
|---|---|---|---|
| 1 | security fix, named finding and fix | `classClears` → `security-fix` (deps, named `.py` under game-data, narrowed workflow), advisory required | yes, re-proved by `promotable()` |
| 2 | ads path, flag off | `classClears` → `ads-off` + `contentHits` | yes, re-proved (see J1) |
| 3 | read-only scripts and scheduled checks | `classClears` → `inert-workflow` (comment and cron lines of an existing workflow). Scripts outside the owner list were never held | yes, re-proved |
| 4 | plainly wrong data | `owner-review` skill, job 3: the agent answers "fix it" on the ticket and moves it to Backlog marked for a question-writer session; no inbox question. `game-data` stays held, so no automation writes or publishes a question | no ship path |
| 5 | environment could not test | `owner-review` skill writes `untested`; `decide()` refuses it on any owner hit, on a check card (`Target = main`) and under three proven screens | as any agent approval today |
| 6 | approved, came back rebased, renumbered or with the offered row | `sameAsApproved` against `origin/review/<slug>` | no: trailer `owner`, his promote |
| — | false positive | `fixtureMute`; scan side in step 10 | yes, re-proved |

## 5. Judgment calls (recorded here, not in DECISIONS.md, by the orchestrator's instruction)

- **J1. Classes 2 and 3 promote.** (Reversed after review 1: `promote: false`.) The card says "cleared and promoted" for class 1 only. Chosen: 2 and 3 promote
  too, because a commit on `dev` that cannot promote stops every later promotion until he promotes by hand, which is
  the inbox-by-another-name the card removes, and both proofs are pure diff proofs the promote gate repeats. The
  other reading is one flag: `promote: false` on a `CLEAR_CLASSES` row makes `decide()` return `promotable: false`
  and `promotable()` block it. The owner sees this card before it ships and can flip it.
- **J2. "Same major" is about direct dependencies.** A minor bump of a direct package moved 63 transitive majors in
  the approved item 24. Transitive packages are bound by registry host and integrity instead.
- **J3. A documented development default is not provable from a diff**, so only test-fixture paths are muted by the
  agent. A mute anywhere else is held with a yes/no question ("mark fp … as a false positive?"), never a "revoke" item.
- **J4. Old-format security tickets (files named on the public board) are held for class 1.** The board is writable
  by a run; after `security-findings-details-in` ships no new ticket has that format.
- **J5. Class 6 accepts the decisions `approved` and `changes`.** (Reversed after review 1: `approved` only.) His "ship it" on the daily reload card was recorded
  as `changes` with the offered row. The owner-only files must still match what he was shown, plus that row.
  Correction: a plain "ship it" does not add offered text by itself; only a note that starts `With the offered text:` does.
- **J6. `.security/`, `patch-id.mjs` and the three new modules join the gate surface.** This narrows the agent's
  authority; nothing leaves the list.

## 6. File plan

| File | Change |
|---|---|
| `scripts/team/lib/owner-rules.mjs` | split `ci`, move the consent button to `ads`, `NEVER_CLEARED`, `contentHits`, `untested`, `decide()` and `promotable()` wiring |
| `scripts/team/lib/clear-classes.mjs` | new: the proofs of §3 |
| `scripts/team/lib/diff-read.mjs`, `scripts/team/lib/diff-read.test.mjs` | new: `fileChanges` |
| `scripts/team/lib/finding-scope.mjs`, `scripts/team/lib/finding-scope.test.mjs` | new: `findingScope` |
| `scripts/team/owner-gate.mjs` | pass `changes`, `scope`, `approved`, `offered`; `Security-Advisory` trailer in `stamp` |
| `scripts/team/promote-gate.mjs` | `changes` and `scope` per commit; async |
| `scripts/team/intake.mjs` | `held.offered` |
| `.github/workflows/auto-promote.yml` | one env line |
| `scripts/team/lib/owner-rules.test.mjs`, `scripts/team/promote-gate.test.mjs` | updated ids, new cases |
| `scripts/team/lib/clear-classes.test.mjs` | new: replays and adversarial cases |
| `scripts/team/lib/fixtures/clears/make.mjs`, `scripts/team/lib/fixtures/clears/*.json` | new: the seven replays, class 6 pairs, scopes |
| `.security/ignore.json` | two entries |
| `scripts/security/lib/report.mjs`, `scripts/security/report.test.mjs` | step 10 only, and only when the advisory branch is on `dev` |
| `.claude/skills/owner-review/SKILL.md` | classes, `untested`, class 4 answer, what stays his |
| `docs/team/PIPELINE.md` | §17 only |
| `CLAUDE.md` | the "Exception — the owner review" paragraph only |
| `docs/team/OWNER_PROFILE.md` | the 2026-12-22 and 2026-12-23 answers as rules |

Not touched, so both held branches rebase in either order: `PIPELINE.md` §13–§14, `.claude/skills/{team-run,classify,ui-fix,ui-check,design-round}`,
`.claude/README.md`, `PROMPT_STANDARD.md`, `scripts/team/brief.mjs`, `docs/team/DECISIONS.md`. Left to the
follow-up tickets: `owner-direction`, `team-report`, `owner-feedback`, `scripts/team/hold.mjs`, `scripts/notify.mjs`, `board.mjs claim`.

## 7. Risks

| Risk | Prevention |
|---|---|
| A proof is too loose and something reaches production unseen | every rule is an allowlist of line shapes, tested with a paired adversarial case; never list first; `contentHits` independent of classes |
| A proof is too strict and the seven approved diffs hold | the replays are the done-check; the lockfile rule was measured on items 24 and 37 before writing it |
| The advisory branch is not on `dev` when this builds | `findingScope` imports it dynamically and returns null; tests inject scopes; step 10 is conditional |
| `owner-rules.test.mjs` expects the id `ci` | step 2 updates those expectations in the same commit |
| 600 KB lockfiles in fixtures | `make.mjs` keeps only `packages[""]`, `lockfileVersion` and the entries that differ |
| `commitsBetween` reading blobs for every commit is slow | one `-U0` diff per commit; blobs only for the owner-only files of commits with owner hits, 4 MiB cap |
| Inbox `why` is cut by notify and the offered row is incomplete | `offered-row` then fails and the card is held, as today |
| This card edits the gate, `CLAUDE.md`, an owner skill and a workflow | expected: held for the owner, never auto-promoted (brief assumption 2) |

## 8. Test plan

Gate 1: `node --test scripts/team/lib/*.test.mjs scripts/team/*.test.mjs`, and `node --test scripts/security/*.test.mjs`
when step 10 ran. The brief's Django command runs unchanged (no backend file changes).

Gate 2 (QA assertions): `[]`. No UI, no route, no backend change.

New tests the engine adds (each name is a `test()` title prefix):
- `replay 8`, `replay 36`: no owner hit, verdict approve → ship, trailer agent. `replay 36` with `untested` of three
  games and six `checked` → ship; with a `legal` file added → hold.
- `replay 24 without the relay`: scope names `package-lock.json`, `backend/requirements.txt`,
  `backend/trivia/dynamic_data/players.py` and its text holds `idna` → ship, classes all `security-fix`, promotable.
  `replay 24 with the relay` → hold, `why` names the relay.
- `replay 37`: scope names `package-lock.json` → ship. Same diff with `scope: null` → hold.
- `replay 32`, `replay 33`: → ship, class `ads-off`. `replay 38`: → ship, class `inert-workflow`.
- Held: a new migration; a relay file; a row added to the privacy page (`src/app/(legal)/privacy/…`);
  `ADS_ENABLED` line changed to `= true`; `"build": "NEXT_PUBLIC_ADS_ENABLED=true next build"` in `package.json`
  (no owner path, held by `contentHits`); a `ca-pub-1234567890123456` literal in `src/views/Landpage.tsx`.
- Adversarial, each a hold: lockfile entry resolved from `git+https://`; entry without `integrity`; a direct major
  bump; a new direct package not in the advisory text; requirements line `-e git+…`; advisory naming
  `backend/users/views.py`; advisory naming `scripts/team/owner-gate.mjs`; workflow comment edit plus one `run:` line;
  a new workflow file; `uses:` changed to another repository at a sha; `contents: read` → `write`; question data JSON
  named by the advisory; ignore entry for a fingerprint in `backend/backend/settings.py`; ignore edit that removes an
  entry; verdict `needs-owner` with a clearing class; `changes: null`.
- Class 6: T1 pair (`0021_gamesession_difficulty.py` → `0022_…`, dependency tuple changed) → ship, trailer owner,
  promotable false; same with one extra `AddField` line → hold; identical lines after a rebase → ship; the privacy
  row whose three texts are in `offered` → ship; the row plus one sentence → hold; `offered: ""` → hold.
- `promotable()`: an agent-cleared class 1 commit with `changes` and `scope` → eligible; the same commit with
  `scope: null`, with an `owner` trailer, with no `changes`, or with one never-surface file → blocking; a class 2 and
  a class 3 commit → eligible; every existing test still passes.

## Implementation plan

1. `[sonnet]` `scripts/team/lib/diff-read.mjs`: `fileChanges` as §3. Done: `diff-read.test.mjs` builds a temporary
   repository and checks an edit, an added file, a deletion, an untracked file (`to === null`) and that `before` /
   `after` are filled only for `blobs`; it passes.
2. `[sonnet]` Fixtures and data. Write `scripts/team/lib/fixtures/clears/make.mjs` (uses `fileChanges`) and generate
   `8.json`, `24.json` (commit `f1de1e8` without `multiplayer_server/`), `24-relay.json`, `32.json` (`cc61b30`),
   `33.json` (`cc01468`), `36.json`, `37.json`, `38.json` from the refs in the orchestrator's note, each
   `{ files: string[], changes: FileChange[] }`; a lockfile's `before` / `after` reduced to `packages[""]`, `lockfileVersion`
   and the entries that differ, its `added` / `removed` emptied. Hand-write `scopes.json` (24: `package-lock.json`,
   `backend/requirements.txt`, `backend/trivia/dynamic_data/players.py`, `backend/trivia/views.py`, text holding
   `idna`; 37: `package-lock.json`) and `class6.json` (the T1 pair, the privacy-row pair). Add the two entries of §3
   to `.security/ignore.json`. Done: `make.mjs` run twice leaves `git status` clean, no fixture exceeds 400 KB,
   `.security/ignore.json` parses and `applyIgnore` (`scripts/security/lib/finding.mjs`) drops a finding with each fingerprint.
3. `[opus]` `scripts/team/lib/owner-rules.mjs`: the surface split, `NEVER_CLEARED`, `contentHits`, `untested` in
   `readVerdict`. Update the `ci` expectations in `owner-rules.test.mjs` and `promote-gate.test.mjs`. Done:
   `node --test scripts/team/lib/owner-rules.test.mjs scripts/team/promote-gate.test.mjs` passes, and a test shows
   every path that hit `OWNER_ONLY` before still hits (the old regex list kept in the test as the oracle).
4. `[opus]` `scripts/team/lib/clear-classes.mjs`: `namedFiles`, `depsWithinMajor`, `adsOff`, `inertWorkflow`,
   `narrowedWorkflow`, `fixtureMute`, `classClears`, exactly as §3. Done: `clear-classes.test.mjs` holds the replays
   and every adversarial case of §8 for these functions, and passes.
5. `[opus]` `sameAsApproved` in the same module. Done: the six class 6 cases of §8 pass.
6. `[opus]` `decide()` and `promotable()` wiring in `owner-rules.mjs` (order of checks in §3). Done: the `replay …`,
   held and `promotable()` cases of §8 pass through `decide()` / `promotable()`, not only through the helpers.
7. `[opus]` `scripts/team/lib/finding-scope.mjs`. Done: a test with an injected reader shows null with no token, with
   the advisory module missing, with an unreadable id and with a non-draft advisory, and the union of two advisories' files otherwise.
8. `[opus]` `scripts/team/owner-gate.mjs` and `scripts/team/intake.mjs` as §3. Done: the diff of `owner-gate.mjs`
   is under 25 changed lines; a run on a temporary repository with fixture 37 and an injected scope prints
   `action: "ship"` with `classes` and, after `stamp`, a commit with both trailers; `intake.test.mjs` passes with `held.offered`.
9. `[opus]` `scripts/team/promote-gate.mjs` (async `commitsBetween`, `changes`, `scope`) and the one env line in
   `.github/workflows/auto-promote.yml`. Done: `promote-gate.test.mjs` passes; `node scripts/team/promote-gate.mjs`
   on the worktree prints valid JSON.
10. `[opus]` Only if `git cat-file -e origin/dev:scripts/security/lib/advisory.mjs` succeeds (rebase on it first):
    in `scripts/security/lib/report.mjs`, `ownerItem()` counts only secrets whose file does not match `FIXTURE_RE`
    (imported from `clear-classes.mjs`), and the leaked-secrets section of the advisory adds, for the others, the
    line "Possible test fixture: confirm the value is made up, then mute its fingerprint in .security/ignore.json with
    the reason; if it is a real credential, hold the card with a revoke question." Add both cases to
    `scripts/security/report.test.mjs`. Done: `node --test scripts/security/*.test.mjs` passes. If the file is not on
    `dev`, skip the step and name it in `assumed` as a follow-up.
11. `[sonnet]` `.claude/skills/owner-review/SKILL.md`: the class table of §4 in the owner's plain words; the review no
    longer answers `needs-owner` because of a path (the script decides); `untested` and the three-screen rule
    (class 5, never on a check card); the class 4 answer for job 3 (a ticket comment "fix it" with the evidence and
    Backlog, through the existing `board.mjs comment` and `set-status`, marked for a question-writer session, no inbox
    question; it never writes or publishes data); the unchanged list that stays his (money, sign-in and permissions,
    new or changed migrations, the relay, new legal purposes or data collection, switching ads on, new modes and
    points, motion timings, new questions). Done: each class 1–6 and the false-positive rule is named once, and the
    verdict schema shows `untested`.
12. `[sonnet]` `docs/team/PIPELINE.md` §17 (classes, the advisory as the record, residual risks (a)–(c) of §2, the
    `Security-Advisory` trailer, the Actions secret to add), `CLAUDE.md` (the owner-review exception paragraph: the
    surface list now reads "held unless a class of §17 clears it"), `docs/team/OWNER_PROFILE.md` (his answers of
    2026-12-22 and 2026-12-23, quoted). No hunk outside those sections. Then run
    `node --test scripts/team/lib/*.test.mjs scripts/team/*.test.mjs` and write `build-report.json`; `assumed` names:
    the Actions secret `SECURITY_ADVISORY_READ_TOKEN` for auto-promote, J1 (the flag to flip), J3, J4, step 10 if
    skipped, and that this card is held for the owner. Done: the command passes and `git diff --stat` shows no file of §6's "not touched" list.
