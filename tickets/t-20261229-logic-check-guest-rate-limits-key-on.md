---
id: "t-20261229-logic-check-guest-rate-limits-key-on"
title: "[logic-check] Guest rate limits key on the client-supplied X-Forwarded-For (NUM_PROXIES unset): owner decision"
status: "To Do"
priority: "P2"
category: "CI/CD"
difficulty: "standard"
target: "main"
source: "logic-check fp:5850dbc01b06 ids:UIC-20261229-1108-logic-001 run:20261229-1108-logic"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-29T11:39:11.316Z"
updatedAt: "2026-12-29T11:39:11.316Z"
doneAt: ""
---
Logic check run 20261229-1108-logic (prod build · code main@843345e) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by backend-engine. Target: main.
## Findings
### UIC-20261229-1108-logic-001 · Guest rate limits key on the client-supplied X-Forwarded-For (NUM_PROXIES unset): owner decision
minor · ci · security · route /api/signup/ · viewports api
Current: left out: the board is public; reproduce it from the acceptance checks and the files below
Expected: A guest is keyed on the address the host's proxy saw: the 11th sign-up POST from one machine within the hour is throttled (429), whatever X-Forwarded-For it sends.
Evidence: check - · 11 POST /api/signup/ with distinct X-Forwarded-For → 11 × 400, 0 × 429 · selector x-forwarded-for
Files:
- backend/backend/settings.py:160 — REST_FRAMEWORK: no NUM_PROXIES, so DRF uses the whole X-Forwarded-For header as the guest ident
- backend/backend/throttles.py — the UserRateThrottle subclasses (auth-login, auth-signup, auth-refresh, …) that key guests by that ident
- scripts/logic-check/notes/logic.md — "Owner advisories": safe only behind a proxy that overwrites the header
How to fix:
- Change: Owner decision first: Django runs behind the host's proxy; set REST_FRAMEWORK NUM_PROXIES from an env var (0 locally = REMOTE_ADDR, the host's proxy count in production) so DRF takes the hop the proxy appended.
- Change: This ends the per-request X-Forwarded-For technique Logic Check's auth and signup suites use to stay off the real 10/h sign-up and 30/h login buckets (scripts/logic-check/lib/auth.mjs clientIp, notes/logic.md): plan their budget in the same change.
- Rules: AUTH-9, BE-19
Acceptance:
- From one machine, the 11th sign-up POST within the hour answers 429 even though each POST sends a different X-Forwarded-For (the first 10 answer 400 "All fields are required.").
- assertion #1: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #2: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #3: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #4: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #5: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #6: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #7: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #8: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #9: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #10: api guest · POST `/api/signup/` {} ⇒ status 400
- assertion #11: api guest · POST `/api/signup/` {} ⇒ status 429
- verify: node scripts/ui-check/verify.mjs UIC-20261229-1108-logic-001 --from <attached findings.json> --mode dev
## Pipeline
- Engine protocol: "Fixing a Logic-check finding" in .claude/agents/backend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- 5850dbc01b06 = advisory|/api/signup|x-forwarded-for
