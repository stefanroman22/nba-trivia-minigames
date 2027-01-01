---
id: "t-20270101-logic-check-regression-lc-live-05-fails"
title: "[logic-check] Regression: LC-LIVE-05 fails on the live site: google src/components/LogInSignUp.tsx GoogleOAuthProvider clientId on /: no client id found"
status: "Done"
priority: "P1"
category: "CI/CD"
difficulty: "standard"
target: "main"
source: "logic-check fp:3850f44ffe0b ids:UIC-20270101-0940-logic-001 run:20270101-0940-logic"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: "7efa63be60c37f1130c7f28ce343cea3f1616ca0"
model: ""
createdAt: "2027-01-01T09:41:00.996Z"
updatedAt: "2027-01-01T11:00:17.344Z"
doneAt: "2027-01-01T11:00:17.344Z"
---
Logic check run 20270101-0940-logic (prod build · code .@3ad8d60) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by backend-engine. Target: main.
Regression: these came back after https://github.com/stefanroman22/nba-trivia-minigames/blob/team-state/tickets/t-20261207-logic-check-lc-live-05-fails-on-the.md (Done, commit 26faebe on origin/main).
## Findings
### UIC-20270101-0940-logic-001 · LC-LIVE-05 fails on the live site: google src/components/LogInSignUp.tsx GoogleOAuthProvider clientId on /: no client id found
major · ci · live · route / · viewports api
Current: google src/components/LogInSignUp.tsx GoogleOAuthProvider clientId on /: no client id found
Expected: a <digits>-<id>.apps.googleusercontent.com client id
Evidence: check LC-LIVE-05 · selector LC-LIVE-05
Files:
- src/components/LogInSignUp.tsx — GoogleOAuthProvider clientId
- scripts/logic-check/specs/live/live.spec.mjs — the probe (LC-LIVE-05); the cause is the live deploy, its config or its data
How to fix:
- Change: Find why the live site fails LC-LIVE-05 (deploy, config or published data), fix it on main, and confirm with `node scripts/logic-check/run.mjs --suite live --only LC-LIVE-05` after the deploy.
Acceptance:
- LC-LIVE-05 passes on the live site (confirmed by the live cron after promotion)
- check LC-LIVE-05 @ live passes
- verify: node scripts/ui-check/verify.mjs UIC-20270101-0940-logic-001 --from <attached findings.json> --mode dev
## Pipeline
- Engine protocol: "Fixing a Logic-check finding" in .claude/agents/backend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- 3850f44ffe0b = lc-live|/|LC-LIVE-05
