---
id: "t-20261208-security-findings-details-in-private"
title: "Security findings: details in private repository advisories, not on the public board"
status: "To Do"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "review/security-findings-details-in"
commit: ""
model: "opus · medium"
createdAt: "2026-12-08T08:01:39.515Z"
updatedAt: "2026-12-22T07:36:59.558Z"
doneAt: ""
---
## Goal
A security finding's details (affected file and line, title, fix steps, acceptance and verify lines) are no longer readable on the public board: they go into a private GitHub repository security advisory (draft) that only the owner and the pipeline can read, and the public ticket says only that a security fix is due, its severity, and which advisory holds it.

## Context
The owner, answering the inbox item "Move the board to a private repository?":

```
No, but move security findings to private advisories
```

The board stays on the public branch `team-state`. Today `scripts/security/run.mjs` files one weekly ticket whose body comes from `weeklyTicket()` in `scripts/security/lib/report.mjs`: per group it lists the affected `file:line`, the finding title, numbered fix steps, acceptance criteria and a verify test, publicly, until the fix ships. The full finding (how it is reached, the code) already stays encrypted on the branch `security-state`. PR-mode runs and `team-direct` (the security gate's auto-fix) also read findings: check `docs/security/README.md` and `.claude/skills/team-direct/SKILL.md` for every reader.

GitHub's repository security advisories API: `POST /repos/{owner}/{repo}/security-advisories` creates a draft advisory visible only to admins and collaborators added to it; `GET` reads it back.

## Scope
In: `scripts/security/run.mjs` and `scripts/security/lib/report.mjs`: per run, one draft advisory per group (or one per run) holding what the public ticket holds today; the public ticket body keeps the date, counts by severity, the advisory id(s) and the work order, with no file path, line, title or fix step. Whatever the build stage reads for a security ticket (the brief, `team-direct`) fetches the advisory text. `.github/workflows/security.yml` permissions as needed. Tests beside `scripts/security/report.test.mjs`. `docs/security/README.md`.
Out: the detectors and their confidence threshold, the encrypted `security-state` store, every non-security ticket, existing tickets already on the board.

## Constraints
- CI and security handling are owner-only surfaces: the change is held for the owner at review and reaches production only when he promotes.
- If the workflow's `GITHUB_TOKEN` cannot create or read repository security advisories and a personal access token is needed, stop and file one owner question naming the exact permission (a secret is his to create; docs/CREDENTIALS.md gets the new row in the same commit once it exists).
- A leaked-secret finding keeps today's owner actions (revoke, purge history), in the advisory rather than the public ticket.

## Done when
- `node --test scripts/security/` passes, including a test that the public ticket body for a sample run contains no file path, line number, finding title or fix step, and does contain the advisory id(s) and severity counts.
- A dry run (`node scripts/security/run.mjs` in its dry board mode, per `docs/security/README.md`) prints the public ticket and the advisory body separately, and only the advisory body names files.
