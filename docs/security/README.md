# Security agent

One agent, two modes, one workflow: `.github/workflows/security.yml` → `scripts/security/run.mjs`.

| | Weekly (mode A) | PR to `main` (mode B) |
|---|---|---|
| When | once a week, the week starting Fridays 12:00 Europe/Amsterdam: crons Fri 11:05 and 15:35 UTC; GitHub fires them hours late, so a trigger runs whenever it arrives unless `findings.json` already holds an ok weekly run of that slot (`lib/slot.mjs plan`, DST-safe; a `partial` run is retried by the next trigger). Or "Run workflow" (always runs, no slot) | every PR to `main`; the promote job (`dev-ci.yml`, via `workflow_call`); the pipeline's `security-gate/<slug>` push before a `Target = main` ship |
| Scope | whole repo; gitleaks over the **full git history** of every branch | the diff against `main` only (gitleaks: the lines the PR adds, plus the PR's commits; osv: what the PR's lockfile changes introduce) |
| Config | the checkout's | `.security/*` and `.gitleaks.toml` **from the merge base**: a PR cannot mute or re-scope its own findings (its config change counts after merge) |
| Output | ONE board ticket (To Do) for the team pipeline, only when something is new; one inbox item for the owner when a credential leaked; one run record (division `security`, name `security-weekly`) every run | commit status `security/pr-scan` (required on `main`), one PR comment edited in place — never a ticket; on a pipeline `security-gate/<slug>` push, one comment on its ticket |
| High/critical, confidence ≥ 8 | in the ticket | status fails → the team pipeline's direct mode fixes the branch → re-scan; max 2 auto-fix rounds, then a human |
| Medium/low, confidence ≥ 8 | in the ticket | PR comment + recorded in the state; the next weekly ticket carries them |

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
- Logs show counts only; raw output stays in `$RUNNER_TEMP` (no artifacts). PR comments omit exploit paths.

## The ticket and the fix
The weekly ticket (`[security] Weekly scan <date>: …`, Source `security-check fp:… run:…`, Target `dev`, Priority P0 when
anything is high+) is filed with `board.mjs create-card --body-file`. The board is public, so the ticket says what to
fix and where, never how it is abused: one section per root-cause group, most severe first, with affected files,
numbered fix steps that name files (the pipeline's brief takes them as the plan), acceptance criteria and the test to
add; no exploit path, no attachment, and a leaked secret is named by file only (no line, no commit). The full details
stay encrypted in `security-state`. A leaked secret also opens **one inbox item for the owner** (`notify.mjs needs-you`):
revoke/rotate at the provider, then purge from history (a force-push the pipeline never does); deleting the literal from
the code is not a fix. Ticket ids recorded before the board (Notion page ids) are mapped to the board ticket that carries
their fingerprint, or count as Done when none does (`lib/state.mjs mapTickets`).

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
goes to the weekly ticket. Residual risk, accepted: a same-uid agent on the runner could still tamper with runner state;
auto-fix only runs for authors who can already push workflows with these secrets themselves.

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
1. **One finding** → add its fingerprint (in the ticket, PR comment and `findings.json`) to `.security/ignore.json`
   with a `reason` (required) and optionally `until` (ISO date; it reports again after).
2. **A class of LLM findings** → edit `.security/scan-instructions.md` (the exclusions / severity / confidence rules).
3. **A gitleaks rule or path** → `.gitleaks.toml` allowlist, with a comment saying why. Never for a real secret.
4. The bar itself is `MIN_CONFIDENCE` in `scripts/security/lib/finding.mjs` (8).

## Running it by hand
- Weekly: Actions → Security → Run workflow (`board`: live / backlog / dry, `state_branch`, `llm`, `force`).
- Locally (needs `gitleaks`, `osv-scanner`, `claude` on PATH, or `GITLEAKS_BIN` / `OSV_SCANNER_BIN`):
  `node scripts/security/run.mjs weekly --board dry --llm off` (nothing written) ·
  `node scripts/security/run.mjs pr --base origin/main --branch <b> --status off --fix off`.
- Tests: `node --test "scripts/security/*.test.mjs"`.
