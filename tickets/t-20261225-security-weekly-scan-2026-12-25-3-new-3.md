---
id: "t-20261225-security-weekly-scan-2026-12-25-3-new-3"
title: "[security] Weekly scan 2026-12-25: 3 new (3 medium)"
status: "To Do"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "security-check fp:735d9ae87361b622,437aea7dd19ccf58,06ed9fb6299f7e27 run:gh-51823244560"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-25T17:44:16.331Z"
updatedAt: "2026-12-25T17:44:16.331Z"
doneAt: ""
---
## Security scan 2026-12-25: 3 new finding(s) — 3 medium
Weekly full-repository security scan (gitleaks over the full git history, osv-scanner on the lockfiles, Claude security review with .security/scan-instructions.md), run https://github.com/stefanroman22/nba-trivia-minigames/actions/runs/51823244560. Only findings with confidence ≥ 8 that are not already ticketed; groups are one root cause each, most severe first. This ticket is public: it names what to fix and where; each finding's full details (how it is reached, the code) stay encrypted on the branch security-state. See docs/security/README.md.
Work order: fix the groups top to bottom, one commit is fine. Every step below names its file. Do not weaken a check to make a finding disappear; a false positive goes into .security/ignore.json with a reason instead.
## 1. [MEDIUM] pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `backend/requirements-pipeline.txt` — pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception [medium, confidence 8, fp 735d9ae87361b622]
### Fix steps
1. No fixed version is published for pillow@13.0.0: replace it, or confirm the vulnerable API is unused and mute the fingerprint in .security/ignore.json with that reason.
### Acceptance criteria
- osv-scanner reports none of the packages above in `backend/requirements-pipeline.txt`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 735d9ae87361b622.
### How to verify (test to add)
- The tests of the area `backend/requirements-pipeline.txt` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 2. [MEDIUM] pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `backend/requirements.txt` — pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception [medium, confidence 8, fp 437aea7dd19ccf58]
### Fix steps
2. No fixed version is published for pillow@13.0.0: replace it, or confirm the vulnerable API is unused and mute the fingerprint in .security/ignore.json with that reason.
### Acceptance criteria
- osv-scanner reports none of the packages above in `backend/requirements.txt`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 437aea7dd19ccf58.
### How to verify (test to add)
- The tests of the area `backend/requirements.txt` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 3. [MEDIUM] pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `moderation_service/requirements.txt` — pillow@13.0.0: Pillow: ImageMath integer division and modulo can trigger a hardware exception [medium, confidence 8, fp 06ed9fb6299f7e27]
### Fix steps
3. No fixed version is published for pillow@13.0.0: replace it, or confirm the vulnerable API is unused and mute the fingerprint in .security/ignore.json with that reason.
### Acceptance criteria
- osv-scanner reports none of the packages above in `moderation_service/requirements.txt`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 06ed9fb6299f7e27.
### How to verify (test to add)
- The tests of the area `moderation_service/requirements.txt` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
