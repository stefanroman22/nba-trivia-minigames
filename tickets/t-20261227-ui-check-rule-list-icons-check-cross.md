---
id: "t-20261227-ui-check-rule-list-icons-check-cross"
title: "[ui-check] Rule-list icons (check, cross, dash) sit in the top-left of their circles"
status: "To Do"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "main"
source: "ui-check fp:282dce38b560 ids:UIC-20261227-0700-001 run:20261227-0700"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-27T09:01:22.476Z"
updatedAt: "2026-12-27T09:01:22.476Z"
doneAt: ""
---
UI check run 20261227-0700 (prod build · code main@843345e) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by frontend-engine. Target: main.
## Findings
### UIC-20261227-0700-001 · Rule-list icons (check, cross, dash) sit in the top-left of their circles
minor · frontend · visual · route /profile · viewports phone-390, tablet-768, desktop-1366 · state: Sign up tab, text typed in the password or username field (also the new-name pane after a first Google sign-in, and Change username on /profile)
Current: The 13 px icon sits against the top-left of its 18 px circle, about 2.5 px off centre both ways: SwapText sets display: inline-block inline, which beats the display: inline-flex and centring of .pw-rule-icon (computed display is "block").
Expected: The icon is centred in its circle in all three states (met, not met, checking); the circle computes to display: flex.
Evidence: check AC-SIGNUP-01 · computed display of .pw-rule-icon block (flex expected) @phone-390; circle / icon size in the source 18 px / 13 px · selector .pw-rule-icon
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/runs/20261227-0700/shots/AC-SIGNUP-01/account@phone-390-username-reserved.jpg
- shot (run dir): shots/AC-GOOGLE-02/account@tablet-768-google-name.jpg
- shot (run dir): shots/AC-GOOGLE-02/account@desktop-1366-google-name.jpg
Files:
- src/components/PasswordRules.tsx:10 — passes pw-rule-icon to SwapText, so the circle itself gets the inline display
- src/styles/Modal.css:353 — .pw-rule-icon asks for inline-flex centring that never applies
- src/components/motion/SwapText.tsx:152 — sets style display: inline-block on the element that carries className
How to fix:
- Change: In PasswordRules.tsx RuleIcon, render <span className="pw-rule-icon"> around <SwapText swapKey={state}> and drop className from SwapText, so the circle stays put and centres the swapping glyph.
- Change: Leave SwapText.tsx unchanged: its inline display is what other callers rely on.
- Reuse: SwapText in src/components/motion/SwapText.tsx
- Reuse: .pw-rule-icon and .pw-rule-icon svg in src/styles/Modal.css
- Rules: UI-34, UI-21
Acceptance:
- .pw-rule-icon computes to display: flex, with its icon centred in the circle
- The icon still swaps through SwapText when a rule changes state
- assertion #1: guest · phone-390 · `/profile` · click @guest.profileLoginBtn → waitFor .modal-panel input[aria-label='Email or username'] → click .modal-panel .seg-item:has-text('Sign up') → waitFor .modal-panel input[aria-label='Username'] → fill .modal-panel input[aria-label='Password'] abc → waitFor .modal-panel .pw-rule-icon >> nth=0 → wait 800 ⇒ count .modal-panel .pw-rule-icon >= 3; style .modal-panel .pw-rule-icon >> nth=0 display flex
- verify: node scripts/ui-check/verify.mjs UIC-20261227-0700-001 --from <attached findings.json> --mode dev
## Pipeline
- Engine protocol: "Fixing a UI-check finding" in .claude/agents/frontend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- 282dce38b560 = alignment|/profile|.pw-rule-icon
