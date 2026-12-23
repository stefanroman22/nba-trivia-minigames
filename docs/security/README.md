# Security agent

One agent, two modes, one workflow: `.github/workflows/security.yml` → `scripts/security/run.mjs`.

| | Weekly (mode A) | PR to `main` (mode B) |
|---|---|---|
| When | once a week, the week starting Fridays 12:00 Europe/Amsterdam: crons Fri 11:05 and 15:35 UTC; GitHub fires them hours late, so a trigger runs whenever it arrives unless `findings.json` already holds an ok weekly run of that slot (`lib/slot.mjs plan`, DST-safe; a `partial` run is retried by the next trigger). Or "Run workflow" (always runs, no slot) | every PR to `main`; the promote job (`dev-ci.yml`, via `workflow_call`); the pipeline's `security-gate/<slug>` push before a `Target = main` ship |
| Scope | whole repo; gitleaks over the **full git history** of every branch | the diff against `main` only (gitleaks: the lines the PR adds, plus the PR's commits; osv: what the PR's lockfile changes introduce) |
| Config | the checkout's | `.security/*` and `.gitleaks.toml` **from the merge base**: a PR cannot mute or re-scope its own findings (its config change counts after merge) |
| Output | only when something is new: ONE private draft repository security advisory with the details, then ONE public board ticket (To Do) naming it, for the team pipeline; one inbox item for the owner when a credential leaked; one run record (division `security`, name `security-weekly`) every run | commit status `security/pr-scan` (required on `main`), one PR comment edited in place — never a ticket; on a pipeline `security-gate/<slug>` push, a private draft advisory and one comment naming it on its ticket |
| High/critical, confidence ≥ 8 | in the advisory (the ticket has the counts) | status fails → the team pipeline's direct mode fixes the branch → re-scan; max 2 auto-fix rounds, then a human |
| Medium/low, confidence ≥ 8 | in the advisory (the ticket has the counts) | PR comment + recorded in the state; the next weekly advisory carries them |

