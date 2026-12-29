---
id: "t-20261229-ui-check-rule-check-marks-sit-off"
title: "[ui-check] Rule check marks sit off-centre in their round badges (username and password rules)"
status: "To Do"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "main"
source: "ui-check fp:6d51b20ca17e ids:UIC-20261229-1109-001 run:20261229-1109"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-29T11:42:51.422Z"
updatedAt: "2026-12-29T11:42:51.422Z"
doneAt: ""
---
UI check run 20261229-1109 (prod build · code main@843345e) found 1 open finding(s) that share files or acceptance checks, so they are fixed together by frontend-engine. Target: main.
## Findings
### UIC-20261229-1109-001 · Rule check marks sit off-centre in their round badges (username and password rules)
minor · frontend · visual · route /profile · viewports phone-390, desktop-1366 · state: editing the username, "bad name!" typed
Current: The check, cross and dash (13×13 px) sit in the top left corner of their 18×18 px badge, about 2.5 px off centre both ways. The badge computes display: block, so its align-items / justify-content: center do nothing.
Expected: Each mark is centred in its 18×18 px badge, in every state (ok, bad, pending).
Evidence: check AC-PROFILE-01 · computed display of .pw-rule-icon block (flex needed for its centring) @phone-390; computed display of .pw-rule-icon block (flex needed for its centring) @desktop-1366 · selector .ps-note-slot li.pw-rule.is-bad .pw-rule-icon
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261229-1109/sheets/AC-PROFILE-01.jpg
- shot (run dir): shots/AC-PROFILE-01/account@phone-390-invalid-chars.jpg
- shot (run dir): shots/AC-PROFILE-01/account@desktop-1366-invalid-chars.jpg
Files:
- src/components/PasswordRules.tsx:10 — puts pw-rule-icon on SwapText itself; same line on main and dev
- src/components/motion/SwapText.tsx:152 — sets an inline display: inline-block, which beats the class
- src/styles/Modal.css:312 — .pw-rule-icon { display: inline-flex; align-items: center; justify-content: center } is overridden (line 353 on main)
How to fix:
- Change: In RuleIcon (src/components/PasswordRules.tsx) render a plain <span className="pw-rule-icon"> as the badge and put <SwapText swapKey={state}> with the svg inside it, without the class. The badge then keeps its flex centring and stays still while only the mark swaps.
- Change: Leave SwapText.tsx and the CSS as they are.
- Reuse: SwapText in src/components/motion/SwapText.tsx
- Rules: UI-21
Acceptance:
- The mark is centred in its badge in the ok, bad and pending states
- The sign-up form (username and password rules) uses the same component and shows the same centred marks
- assertion #1: solo · phone-390 · `/profile` · click .ps-row:has(#ps-username) button.ps-link-btn → fill #ps-username bad name! → wait 1000 ⇒ count .ps-note-slot li.pw-rule.is-bad .pw-rule-icon == 1; minSize .ps-note-slot li.pw-rule.is-bad .pw-rule-icon 18 18; style .ps-note-slot li.pw-rule.is-bad .pw-rule-icon align-items center; style .ps-note-slot li.pw-rule.is-bad .pw-rule-icon display flex
- assertion #2: solo · desktop-1366 · `/profile` · click .ps-row:has(#ps-username) button.ps-link-btn → fill #ps-username bad name! → wait 1000 ⇒ count .ps-note-slot li.pw-rule.is-bad .pw-rule-icon == 1; minSize .ps-note-slot li.pw-rule.is-bad .pw-rule-icon 18 18; style .ps-note-slot li.pw-rule.is-bad .pw-rule-icon align-items center; style .ps-note-slot li.pw-rule.is-bad .pw-rule-icon display flex
- verify: node scripts/ui-check/verify.mjs UIC-20261229-1109-001 --from <attached findings.json> --mode dev
## Pipeline
- Engine protocol: "Fixing a UI-check finding" in .claude/agents/frontend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- 6d51b20ca17e = alignment|/profile|.ps-note-slot li.pw-rule.is-bad .pw-rule-icon
