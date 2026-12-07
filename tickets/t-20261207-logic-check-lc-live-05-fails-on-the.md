---
id: "t-20261207-logic-check-lc-live-05-fails-on-the"
title: "[logic-check] LC-LIVE-05 fails on the live site: google landing JS (21 chunks, 0 loaded on demand) on /: client id 504454176332-ut7po2glf32fv3dajltgnb5ah…"
status: "Done"
priority: "P1"
category: "CI/CD"
difficulty: "standard"
target: "main"
source: "logic-check fp:3850f44ffe0b ids:UIC-20261207-0859-logic-001 run:20261207-0859-logic"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: "26faebeda7db7fc8c4fd89075684674f1258f1a6"
model: ""
createdAt: "2026-12-07T09:00:03.119Z"
updatedAt: "2026-12-07T09:15:59.711Z"
doneAt: "2026-12-07T09:15:41.836Z"
---
Logic check run 20261207-0859-logic (prod build · code .@8685153) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by backend-engine. Target: main.
## Findings
### UIC-20261207-0859-logic-001 · LC-LIVE-05 fails on the live site: google landing JS (21 chunks, 0 loaded on demand) on /: client id 504454176332-ut7po2glf32fv3dajltgnb5ah…
major · ci · live · route / · viewports api
Current: google landing JS (21 chunks, 0 loaded on demand) on /: client id 504454176332-ut7po2glf32fv3dajltgnb5aho65er7i.apps.googleusercontent.com not found
Expected: the client id from the source shipped in the landing page's JS
Evidence: check LC-LIVE-05 · selector LC-LIVE-05
Files:
- src/components/LogInSignUp.tsx — GoogleOAuthProvider clientId
- scripts/logic-check/specs/live/live.spec.mjs — the probe (LC-LIVE-05); the cause is the live deploy, its config or its data
How to fix:
- Change: Find why the live site fails LC-LIVE-05 (deploy, config or published data), fix it on main, and confirm with `node scripts/logic-check/run.mjs --suite live --only LC-LIVE-05` after the deploy.
Acceptance:
- LC-LIVE-05 passes on the live site (confirmed by the live cron after promotion)
- check LC-LIVE-05 @ live passes
- verify: node scripts/ui-check/verify.mjs UIC-20261207-0859-logic-001 --from <attached findings.json> --mode dev
## Pipeline
- Engine protocol: "Fixing a Logic-check finding" in .claude/agents/backend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- 3850f44ffe0b = lc-live|/|LC-LIVE-05