## Detectors
- **gitleaks** v8.21.2 (`.gitleaks.toml`, shared with `dev-ci.yml`'s tree scan) — secrets.
- **osv-scanner** v2.6.0 — dependency CVEs, one finding per locked package version (all its advisories), grouped per lockfile.
- **Claude security review** — headless `claude -p` on the `CLAUDE_CODE_OAUTH_TOKEN` subscription token (no API
  key, no per-token cost), read-only tools, prompt + `.security/scan-instructions.md`. Model: `fable` weekly, `opus`
  on PRs. The `anthropics/claude-code-security-review` action was not used because it needs a paid Anthropic API key.

Every finding is normalised (`scripts/security/lib/finding.mjs`): fingerprint, tool, rule, category, severity,
confidence 1-10, file/line, exploit path (source → sink), fix steps, acceptance, how to verify, root cause.
**Fingerprint** = `sha256(rule + file + sha256(normalised code context))`, 16 hex — no line number, so it survives code
moving. Context: the sink line (Claude; located in the file from the snippet the model copies), `package@version`
(osv), the secret's hash (gitleaks; the value itself is never stored). Only confidence ≥ 8 counts anywhere.
**A fingerprint is not opaque.** It is unsalted, so whoever has the repository can hash a guess (rule × file × a line
of that file) and compare it with the fingerprints in clear on the public ticket's Source and on `security-state`: that
confirms which file and line a finding is about. Accepted for now (the ticket's Source and `mapTickets` need them);
follow-up: key the fingerprint with `SECURITY_STATE_KEY` (an HMAC) so it can no longer be checked from outside.

## Where state lives
Branch **`security-state`** (orphan, never merge it), file `findings.json`: one entry per fingerprint with
`status` open/resolved, first/last seen, `source` weekly/pr, the board `ticket` id, and `details` (the full finding)
**AES-256-GCM encrypted with the repo secret `SECURITY_STATE_KEY`** — the repo is public, so nothing readable about a
vulnerability sits in a branch. Written through check-core's store (`scripts/check-core/lib/state-store.mjs`:
fetch → apply → fast-forward push, never force), so the weekly run and PR runs never clobber each other.
- new = not in the state (or resolved before) → ticketed; open with a ticket → not re-ticketed (unless that ticket is
  **Done** and the finding is re-reported: re-ticketed as reopened); open but not re-reported → stays open while its sink
  line is still in the file (the model is not deterministic), at most 3 runs in a row, never re-ticketed from there; gone →
  resolved. A leaked secret still in old history whose ticket is Done becomes `closed` (rotated, not purged: the owner's
  call) and is not re-ticketed; a new leak has a new fingerprint. A detector that failed leaves its entries alone.
- In clear the branch holds only fingerprint, tool, status, dates and the ticket id; everything else is in `details`.
- Lose the key → details become unreadable; set a new `SECURITY_STATE_KEY` and delete the branch: the next run re-tickets
  what is open once.
- Test runs use `security-state-test` (a push to `ci-test/security-weekly*`, PRs to `ci-test/security-main`).
- What to fix and where (files, titles, fix steps, acceptance, verify) is in a **private draft repository security
  advisory** (below), never on the board. The ticket, the gate comment, the inbox item and the run record carry counts,
  severities and advisory ids only.
- Logs show counts and advisory ids only, never an advisory's text; raw output stays in `$RUNNER_TEMP` (no artifacts).
  PR comments omit exploit paths.

## The ticket and the fix
The board (`team-state`) is public, so a finding's details never go on it. A weekly run with new findings:
1. **Advisory first.** `weeklyAdvisories()` (`lib/report.mjs`) renders the details: one section per root-cause group,
   most severe first, with affected files (`file:line`; a leaked secret by file only, no line, no commit), owner actions
   for leaked secrets (revoke/rotate at the provider, purge from history, update docs/CREDENTIALS.md), numbered fix
   steps that name files (1..N across the run: the pipeline's plan), acceptance criteria and the test to add; no exploit
   path, no code. `lib/advisory.mjs` creates it as a **draft** repository security advisory (`gh api POST
   repos/…/security-advisories`, body on stdin), readable only by the repository admins and whoever holds the token.
   One per run; a run whose text passes 60 000 characters is split into parts ("part i of k"). A draft is never
   published (the request has no `state`, an answer that is not a draft is refused, nothing PATCHes).
2. **Then the ticket.** `[security] Weekly scan <date>: …`, Source `security-check fp:… run:…`, Target `dev`, Priority P0
   when anything is high+, filed with `board.mjs create-card --body-file`. The body holds only the date, the counts by
   severity, one line `Security advisory (private): <GHSA id>` per advisory and the work order (and the fingerprints in
   the Source, which are not opaque: see Detectors). `weeklyTicket()` throws
   without an advisory id, and the ticket is created only after every advisory exists, so no failure path can put the
   details on the board instead.
3. **No advisory, no ticket (fail closed).** No `SECURITY_ADVISORY_TOKEN`, or the API refuses: the run files nothing,
   the findings stay new in the state (the next run retries), the run is `partial`, and the owner gets one inbox
   question (`advisoryTokenItem`, key `security-advisory-token`) naming the token to create. An advisory created before
   a later one or the ticket failed is logged by id as an orphan: close it by hand (the API cannot delete one).

**How the pipeline reads it.** `scripts/team/brief.mjs` finds the `Security advisory (private):` lines in the card (and,
for a `Target = main` card, in its ticket comments), reads each advisory with the read-only `SECURITY_ADVISORY_READ_TOKEN` (environment or
`.env.team`; nothing else, no ambient `gh` login), writes the text to `.team/run/<slug>/advisory.md` (git-ignored, never
committed), takes the plan from its numbered steps and adds a `## Private security advisory` section to the brief that
says where the text may not be copied (board, comments, inbox, notes, PR, build-report.json: write "advisory <id>, group
<n>"). It cannot read it and no earlier copy exists → `brief.mjs` exits 4 and the team-run holds the card with an owner
question; it is never built blind. Residual, accepted: the fix commit itself is public on `dev` before `main` has it.

**Gate comment.** A pipeline `security-gate/<slug>` push that fails puts its blocking findings (title, location, fix
steps, acceptance) into a draft advisory (`gateAdvisory`) and comments only the count, the severities and the advisory
line on the card (`gateComment`). Without an advisory the comment says the details could not be stored privately and
to re-run the gate once the advisory token is set (they are stored nowhere else: blocking gate findings never reach the
state); `brief.mjs` then exits 4 and the card is held for the owner. Only the newest gate comment counts.

A leaked secret also opens **one inbox item for the owner** (`notify.mjs needs-you`) naming the advisory:
revoke/rotate at the provider, then purge from history (a force-push the pipeline never does); deleting the literal from
the code is not a fix. Ticket ids recorded before the board (Notion page ids) are mapped to the board ticket that carries
their fingerprint, or count as Done when none does (`lib/state.mjs mapTickets`). Not changed: the PR comment still names
location and fix steps of the PR's own diff (a reviewer needs them), and direct mode (`team-direct`) reads its local
fix spec, not the board.

**Run record.** Every weekly run ends with one record (the admin page): `ok` and, in a normal week, "The weekly security
scan found nothing new, 2 earlier findings are still open and 1 was fixed since the last scan."; `partial` when a detector
failed or the ticket could not be filed; `failed` when the run crashed or the job stopped early (a workflow fallback step).
A trigger whose slot already ran ok writes nothing.

On a PR the fix runs through the pipeline's **direct mode** (no board): `scripts/team/direct.mjs` writes the card/
classify/brief files the pipeline always uses, and the `team-direct` skill runs build (opus engine) → `verify.mjs` →
fable code review on the PR branch. Only for same-repo PRs by OWNER/MEMBER/COLLABORATOR; a fork PR gets no secrets
(deterministic scan only, no status) and needs the owner. The PR job is split so agents never share a process tree with
a write token:
1. **Scan (and auto-fix)** — env: `CLAUDE_CODE_OAUTH_TOKEN` only. Scans; for blockers runs the fix, reverts any change to
   the scan's own config/tooling (`.security/`, `.gitleaks.toml`, `.github/`, `scripts/security/`, `.claude/`), commits
   `security: auto-fix round N` locally, re-scans; writes a result file. The review itself gets Read/Grep/Glob only.
2. **Report** — runs from a fresh checkout of the tooling made after step 1 (nothing the agents changed runs here), fetches
   the scanned commits from step 1's checkout, re-checks that the auto-fix commits leave the protected paths alone, pushes
   with `GITHUB_TOKEN` (hooks off), sets the status on the final commit, edits the PR comment, records medium/low.
Max 2 auto-fix rounds in a row (counted from the branch's last human commit), then a human. A secret that only lives in
an earlier commit of the PR (removed since) does not block — a commit cannot fix it — but is reported (rotate it) and
goes to the advisory. Residual risk, accepted: a same-uid agent on the runner could still tamper with runner state;
auto-fix only runs for authors who can already push workflows with these secrets themselves.

## The advisory tokens
Two fine-grained personal access tokens, resource owner stefanroman22, repository access "Only select repositories" →
nba-trivia-minigames (Metadata: Read-only is added by GitHub). The workflow's `GITHUB_TOKEN` cannot be granted either
permission (no `permissions:` key maps to it, and an unknown key would make `security.yml` invalid, so nothing in
`permissions:` changes).
- **`SECURITY_ADVISORY_TOKEN`**, "Repository security advisories: **Read and write**": creates the drafts. **The Actions
  secret only** (the weekly scan, and the PR job's Report step on gate branches only). Never in the pipeline's
  environment or `.env.team`: agents there have a shell, and write permission can PATCH a draft to published.
  `run.mjs` takes it out of `process.env` at start and strips it from every agent's environment; only its own `gh`
  child gets it, as `GH_TOKEN`. Without it (or refused) the weekly scan files no ticket and reports `partial` every
  week, and the owner gets one question ("create" or "refused" with gh's status line).
- **`SECURITY_ADVISORY_READ_TOKEN`**, "Repository security advisories: **Read-only**": the pipeline's environment or
  `.env.team`, read by `brief.mjs` only. Without it every security card is held (exit 4) with an owner question.
- `[test]` drafts from the `ci-test/security-weekly**` push (the only end-to-end proof that the write token works) and
  orphan drafts are closed by hand in the repository's Security tab.
- Their rows in docs/CREDENTIALS.md are written in the commit that follows their creation (expiry date, rotation).

## Required on `main`
The repository ruleset **"security-pr-scan on main"** requires the status `security/pr-scan` on every commit that reaches
`main` (a push without it is refused, `GH013`); repository admins can bypass it only through a pull request (to merge one
that needs a human). It is created **disabled**: `main`'s current promote job and ship skill push without the gate, so it
must be switched on right after the promotion that brings this tooling to `main`:
`gh api -X PUT repos/stefanroman22/nba-trivia-minigames/rulesets/<id> -f enforcement=active`
(`gh api repos/stefanroman22/nba-trivia-minigames/rulesets` lists the id). To re-run the end-to-end PR test, create
the same rule on `refs/heads/ci-test/security-main`, push a branch with a planted finding and open a PR to it. The two direct pushes to `main` go through it:
the promote job opens a dev → main PR, runs this gate and pushes exactly the scanned commit; the ship skill's
`Target = main` path pushes `security-gate/<slug>` and waits (`scripts/security/wait-status.mjs`) before pushing `main`.

## Tuning false positives
1. **One finding** → add its fingerprint (in the advisory, the ticket's Source, the PR comment and `findings.json`) to `.security/ignore.json`
   with a `reason` (required) and optionally `until` (ISO date; it reports again after).
2. **A class of LLM findings** → edit `.security/scan-instructions.md` (the exclusions / severity / confidence rules).
3. **A gitleaks rule or path** → `.gitleaks.toml` allowlist, with a comment saying why. Never for a real secret.
4. The bar itself is `MIN_CONFIDENCE` in `scripts/security/lib/finding.mjs` (8).

## Running it by hand
- Weekly: Actions → Security → Run workflow (`board`: live / backlog / dry, `state_branch`, `llm`, `force`).
- Locally (needs `gitleaks`, `osv-scanner`, `claude` on PATH, or `GITLEAKS_BIN` / `OSV_SCANNER_BIN`):
  `node scripts/security/run.mjs weekly --board dry --llm off` (nothing written) ·
  `node scripts/security/run.mjs weekly --board dry --findings scripts/security/fixtures/weekly-sample.json` (offline,
  no detector, no store: prints the public ticket and then each advisory body separately; in Actions,
  `GITHUB_ACTIONS=true`, the advisory body is written to `$RUNNER_TEMP` and not printed; `--findings` with any other
  `--board` exits 2) ·
  `node scripts/security/run.mjs pr --base origin/main --branch <b> --status off --fix off`.
- Tests: `node --test "scripts/security/*.test.mjs"` (the glob form: on Node 22 `node --test scripts/security/` runs the
  directory as one file and fails).
