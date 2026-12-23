---
id: "t-20261218-security-weekly-scan-2026-12-18-4-new-4"
title: "[security] Weekly scan 2026-12-18: 4 new (4 medium)"
status: "Done"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "security-check fp:2fa5bc83f2cf2ab9,522ef8d81f83f876,db782e9452f048b2,cc0a8b4fc625ead6 run:gh-50341278043"
needsOwner: false
paused: false
attempts: 0
branch: "dev"
commit: "f1de1e87e59d26eb65bd2aba1f3c20eb7af4ced1"
model: "opus · medium"
createdAt: "2026-12-18T16:48:50.274Z"
updatedAt: "2026-12-23T12:35:08.127Z"
doneAt: "2026-12-23T12:35:08.127Z"
---
## Security scan 2026-12-18: 4 new finding(s) — 4 medium
Weekly full-repository security scan (gitleaks over the full git history, osv-scanner on the lockfiles, Claude security review with .security/scan-instructions.md), run https://github.com/stefanroman22/nba-trivia-minigames/actions/runs/50341278043. Only findings with confidence ≥ 8 that are not already ticketed; groups are one root cause each, most severe first. This ticket is public: it names what to fix and where; each finding's full details (how it is reached, the code) stay encrypted on the branch security-state. See docs/security/README.md.
Work order: fix the groups top to bottom, one commit is fine. Every step below names its file. Do not weaken a check to make a finding disappear; a false positive goes into .security/ignore.json with a reason instead.
## 1. [MEDIUM] Vulnerable dependencies in package-lock.json (4 packages)
Category dependency · area deps · 4 finding(s) · confidence 8–8
### Affected files
- `package-lock.json` — semver@5.7.2: node-semver has Regular Expression Denial of Service (ReDoS) in range parsing [medium, confidence 8, fp 2fa5bc83f2cf2ab9]
- `package-lock.json` — semver@6.3.1: node-semver has Regular Expression Denial of Service (ReDoS) in range parsing [medium, confidence 8, fp 522ef8d81f83f876]
- `package-lock.json` — semver@7.7.2: node-semver has Regular Expression Denial of Service (ReDoS) in range parsing [medium, confidence 8, fp db782e9452f048b2]
- `package-lock.json` — semver@7.8.5: node-semver has Regular Expression Denial of Service (ReDoS) in range parsing [medium, confidence 8, fp cc0a8b4fc625ead6]
### Fix steps
1. Upgrade semver from 5.7.2 to 7.8.6 or later in `package-lock.json` (`npm install semver@7.8.6` for a direct dependency, an `overrides` entry for a transitive one).
2. Upgrade semver from 6.3.1 to 7.8.6 or later in `package-lock.json` (`npm install semver@7.8.6` for a direct dependency, an `overrides` entry for a transitive one).
3. Upgrade semver from 7.7.2 to 7.8.6 or later in `package-lock.json` (`npm install semver@7.8.6` for a direct dependency, an `overrides` entry for a transitive one).
4. Upgrade semver from 7.8.5 to 7.8.6 or later in `package-lock.json` (`npm install semver@7.8.6` for a direct dependency, an `overrides` entry for a transitive one).
### Acceptance criteria
- osv-scanner reports none of the packages above in `package-lock.json`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 2fa5bc83f2cf2ab9, 522ef8d81f83f876, db782e9452f048b2, cc0a8b4fc625ead6.
### How to verify (test to add)
- The tests of the area `package-lock.json` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
