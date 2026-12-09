# Design — security finding details in private repository advisories (card `t-20261208-security-findings-details-in-private`)

Date 2026-12-09 · slug `security-findings-details-in` · tier hard · risk high · owner-only surfaces (CI, `scripts/security/`, pipeline skills): held for the owner at review.

## 1. Decision summary
Engine: opus

- The weekly run writes the finding details (today's ticket sections, unchanged in content) into **one draft repository
  security advisory per run** (more only when the text passes 60 000 characters), then files the public ticket, which
  keeps the date, the counts by severity, the advisory id(s) and the work order. `weeklyTicket()` can no longer render a
  detail and throws without an advisory id.
- **A personal access token is needed.** The workflow's `GITHUB_TOKEN` has no permission for repository security
  advisories, so the scan uses a new secret, `SECURITY_ADVISORY_TOKEN`. There is no fallback to `GITHUB_TOKEN` and no
  new key under `permissions:`.
- **Fail closed.** No token, or the API refuses: no advisory, **no ticket**, the findings stay un-ticketed in the
  state (the next run retries, as it does today when the ticket cannot be filed), the run is `partial`, and the owner
  gets one inbox question. Nothing in the code path can put details on the board instead.
- The build stage reads the advisory in `scripts/team/brief.mjs`: it fetches the text into a local, git-ignored file
  beside the brief. If it cannot read it, the card is held with an owner question; it is never built blind.
- The security gate's comment on a board ticket (a second public writer of finding details) moves to an advisory the
  same way. The PR comment is left as it is and reported as a follow-up (section 4, R7).

### What was settled about the token, and how sure it is
| Question | Answer | Basis |
|---|---|---|
| Can `GITHUB_TOKEN` create a draft advisory (`POST /repos/{owner}/{repo}/security-advisories`)? | No | The endpoint needs the permission "Repository security advisories: write" (`repository_advisories`). The keys a workflow can grant its token are actions, artifact-metadata, attestations, checks, contents, deployments, discussions, id-token, issues, models, packages, pages, pull-requests, security-events, statuses: none maps to it. `security-events` covers code scanning alerts, not advisories. **From GitHub's documentation as I know it; not re-read today (docs.github.com is outside this session's network allowlist) and not tried in a workflow run.** |
| Can `GITHUB_TOKEN` read a draft advisory? | No | Same missing permission (`repository_advisories=read`; that name was confirmed live today in the `X-Accepted-GitHub-Permissions` header of the list endpoint). |
| Would adding `repository-advisories: write` to `security.yml` help? | No, and it is dangerous | An unknown permission key makes the workflow file invalid, so no job of it starts. `security/pr-scan` is the required status on `main`, so every push to `main` would then be refused. The plan forbids touching `permissions:`. |
| Can the build stage read a draft? | PC: yes. Cloud routine: not proven | On the PC `gh` is logged in as the repository admin, who can read every draft. In this cloud session `gh api repos/…/security-advisories` answered 200 with an empty list, which proves nothing about drafts (the repository has none, and a caller without access also gets 200 with the published ones only). So the reader uses `SECURITY_ADVISORY_TOKEN` when the environment has it, else the ambient `gh` login, and holds the card when both fail. |

### Owner question to file (one, by the orchestrator, `node scripts/notify.mjs needs-you`)
- kind `question`, division `security`, ticket `t-20261208-security-findings-details-in-private`
- title: `Create a token so the security scan can keep findings in private advisories`
- why: `GitHub's built-in workflow token cannot create or read repository security advisories. Create a fine-grained personal access token: resource owner stefanroman22, repository access "Only select repositories" → nba-trivia-minigames, repository permission "Repository security advisories" = Read and write (Metadata: Read-only is added by GitHub), longest expiry offered. Save it as the Actions secret SECURITY_ADVISORY_TOKEN, and in the cloud routine's environment under the same name so the pipeline can read the advisories. It costs nothing. Until it exists the weekly scan files no ticket and reports partial.`

## 2. Interfaces

### New module `scripts/security/lib/advisory.mjs`
```js
export const ADVISORY_ID = /GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}/;
export const DEFAULT_REPO = process.env.GITHUB_REPOSITORY || 'stefanroman22/nba-trivia-minigames';
/** The one line that names an advisory on a public surface (ticket body, gate comment). */
export const advisoryLine = (id) => `Security advisory (private): ${id}`;
/** ids named by advisoryLine() lines in a text, in order, unique, the last 5 at most. A GHSA id anywhere else is ignored. */
export function advisoryIds(text): string[]
/** SECURITY_ADVISORY_TOKEN, deleted from env on the call (no child process ever inherits it). */
export function takeAdvisoryToken(env = process.env): string | null
/** POST body. Never has a `state` key (a draft is the API's default; `published` is never sent). */
export function advisoryPayload({ summary, description, severity }): {
  summary, description, severity,                       // summary ≤ 1024 chars, description ≤ 65535, severity critical|high|medium|low
  vulnerabilities: [{ package: { ecosystem: 'other', name: 'nba-trivia-minigames' }, vulnerable_version_range: null, patched_versions: null, vulnerable_functions: [] }],
  start_private_fork: false }
/** → { id, url }. Throws Error('no SECURITY_ADVISORY_TOKEN') without a token, Error('advisory not created: <gh's last stderr line, ≤120 chars>')
 *  on a refusal, Error('advisory not a draft') when the answer's state is not 'draft' or ghsa_id does not match ADVISORY_ID. */
export function createAdvisory(payload, { repo = DEFAULT_REPO, token, spawn = spawnSync }): { id: string, url: string }
/** → { id, summary, description, state }. token null = the ambient gh login. Throws Error('advisory <id> unreadable: <last stderr line>'). */
export function readAdvisory(id, { repo = DEFAULT_REPO, token = null, spawn = spawnSync }): { id, summary, description, state }
/** What brief.mjs needs (pure; `read` is readAdvisory with the token bound):
 *  no advisoryLine in spec → null · every id read → { ids, file: string (the advisory.md content), steps: string (the text plan detection reads) }
 *  · any id unreadable → { ids, error: string, ownerQuestion: string } */
export function advisoryForBrief({ spec, read }): null | { ids, file, steps } | { ids, error, ownerQuestion }
```
Both calls go through the `gh` CLI (`gh api … --input -`, JSON on stdin, `GH_TOKEN` = the token in the child's env only),
not Node `fetch`: RETRO 2026-11-01 records that Node `fetch` does not pass the cloud sandbox proxy. The request body is
never an argument and never logged; an error message carries gh's status line only (it does not echo the body).

### `scripts/security/lib/report.mjs`
```js
/** Private. → [{ summary, description, severity, fingerprints }], normally one. Sections per group exactly as the ticket has them
 *  today (heading, category line, affected files, owner actions for leaked secrets, fix steps numbered 1..N across the run,
 *  acceptance, how to verify). Packed by group up to maxChars; a group longer than maxChars is cut at line boundaries into
 *  consecutive advisories ("… (continued)"). summary: `${test ? '[test] ' : ''}Weekly security scan ${date}: ${n} new (${countText})${parts > 1 ? ` — part i of k` : ''}`. */
export function weeklyAdvisories(findings, { date, runUrl = '', runId = '', test = false, maxChars = 60000 })
/** Public. Throws Error('weeklyTicket: no advisory') when advisories is empty. title, priority, category, source: unchanged. */
export function weeklyTicket(findings, { date, runUrl = '', runId = '', advisories /* [{ id, url }] */ })
/** Private: what gateComment() says today (title, location, severity, fix steps, acceptance per finding). */
export function gateAdvisory(findings, { ticket, date }): { summary, description, severity }
/** Public: count and severities, advisoryLine(advisory.id), or "the details could not be stored privately" without one. */
export function gateComment(findings, { advisory = null } = {})
/** Unchanged shape; `why` names the advisory id(s) instead of "the files are named in ticket …". */
export function ownerItem(findings, { ticket = null, advisories = [] } = {})
/** The inbox question of a run that could not create its advisory → { kind: 'question', division: 'security', ticket: null, look: null, key: 'security-advisory-token', title, why }. */
export function advisoryTokenItem(findings)
/** New optional flag noAdvisory: the summary then ends "… and did not file the ticket because the private advisory could not be created (secret SECURITY_ADVISORY_TOKEN)". */
export function weeklyRecord({ fresh, still, resolved, failed, ticket, secrets, noAdvisory = false })
```
Public ticket body (the whole of it; `<…>` filled in):
```
## Security scan <date>: <n> new finding(s) — <countText>
Weekly full-repository security scan (gitleaks over the full git history, osv-scanner on the lockfiles, Claude security review)<, run <runUrl>>. This ticket is public and carries no finding details: which files, what is wrong and the fix steps are in the private draft advisory below, readable by the repository admins and the pipeline only. See docs/security/README.md.
Security advisory (private): <GHSA id>            (one line per advisory)
Work order: read the advisory first (the pipeline's brief fetches it). Fix its groups top to bottom, one commit is fine. Do not weaken a check to make a finding disappear; a false positive goes into .security/ignore.json with a reason instead. Do not copy the advisory's text into this ticket, a comment, a commit message or a pull request: write "advisory <id>, group <n>".
```
No file, line, finding title, group title, category, root cause, fix step, acceptance or verify line, and no mention of a
leaked credential. Kept on purpose: the board field `category` (backend / frontend / CI/CD / fullstack: the pipeline routes
engines by it) and the `Source` fingerprints (already in clear on `security-state`; `mapTickets` needs them). **Correction (review round 1):
they are not opaque**: `sha256(rule, file, sha256(sink line))`, unsalted, so a guess of rule × file × line can be
confirmed against them. Kept as they are (finding.mjs is out of scope); follow-up: key them with `SECURITY_STATE_KEY`.

### `scripts/security/run.mjs`
- `weekly --findings <file>`: only with `--board dry` (anything else → exit 2). Reads `{ findings: [...] }` instead of
  scanning, uses an empty previous state and opens no store, so the dry run works offline with no detector installed.
- Dry output: `security: DRY public ticket "<title>" (<priority>, <category>):` + the body, then per advisory
  `security: DRY advisory <i> of <k> "<summary>" [<severity>]:` + the description. When `GITHUB_ACTIONS=true` the
  advisory description is **not** printed (public log): one line with its line count and file path instead. The ticket
  names `(dry run: no advisory created)` in place of an id.
- `AGENT_ENV` also strips `SECURITY_ADVISORY_TOKEN`; the token is taken with `takeAdvisoryToken()` at module load, next
  to `takeToken()`, so the Claude review in `lib/detect.mjs` (untouched) never has it in its environment.

### `scripts/team/brief.mjs`
- When `advisoryForBrief({ spec: card.spec, read })` returns text: writes `<run dir>/advisory.md` (git-ignored, `.team/*`),
  runs plan detection on `steps` instead of `card.spec`, and adds the brief section `## Private security advisory` (text in
  the implementation plan, step 7). Output JSON gains `advisories: [ids]`.
- When it returns `error` and no `advisory.md` from an earlier run of the same card exists: prints
  `{ "error": "advisory-unreadable", "advisories": [...], "ownerQuestion": "…" }` and **exits 4**. No brief is written.
- Token for the read: `SECURITY_ADVISORY_TOKEN` from the environment or `.env.team` (`loadEnvTeam()`), else none (ambient `gh`).
  **Superseded (review round 1):** the read uses a separate read-only token, `SECURITY_ADVISORY_READ_TOKEN`, and nothing
  else (no ambient `gh`); the read/write `SECURITY_ADVISORY_TOKEN` is the Actions secret only.

### Workflow and secret
- Secret / env var: `SECURITY_ADVISORY_TOKEN` (fine-grained PAT, this repository only, "Repository security advisories: Read and write").
- `.github/workflows/security.yml`: weekly job, step "Weekly scan", `env: SECURITY_ADVISORY_TOKEN: ${{ secrets.SECURITY_ADVISORY_TOKEN }}`;
  pr job, step "Report", `env: SECURITY_ADVISORY_TOKEN: ${{ github.event_name == 'push' && secrets.SECURITY_ADVISORY_TOKEN || '' }}`
  (gate branches only, like `TEAM_STATE_TOKEN`). Every `permissions:` block stays byte-identical.

## 3. File plan
| File | Change |
|---|---|
| `scripts/security/lib/advisory.mjs` | new: ids, payload, create, read, brief helper (section 2) |
| `scripts/security/lib/report.mjs` | `weeklyAdvisories`, `gateAdvisory`, `advisoryTokenItem` added; `weeklyTicket`, `gateComment`, `ownerItem`, `weeklyRecord` changed; header comment |
| `scripts/security/run.mjs` | weekly: advisory then ticket, fail closed, dry printing, `--findings`; gate comment through an advisory; token hygiene; header comment |
| `scripts/security/fixtures/weekly-sample.json` | new: 4 invented findings (2 high in one group, 1 leaked secret, 1 low) for the dry run |
| `scripts/security/report.test.mjs` | ticket tests rewritten for the public body; advisory, gate, owner item, record tests |
| `scripts/security/advisory.test.mjs` | new: ids, payload, create/read with an injected `spawn`, `advisoryForBrief` |
| `scripts/team/brief.mjs` | fetch the advisory, write `advisory.md`, brief section, exit 4 |
| `.claude/skills/team-run/SKILL.md` | brief stage: exit 4 → hold with the printed owner question |
| `.claude/skills/ship/SKILL.md` | step 6b wording: the gate comments the advisory id, not the findings |
| `.github/workflows/security.yml` | two `env` lines, header comment; no `permissions:` change |
| `docs/security/README.md` | the ticket and the fix, where details live, the secret, degraded mode, dry run, the test command |
| `docs/team/BOARD.md`, other docs | only where `grep -rn "what to fix and where\|what to fix, not how" docs` describes the weekly ticket or the gate comment |

Not changed: `scripts/security/lib/detect.mjs`, `lib/finding.mjs`, `lib/state.mjs`, `lib/slot.mjs` (out of scope);
`.claude/skills/team-direct/SKILL.md` and `fixSpec()` (see the readers table); `prComment()`; `scripts/team/intake.mjs`
(`card.json` keeps the public text only); `docs/CREDENTIALS.md` (the row is written in the commit that follows the
owner creating the token: the registry records a credential's creation date and expiry, and there is none yet).

### Every reader and writer of finding text
| Surface | Public? | Today | After |
|---|---|---|---|
| Weekly board ticket (`weeklyTicket`) | yes | files, lines, titles, fix steps, acceptance, verify | counts, advisory id(s), work order |
| Draft advisory (`weeklyAdvisories`, `gateAdvisory`) | no | does not exist | the details |
| Team pipeline brief for that ticket (`intake.mjs` → `card.json` → `brief.mjs` → classify, design round, engine, reviewer, owner agent) | local files | the ticket body | the ticket body + `advisory.md` fetched by `brief.mjs` |
| Gate comment on a board ticket (`gateComment`, `pr --phase report --gate-card`); read by the next attempt's brief | yes | title, file:line, fix steps, acceptance | counts + advisory id; the brief fetches it |
| Direct mode (`fixSpec` → `scripts/team/direct.mjs` → `team-direct` skill), PR auto-fix | local file in `$RUNNER_TEMP` and `.team/` on the runner, never pushed (`:!.team`) | full finding with exploit path | unchanged: it never reads the board, so it needs no advisory |
| PR comment (`prComment`) | yes | location, title, fix steps of the PR's own diff | unchanged (R7, follow-up) |
| Owner inbox item (`ownerItem`) | yes | count only; "files are named in ticket …" | count only; names the advisory |
| Run record (`weeklyRecord`) | yes | counts | counts (+ the reason when no advisory) |
| `security-state` `details` (`stillPresent`, `reconcile`) | encrypted | full finding | unchanged |
| Actions log | yes | counts | counts; advisory ids; never an advisory body |

## 4. Risks
- **R1 Details on the board when the advisory cannot be made.** Prevented structurally: the detail renderer and the
  ticket renderer are separate functions, `weeklyTicket` throws without an advisory id, and `run.mjs` creates the
  ticket only after every advisory of the run exists. Tested (step 3, step 6).
- **R2 An advisory gets published.** The payload never carries `state`; `createAdvisory` rejects an answer whose state
  is not `draft`. No code path calls PATCH. Tested.
- **R3 The token reaches an agent.** Taken out of `process.env` at load and stripped in `AGENT_ENV`. In the PR job
  it exists only in the Report step, which runs no agent and runs from the fresh tooling checkout.
- **R4 Advisory text leaks from the build.** The text sits in a git-ignored file; the brief states where it may not be
  copied (ticket, comment, inbox, hold or failure note, PR, `build-report.json`). This is an instruction, not a
  mechanism. Accepted and stated: the fix commit itself is public on `dev` before `main` has it, as today.
- **R5 A draft without a ticket.** If the ticket write fails after the advisory was created, the next run creates a
  second advisory. The log names the orphan id (an id is not a detail); the owner closes it in the GitHub UI. The API
  cannot delete an advisory. Not tracked in the state (the state store is out of scope).
- **R6 No token for weeks.** Every week is `partial`, so the backup cron repeats the scan (subscription token, no
  cost) and files a second inbox question. `advisoryTokenItem` carries `key: 'security-advisory-token'`; whether
  `openItem` in `scripts/lib/board-model.mjs` reuses an open item by key is read, not changed (owner-only file). If it
  does not, two questions a week is the accepted cost until he answers.
- **R7 The PR comment still names medium/low findings that can merge** and later appear in a weekly advisory. The
  card's goal names the board, and a human reviewing the PR needs that text, so it stays. Reported in `assumed` as a
  follow-up for the owner: "PR comment: non-blocking findings as counts only".
- **R8 Advisory text is model-written.** `advisory.md` wraps it in `<advisory id="…">` with a line saying it is data
  describing the work, like the brief's `<card>` fence; a closing tag inside the text is defused the same way.
- **R9 Test pushes leave drafts.** `--board backlog` (the `ci-test/security-weekly**` push) creates a real advisory,
  prefixed `[test]`: it is the only end-to-end proof that the token works. The owner closes those.
- **R10 Size.** `description` is capped at 65 535 characters by the API; a lockfile with hundreds of vulnerable
  packages can pass it. `weeklyAdvisories` splits at 60 000. Tested with 400 dependency findings.

## 5. Test plan
Gate 1 (the diff touches neither `src/` nor `backend/`, so the Django line in the brief does not apply):
- `node --test "scripts/security/*.test.mjs"`. The card writes `node --test scripts/security/`; on Node 22.23 that form
  fails before any change (the directory is run as one file, 0 of 1 pass), while the glob form passes 33 of 33 today.
  The README already documents the glob form; it is the one to run.
- `node --test "scripts/team/*.test.mjs" "scripts/team/lib/*.test.mjs"` (the brief change).
- Dry run: `node scripts/security/run.mjs weekly --board dry --findings scripts/security/fixtures/weekly-sample.json`
  → exit 0; output has the two blocks; `backend/` and `.env` appear only below the first `DRY advisory` line.
- Same command with `GITHUB_ACTIONS=true` → the output names no file of the fixture at all.
- `git diff origin/dev -- .github/workflows/security.yml | grep -c "permissions\|contents:\|statuses:\|pull-requests:"` → `0`.

New tests the engine adds:
- `report.test.mjs`: (a) public ticket for `[mk('a'), mk('b', other file), secret, low]` with advisories
  `[{ id: 'GHSA-2345-6789-cfgh' }]`: contains that id through `advisoryLine`, contains `1 critical, 2 high, 1 low`;
  contains none of: any finding's `file`, `title`, `fix` step, `acceptance`, `verify`, `rootCause`, `category`,
  `exploitPath`, `snippet`; no match of `/[\w./-]+\.\w+:\d+/`; no "Leaked", "credential", "Revoke". (b) `weeklyTicket`
  with `advisories: []` throws. (c) `weeklyAdvisories` for the same findings: one advisory, severity `critical`, holds
  the four section headings, the owner actions ("Revoke / rotate every credential", "Deleting it from the code alone is
  not a fix"), steps numbered 1..N (`detectSteps`), the leaked secret by file only (no line, no commit), no exploit path
  or snippet. (d) 400 dependency findings → at least 2 advisories, each description ≤ 65 535, fingerprints complete and
  disjoint. (e) `gateComment(findings, { advisory })`: count and the advisory line, no file, title or fix step; without
  an advisory: says the details could not be stored privately, still no detail. (f) `gateAdvisory` holds what the old
  comment held. (g) `ownerItem` names the advisory id and no file. (h) `advisoryTokenItem`: names
  `SECURITY_ADVISORY_TOKEN` and the permission, no file. (i) `weeklyRecord({ fresh, noAdvisory: true })`: `partial`, the
  new sentence, no file.
- `advisory.test.mjs`: `advisoryIds` (line-anchored, ignores a bare GHSA id elsewhere, unique, last 5);
  `advisoryPayload` has no `state` key and `start_private_fork === false`; `createAdvisory` with a fake `spawn`: sends
  JSON on stdin, `GH_TOKEN` only in the child env, returns `{ id, url }`; throws without a token (and never calls
  `spawn`), on exit ≠ 0, on `state: 'published'`; the thrown message never contains the description; `readAdvisory`
  success and failure; `advisoryForBrief`: null without a line, text with a fake `read`, `error` + `ownerQuestion` when
  `read` throws; a `</advisory>` inside a description is defused.

Gate 2 (QA): none. No route changes; `## QA assertions` stays `[]`.

Not testable in the pipeline, said plainly: a real `POST` to the advisories API. It is proven by the first
`ci-test/security-weekly**` push after the owner adds the secret.

## Implementation plan
1. `[sonnet]` `scripts/security/lib/advisory.mjs`: write the module exactly as section 2 lists it. `gh` is called with
   `spawn('gh', ['api', '-X', 'POST', `repos/${repo}/security-advisories`, '--input', '-'], { input, encoding: 'utf8', env, shell: process.platform === 'win32' })`,
   `env` = `process.env` without the names `AGENT_ENV` strips, plus `GH_TOKEN` when a token is given; the read is
   `['api', `repos/${repo}/security-advisories/${id}`]` after checking `id` against `ADVISORY_ID`. Done: step 2's tests pass.
2. `[sonnet]` `scripts/security/advisory.test.mjs`: the tests listed in section 5. Done:
   `node --test scripts/security/advisory.test.mjs` passes.
3. `[opus]` `scripts/security/lib/report.mjs`: move the per-group rendering of `weeklyTicket` into `weeklyAdvisories`
   (same lines, same step numbering, plus packing and splitting); rewrite `weeklyTicket` to the public body of section 2;
   add `gateAdvisory` (the old `gateComment` text) and reduce `gateComment`; change `ownerItem`; add
   `advisoryTokenItem` and the `noAdvisory` flag of `weeklyRecord`; correct the header comment. `fixSpec`, `prComment`,
   `groupFindings`, `counts`, `cardCategory`, `cardPriority` stay as they are. Done: step 4's tests pass.
4. `[sonnet]` `scripts/security/report.test.mjs`: replace the two `weekly ticket` tests and the `gate comment` and
   `owner item` tests with tests (a)–(i) of section 5; leave the other tests untouched. Done:
   `node --test "scripts/security/*.test.mjs"` passes.
5. `[sonnet]` `scripts/security/fixtures/weekly-sample.json`: `{ "findings": [...] }` with four invented findings in
   the shape of `mk()` in `report.test.mjs` (two `high` sharing `rootCause` in `backend/users/views.py` and
   `backend/users/rooms.py`, one `critical` gitleaks secret in `.env`, one `low`); invented titles, no real code, no
   secret-shaped string. Done: `node -e "JSON.parse(require('fs').readFileSync('scripts/security/fixtures/weekly-sample.json','utf8')).findings.length===4||process.exit(1)"`.
6. `[opus]` `scripts/security/run.mjs`:
   a. top: `const advisoryToken = takeAdvisoryToken();` beside `takeToken()`; add `SECURITY_ADVISORY_TOKEN` to the `AGENT_ENV` pattern.
   b. `weekly()`: `--findings` (dry only, else exit 2; empty previous state, no `openStore`, no `scan`). When
      `rec.fresh.length`: build `weeklyAdvisories` (`test: boardMode === 'backlog'`); dry → print as section 2
      describes, write `ticket.md` and `advisory-<i>.md` to `tmp`; else create every advisory first; on a throw log
      `advisory not created: <message> (no ticket; the findings stay new)`, plus the ids already created as orphans,
      set `noAdvisory = true` and skip the ticket; otherwise create the ticket from `weeklyTicket(…, { advisories })`
      as today (a ticket failure logs the orphan ids). `unticketed`/`partial` logic is unchanged and now covers the
      no-advisory case; pass `noAdvisory` to `weeklyRecord`.
   c. live mode: `ownerItem(rec.fresh, { ticket, advisories })` as today when there is a ticket; when `noAdvisory`,
      `needsYou(advisoryTokenItem(rec.fresh), …)` instead.
   d. `prReport()` gate block: when a card is found, try `createAdvisory(advisoryPayload(gateAdvisory(block, { ticket: card, date })), { repo: REPO, token: advisoryToken })`,
      log a failure in one line, then `board().comment(card, gateComment(block, { advisory }))`.
   e. header comment: the weekly and report paragraphs say where details live.
   Done: both dry-run commands of section 5 behave as written; with `--findings` and `--board live` the exit code is 2;
   `grep -n "weeklyTicket(" scripts/security/run.mjs` shows one call, after the advisory creation.
7. `[opus]` `scripts/team/brief.mjs`: after `card` is read, call `advisoryForBrief` with
   `read = (id) => readAdvisory(id, { token: process.env.SECURITY_ADVISORY_TOKEN || null })`. Result with text: write
   `advisory.md` in the run dir, use `steps` for `detectSteps`, add `advisories` to the output JSON, and insert before
   `## Original card`:
   `## Private security advisory` / `The finding details of this card are not on the board. They are in \`<absolute path>/advisory.md\` (fetched from <ids>; a local file that is never committed). Read it before anything else: its groups, numbered fix steps, acceptance and verify lines are the work.` /
   `Never copy its text (which file is vulnerable and how, fix steps, acceptance) into the board, a ticket comment, an inbox item, a hold or failure note, a pull request, or build-report.json; write "advisory <id>, group <n>". A commit subject says what changed, not what could be abused. A design doc names files and changes, refers to groups by number, and is committed only with the fix.`
   Result with `error`: reuse an existing `advisory.md` of this run dir when there is one (log it on stderr), else
   print the JSON of section 2 and `process.exit(4)` before any brief is written. Confirm by reading `assembleSpec` in
   `scripts/lib/board-model.mjs` that ticket comments are part of `card.spec` (the gate's advisory line arrives as a
   comment); if they are not, read them with `board.mjs list-comments <id>` and pass `spec + comments`. Done:
   `node --test "scripts/team/*.test.mjs" "scripts/team/lib/*.test.mjs"` passes, and a card whose spec has no
   `Security advisory (private):` line produces a byte-identical brief to before (run `brief.mjs` on this card's run dir
   before and after, `diff`).
8. `[sonnet]` `.claude/skills/team-run/SKILL.md`, brief stage, one bullet: "`brief.mjs` exit 4 (`advisory-unreadable`):
   no build. Write the printed `ownerQuestion` to `<repo>/.team/run/<slug>/why.txt`, then
   `node scripts/team/hold.mjs <slug> --repo <wt> --kind direction --why-file <that file>`, remove the worktree, next
   card. Never ask for the details on the board." `.claude/skills/ship/SKILL.md` step 6b: replace "the gate already
   commented the findings on the card, so the next attempt has them" with "the gate commented the private advisory's id
   on the card, so the next attempt's brief fetches it". Done: `grep -n "advisory" .claude/skills/team-run/SKILL.md .claude/skills/ship/SKILL.md` shows both.
9. `[sonnet]` `.github/workflows/security.yml`: the two `env` lines of section 2; header comment: the weekly ticket is
   "public: counts and the advisory id; the details are in a private draft advisory", the gate branch "comments the
   advisory id on its ticket". Done: the `git diff … | grep -c` check of section 5 prints `0`, and the diff adds exactly
   two non-comment lines.
10. `[sonnet]` `docs/security/README.md`: table row "Output" and "High/critical", section "Where state lives" (details
    also in a draft advisory; logs), section "The ticket and the fix" rewritten (advisory first, then the ticket; what the
    ticket holds; how the pipeline reads it; gate comment), new short section "The advisory token"
    (`SECURITY_ADVISORY_TOKEN`, the permission, where it must be set, what happens without it, orphan and `[test]`
    drafts are closed by hand), "Running it by hand" (the `--findings` dry run), "Tuning false positives" item 1
    (fingerprints are in the advisory and the ticket's Source). Then `grep -rn "what to fix and where\|what to fix, not how" docs .github scripts/security`
    and correct each sentence that describes the weekly ticket or the gate comment. Done: that grep shows no sentence
    claiming the board names files.
11. `[sonnet]` `build-report.json`: `assumed` lists (1) the owner question of section 1 was filed or must be filed,
    (2) `docs/CREDENTIALS.md` gets its row when the token exists, (3) follow-up R7 (PR comment), (4) follow-up: closing
    an advisory when its findings are resolved, (5) the `node --test scripts/security/` form in the card fails on Node
    22 for a reason unrelated to this change; the glob form was run. Done: the file exists with the four keys.

Self-review: every scope line maps to a step (run.mjs 6, report.mjs 3, build-stage readers 7–8, workflow 9, tests 2/4,
README 10; team-direct needs no change and the readers table says why). Out-of-scope files are untouched. Where the card
could be read two ways the plan picks: one advisory per run (not per group); the dry run prints the advisory body
except in Actions; no `docs/CREDENTIALS.md` row before the token exists; the gate comment is in, the PR comment is out.
