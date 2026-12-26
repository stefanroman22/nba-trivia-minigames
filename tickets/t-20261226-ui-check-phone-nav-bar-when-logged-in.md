---
id: "t-20261226-ui-check-phone-nav-bar-when-logged-in"
title: "[ui-check] Phone nav bar when logged in: avatar chip 40x38, menu button 38x38 and brand link 38 px tall, under the 44 px touch minimum (+23)"
status: "To Do"
priority: "P1"
category: "frontend"
difficulty: "standard"
target: "main"
source: "ui-check fp:fcb7281884ec,07d415a7450a,0583b18b27d6,fd299b725c0d,bf2a91661f2e,4327c39a06cb,4e5eab787cf2,c1ef7f6afd25,523cb0f552db,b62544a06113,6078f0f176e2,35925c153536,d956abba95c8,d3bb0dbc8ab1,f4de3b45327d,928afdb4feb9,f6021352cac0,208ceeca04f8,0d387bb53a6c,c5d4d08ee139,32777fe5c078,4529613d004c,9c92cd483c81,a98311d7d758 ids:UIC-20261226-1009-001,UIC-20261226-1009-002,UIC-20261226-1009-003,UIC-20261226-1009-004,UIC-20261226-1009-005,UIC-20261226-1009-006,UIC-20261226-1009-007,UIC-20261226-1009-008,UIC-20261226-1009-009,UIC-20261226-1009-012,UIC-20261226-1009-013,UIC-20261226-1009-010,UIC-20261226-1009-011,UIC-20261226-1009-014,UIC-20261226-1009-015,UIC-20261226-1009-016,UIC-20261226-1009-017,UIC-20261226-1009-018,UIC-20261226-1009-019,UIC-20261226-1009-020,UIC-20261226-1009-021,UIC-20261226-1009-022,UIC-20261226-1009-023,UIC-20261226-1009-024 run:20261226-1009"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-26T10:27:30.849Z"
updatedAt: "2026-12-26T10:27:30.849Z"
doneAt: ""
---
UI check run 20261226-1009 (prod build · code main@8099a09) found 24 open finding(s) that share files or acceptance checks, so they are fixed together by frontend-engine (perf budgets: verify in a prod build). Target: main.
## Findings
### UIC-20261226-1009-001 · Phone nav bar when logged in: avatar chip 40x38, menu button 38x38 and brand link 38 px tall, under the 44 px touch minimum
major · frontend · a11y · route /profile · viewports phone-390 · state: logged in, page top
Current: On phone-390 the logged-in avatar chip (button.nav3-user) takes taps in 40x38 px, the menu button (div.nav3-mobile-right.show-md > button.nav-icon-btn) in 38x38 px and the brand link (div.nav3-left > a.nav3-brand) in 178x38 px. Probe confirmed the chip at 40x38. These sit on every page of a phone.
Expected: Each answers a tap in at least 44x44 px on a touch viewport without changing the 38 px drawn bar items (centred ::after of max(100%, 44px)), so AC-PROFILE-01 on account@phone-390 reports none of them.
Evidence: check AC-PROFILE-01 · nav3-user tap area 40×38px @phone-390; nav-icon-btn tap area 38×38px @phone-390; nav3-brand tap area 178×38px @phone-390 · selector div.app-shell > nav.nav3 > div.nav3-mobile-right.show-md > div.nav3-menu-wrap > button.nav3-user
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/AC-PROFILE-01.jpg
- shot (run dir): shots/AC-PROFILE-01/account@phone-390-tap-target-touch-2.jpg
- shot (run dir): shots/AC-PROFILE-01/account@phone-390-tap-target-touch-3.jpg
- shot (run dir): shots/AC-PROFILE-01/account@phone-390-tap-target-touch-1.jpg
Files:
- src/styles/Navigation.css:60 — .nav3-user: height 38px (line as on main 8099a09b)
- src/styles/Navigation.css:44 — .nav-icon-btn: 38x38 px
- src/styles/Navigation.css:19 — .nav3-brand: height comes from the 38 px logo
- src/components/Navigation.tsx:215 — phone menu button; the chip is rendered at line 53, the brand at line 189
- src/styles/ui.css:87 — where the touch-target block goes on main; on dev it is ui.css:113-139
How to fix:
- Change: Same cause and fix as the auth-modal finding: add dev's @media (pointer: coarse) touch-target block (commit 4ce16a2b, dev src/styles/ui.css:113-139) to main; it covers .nav-icon-btn, .nav3-user and .nav3-brand with position: relative and a centred ::after of max(100%, 44px).
- Change: Do not grow the drawn 38 px items: the nav bar height and the chip look stay as they are.
- Reuse: the dev touch-target block in src/styles/ui.css (commit 4ce16a2b)
- Rules: WCAG 2.5.8, UI-28
Acceptance:
- AC-PROFILE-01 on account@phone-390 lists no tap-target-touch line for a.nav3-brand, button.nav3-user or button.nav-icon-btn
- check AC-PROFILE-01 @ account@phone-390 passes
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-001 --from <attached findings.json> --mode dev
### UIC-20261226-1009-002 · Auth modal on phones: show-password toggle 24x24, close button 32x32 and Log in / Sign up tabs 38 px tall, under the 44 px touch minimum
major · frontend · a11y · route / · viewports phone-390 · state: auth modal open (Log in tab), wrong password typed
Current: On phone-390 (touch) the password show/hide toggle takes taps in 24x24 px, the modal close button (div.modal-panel > div.modal-head > button.modal-close) in 32x32 px and the Log in / Sign up tabs (div.auth-tabs > button.auth-tab.seg-item) in 169x38 px. No ::before/::after extends any of them on main (8099a09b): src/styles/ui.css has no (pointer: coarse) touch-target block.
Expected: Every one of these controls answers a tap in at least 44x44 px on a touch viewport (drawn size may stay; a centred ::after of max(100%, 44px) is enough), so AC-LOGIN-01 on account@phone-390 reports no tap-target-touch line.
Evidence: check AC-LOGIN-01 · auth-pw-toggle tap area 24×24px @phone-390; modal-close tap area 32×32px @phone-390; auth-tab tap area 169×38px @phone-390 · selector div.auth-stack > form.auth-stack.auth-form > div:nth-of-type(2) > div.auth-pw-wrap > button.auth-pw-toggle
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/AC-LOGIN-01.jpg
- shot (run dir): shots/AC-LOGIN-01/account@phone-390-tap-target-touch-3.jpg
- shot (run dir): shots/AC-LOGIN-01/account@phone-390-tap-target-touch-1.jpg
- shot (run dir): shots/AC-LOGIN-01/account@phone-390-tap-target-touch-2.jpg
Files:
- src/styles/Modal.css:147 — .auth-pw-toggle: min-width/min-height 24px, nothing enlarges its tap area (line as on main 8099a09b)
- src/styles/Modal.css:52 — .modal-close: 32x32 px box, shared by every Modal
- src/styles/Modal.css:133 — .auth-tab: height 38px
- src/components/LogInSignUp.tsx:504 — renders the show-password toggle; line 416 passes itemClassName="auth-tab" to SegmentedTabs
- src/styles/ui.css:87 — where the touch-target block goes on main (before the Game tile section); on dev it is ui.css:113-139
How to fix:
- Change: Add the '/* Touch targets (UI-28) */' @media (pointer: coarse) block to src/styles/ui.css exactly as dev has it since commit 4ce16a2b (dev ui.css:113-139): :where(.modal-close, .auth-pw-toggle, .auth-tab, ...) { position: relative } and a centred ::after { content: ""; position: absolute; top: 50%; left: 50%; width: max(100%, 44px); height: max(100%, 44px); transform: translate(-50%, -50%) }.
- Change: Keep .auth-pw-toggle's own position: absolute (the :where() has zero specificity, so it does not override it).
- Change: Simplest route: this is already on dev, so the finding closes when dev is promoted to main; as a hotfix, cherry-pick only the ui.css touch block (plus the Modal.css/SiteFooter.css parts of 4ce16a2b if needed) onto main.
- Reuse: the dev touch-target block in src/styles/ui.css (commit 4ce16a2b)
- Reuse: SegmentedTabs itemClassName in src/components/motion/SegmentedTabs.tsx
- Rules: WCAG 2.5.8, UI-28
Acceptance:
- AC-LOGIN-01 on account@phone-390 lists no tap-target-touch line for button.auth-pw-toggle, button.modal-close or button.auth-tab
- Probe (guest, phone-390, /profile, open the modal with @guest.profileLoginBtn): drawn sizes today 24x24, 32x32, 169x38 with no ::after enlargement
- check AC-LOGIN-01 @ account@phone-390 passes
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-002 --from <attached findings.json> --mode dev
### UIC-20261226-1009-003 · Career Path on a 390 px phone: the suggestion list opens below the screen
major · frontend · layout · route /career-path · viewports phone-390, desktop-1366 · state: playing, typing a name in the answer field
Current: The answer field sits near the bottom of the 664 px viewport and the list always drops below it: the only suggestion is at y 647-690 of 664, so no whole suggestion is visible while typing.
Expected: At least one whole suggestion visible while typing (Rule 4.9): the list opens on the side with room (above the field when less than one option fits below).
Evidence: check GM-career-path-perfect · first suggestion y 647-690 of 664 @phone-390 · selector [role="listbox"]
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/GM-career-path-perfect.jpg
- shot (run dir): shots/GM-career-path-perfect/games@phone-390-idle.jpg
Files:
- src/components/AutoCompleteInput.tsx:141 — the list is always `position:absolute; top:100%` (below the field), never flipped
- src/Game Renderers/CareerPath.tsx:430 — GameFrame.InputRow at the bottom of the stage
How to fix:
- Change: Port dev's AutoCompleteInput list placement: measure the visible band below and above the field and open the list on the roomier side (bottom:100% when it flips), keeping an open list on its side while it still has room; dev keeps this in src/components/AutoCompleteInput.tsx (comment at line 39) with src/utils/bringIntoView.ts (visibleBand, LIST_GAP).
- Change: Never scroll the page from the game (Rule 4.9).
- Reuse: AutocompleteInput (src/components/AutoCompleteInput.tsx)
- Reuse: dev's src/utils/bringIntoView.ts
- Rules: RULE 4.9, RULE 4.8
Acceptance:
- probe: typing 'LeBron Jam' on /career-path phone-390, the first option is within the viewport (FAILS now: y 647-690 in 390×664)
- the digest line `list-out-of-view [role="listbox"]` on /career-path disappears
- check GM-career-path-perfect @ games@phone-390, games@desktop-1366 passes
- assertion #1: solo · phone-390 · `/career-path` · click @games.playBtn → waitFor @games.comboInput → wait 1200 → click @games.comboInput → fill @games.comboInput LeBron Jam → wait 700 ⇒ count [role="listbox"] [role="option"] >= 1; withinViewport [role="listbox"] [role="option"] >> nth=0
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-003 --from <attached findings.json> --mode dev
### UIC-20261226-1009-004 · Guess the MVP / Name the NBA Club: the suggestion list stays open over the feedback after Confirm
major · frontend · flow · route /guess-mvps · viewports phone-390, desktop-1366 · state: playing, any turn: type a name, tap Confirm (same on /name-logo)
Current: After tapping Confirm the suggestion list (e.g. 'Kareem Abdul-Jabbar') is still open 700-900 ms later, lying across the feedback slot: the 'Correct! +20' popup is drawn on top of the list (phone-390 feedback shot). Enter closes the list (AutoCompleteInput calls close() after onSubmit), the Confirm button does not.
Expected: The list closes in the same render as the submit, whichever way the guess goes in (Enter, Confirm, a tap), so the feedback popup is never covered (Rule 6.1).
Evidence: check GM-guess-mvps-perfect · list still open after Confirm 900 ms (probe, guess-mvps phone-390); list still open after Confirm 900 ms (probe, name-logo desktop-1366) · selector [role="listbox"]
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/GM-guess-mvps-perfect.jpg
- shot (run dir): shots/GM-guess-mvps-perfect/games@phone-390-idle.jpg
- shot (run dir): shots/GM-name-logo-perfect/games@phone-390-idle.jpg
Files:
- src/components/AutoCompleteInput.tsx:45 — close() runs only from Enter/Escape/Tab/option click (lines 110-129); nothing closes the list when the game takes the guess through its own button
- src/Game Renderers/GuessMvps.tsx:208 — Confirm button calls handleGuessSubmit(guess) directly, bypassing the input's close()
- src/Game Renderers/NameLogo.tsx:285 — same AutocompleteInput + Confirm pattern
How to fix:
- Change: In AutoCompleteInput, close the list whenever the game clears or locks the field: add a `locked?: boolean` prop and, during render, `if (localSuggestions.length > 0 && (locked || value === "")) close();` with `open = localSuggestions.length > 0 && !locked && value !== ""` (this is exactly dev's src/components/AutoCompleteInput.tsx:83-85; port it rather than re-invent).
- Change: Pass `locked` from GuessMvps and NameLogo while an answer shows (the same flag that disables Confirm during feedback), so the list also closes when the field keeps the submitted text.
- Change: Do not add a per-game Escape/blur hack: the shared input owns its list.
- Reuse: AutocompleteInput (src/components/AutoCompleteInput.tsx), dev version's `locked` prop
- Reuse: GameFrame.InputRow (src/components/ui/GameFrame.tsx)
- Rules: RULE 6.1, RULE 4.8
Acceptance:
- probe: after typing 'Kareem Abdul' and tapping Confirm on /guess-mvps phone-390, [role=listbox] is hidden 900 ms later (FAILS now: 1 visible)
- probe: same on /name-logo desktop-1366 with 'Bosto' (FAILS now)
- the digest lines `list-stays-open [role="listbox"]` on /guess-mvps and /name-logo disappear from GM-guess-mvps-perfect and GM-name-logo-perfect
- check GM-guess-mvps-perfect @ games@phone-390, games@desktop-1366 passes
- check GM-name-logo-perfect @ games@phone-390, games@desktop-1366 passes
- assertion #1: solo · phone-390 · `/guess-mvps` · click @games.playBtn → waitFor @games.comboInput → fill @games.comboInput Kareem Abdul → wait 600 → click @games.confirmBtn → wait 900 ⇒ hidden [role="listbox"]
- assertion #2: solo · desktop-1366 · `/name-logo` · click @games.playBtn → waitFor @games.comboInput → fill @games.comboInput Bosto → wait 600 → click @games.confirmBtn → wait 900 ⇒ hidden [role="listbox"]
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-004 --from <attached findings.json> --mode dev
### UIC-20261226-1009-005 · Fan Favorites on a 390 px phone: the answer field and Confirm start below the screen
major · frontend · layout · route /fan-favorites · viewports phone-390 · state: playing, right after Play
Current: The 3-line survey prompt, hearts and the 10-slot board (5 rows × 42 px) push the answer field to y 714-754 in the run (y 666-706 in the probe, shorter prompt) of a 664 px viewport; the playing shot ends at board slot 10 with no field visible.
Expected: Answer field and Confirm fully on screen after Play at 390×664 (Rule 1.1 / 4.9), whatever the prompt length: about 95 px must come back from prompt + board on phones.
Evidence: check GM-fan-favorites-perfect · answer field (run) y 714-754 of 664 @phone-390; answer field (probe) y 666-706 of 664 @phone-390 · selector div.endseq > div.endseq-slot > div.gf-inputrow > div:nth-of-type(1) > input
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/GM-fan-favorites-perfect.jpg
- shot (run dir): shots/GM-fan-favorites-perfect/games@phone-390-idle.jpg
Files:
- src/Game Renderers/FanFavorites.tsx:304 — the 10-slot .ff-board above the input row
- src/styles/FanFavorites.css:104 — .gf-board .ff-slot fixed at 42 px on phones
- src/Game Renderers/FanFavorites.tsx:336 — GameFrame.InputRow that ends below the fold
How to fix:
- Change: On phones (≤ 480 px wide) bring the slot height down to 34 px and the board gap to 4 px (5 rows: -40 px), and step the prompt title down with a clamp so a 3-line prompt costs ≤ 2 lines' worth (-25 px); move the survey date eyebrow onto one ellipsis line.
- Change: Re-measure: the input row must end ≤ 650 px at 390×664 with the longest prompt in the pool; slots keep a fixed height so a reveal still never resizes the stage (Rule 6.2).
- Reuse: GameFrame.Prompt / Board / InputRow (src/components/ui/GameFrame.tsx)
- Rules: RULE 1.1, RULE 4.9, RULE 6.2
Acceptance:
- probe: after Play on /fan-favorites phone-390 the answer field is within the viewport (FAILS now: y 666-706)
- the digest lines `out-of-view … gf-inputrow … input` and `… button.btn.btn-primary` on /fan-favorites disappear
- check GM-fan-favorites-perfect @ games@phone-390 passes
- assertion #1: solo · phone-390 · `/fan-favorites` · click @games.playBtn → waitFor @games.comboInput → wait 1500 ⇒ count @games.comboInput >= 1; withinViewport @games.comboInput
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-005 --from <attached findings.json> --mode dev
### UIC-20261226-1009-006 · Who Are Ya? on a 390 px phone: the answer field, its suggestions and the feedback start below the screen
major · frontend · layout · route /who-are-ya · viewports phone-390 · state: playing, right after Play (field), while typing (suggestions), after a right answer (message)
Current: In a 390×664 viewport the answer field sits at y 649-693 (29 px below the fold), the one suggestion at y 663 (none whole on screen) and the 'Nailed it!' feedback at y 673-694; the player has to scroll the page to type, pick and read the result.
Expected: Field, open suggestion and feedback fully inside 390×664 without scrolling (Rule 1.1 / 4.9): about 35 px must come back from the board above the input row on phones.
Evidence: check GM-who-are-ya-perfect · answer field y 649-693 of 664 @phone-390; first suggestion y 663 of 664 @phone-390; feedback message y 673-694 of 664 @phone-390 · selector div.endseq > div.endseq-slot > div.gf-inputrow > div:nth-of-type(1) > input
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/GM-who-are-ya-perfect.jpg
- shot (run dir): shots/GM-who-are-ya-perfect/games@phone-390-out-of-view-1.jpg
- shot (run dir): shots/GM-who-are-ya-perfect/games@phone-390-out-of-view-6.jpg
Files:
- src/Game Renderers/WhoAreYa.tsx:419 — the photo card that takes most of the board height above the input row
- src/Game Renderers/WhoAreYa.tsx:499 — GameFrame.InputRow pushed below the fold
- src/styles/WhoAreYa.css:20 — .waya-photo-card sizing; no phone-height step
How to fix:
- Change: Under 480 px wide, size the photo card against the stage's available height (a dvh clamp on .waya-photo-card / its photo, e.g. clamp(120px, 22dvh, 190px)) so the board gives back ≥ 35 px and the input row ends ≤ 650 px at 390×664.
- Change: Keep the empty-feed placeholder height equal to the first row's height so the stage still does not resize on the first guess (Rule 6.2).
- Change: For the suggestion list itself, take dev's AutoCompleteInput placement (opens on the roomier side, src/utils/bringIntoView.ts visibleBand/LIST_GAP) instead of a per-game fix.
- Reuse: GameFrame slots (src/components/ui/GameFrame.tsx)
- Reuse: dev's AutoCompleteInput list placement + src/utils/bringIntoView.ts
- Rules: RULE 1.1, RULE 4.9, RULE 6.2
Acceptance:
- probe: after Play on /who-are-ya phone-390 the answer field is within the viewport (FAILS now: y 649-693 in 390×664)
- the digest lines `out-of-view … gf-inputrow … input`, `… button.btn.btn-primary`, `… feedback-slot > span.font-accent` and `list-out-of-view [role="listbox"]` on /who-are-ya disappear
- check GM-who-are-ya-perfect @ games@phone-390 passes
- assertion #1: solo · phone-390 · `/who-are-ya` · click @games.playBtn → waitFor @games.comboInput → wait 1500 ⇒ count @games.comboInput >= 1; withinViewport @games.comboInput
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-006 --from <attached findings.json> --mode dev
### UIC-20261226-1009-007 · Online results: the side card's 1v1 button still says "In a match" after the match finished
major · frontend · copy · route /series-winner · viewports pairA · state: 1v1 results (phase results), both players: host on desktop-1366, joiner on phone-390
Current: On the results screen of a finished 1v1 match both players' Multiplayer side card reads "Multiplayer · In a match · Play with a friend": the blocked Play 1v1 button keeps the "In a match" label from the playing phase, so the card says a match is running when it has ended (shot mp@pairA-joiner-results).
Expected: On results the button reads "Match finished" (and "Match ended" on the ended screen), swapped in place with SwapText, still blocked; a press shows LEAVE_MATCH_FIRST. Nothing in the side card says a match is in progress.
Evidence: check MP-RESULT-01 · side card text on results Multiplayer In a match Play with a friend @phone-390; side card text on results Multiplayer In a match Play with a friend @desktop-1366 · selector aside.game-aside
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/MP-RESULT-01.jpg
- shot (run dir): shots/MP-RESULT-01/mp@pairA-joiner-results.jpg
- shot (run dir): shots/MP-RESULT-01/mp@pairA-host-results.jpg
Files:
- src/components/MultiPlayer/MultiplayerPanel.tsx:45 — online = phase !== idle && !inLobby, so results and ended count as online
- src/components/MultiPlayer/MultiplayerPanel.tsx:128 — label is "In a match" for every online phase, results included; reserveWidth lists only Play 1v1 / Cancel / In a match
How to fix:
- Change: In MultiplayerPanel derive the label per phase: searching → "Cancel", results → "Match finished", ended → "Match ended", other online phases → "In a match", idle → "Play 1v1"
- Change: Add "Match finished" and "Match ended" to the SwapText reserveWidth list so the button box does not change
- Change: Once the match is over, a press shows LEAVE_MATCH_FIRST (src/constants/messages.ts) instead of GAME_IN_PROGRESS
- Change: dev already has this change (commit b51ba364, MultiplayerPanel.tsx lines 77-79 and 163 on dev): bring it to main rather than rewriting it
- Reuse: SwapText (reserveWidth) already used on this button
- Reuse: LEAVE_MATCH_FIRST / GAME_IN_PROGRESS in src/constants/messages.ts (dev)
- Reuse: dev commit b51ba364 "fix(online): ... the side card says Match finished / Match ended"
- Rules: UI-37, UI-21, MP-5
Acceptance:
- The digest line `results aside.game-aside on /series-winner: the side card says "Multiplayer In a match Play with a friend" on the results` is gone from MP-RESULT-01 on mp@pairA
- check MP-RESULT-01 @ mp@pairA passes
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-007 --from <attached findings.json> --mode dev
### UIC-20261226-1009-008 · Footer links are 17 px tall tap targets on phones
minor · frontend · a11y · route /profile · viewports phone-390 · state: logged in, scrolled to the footer
Current: On phone-390 every footer link (Games and Legal columns) takes taps in its text box only: 150x17 px for the first game link (probe: 149.8x17), stacked 7 px apart, so a ::after enlargement would overlap the neighbours.
Expected: On a touch viewport each footer link row is at least 44 px tall (real size, not an overlapping ::after), as dev does since 4ce16a2b: SiteFooter.css '@media (pointer: coarse) { .site-footer-col ul { row-gap: 0; margin-block: -10px } .site-footer-col li > * { display: flex; align-items: center; width: 100%; min-height: 44px } }'.
Evidence: check AC-PROFILE-01 · footer link tap area 150×17px @phone-390 · selector div.site-footer-inner > nav.site-footer-col:nth-of-type(1) > ul > li:nth-of-type(1) > a
- evidence image (run dir): /home/runner/work/nba-trivia-minigames/nba-trivia-minigames/.ui-check/smoke/runs/20261226-1009/sheets/AC-PROFILE-01.jpg
- shot (run dir): shots/AC-PROFILE-01/account@phone-390-tap-target-touch-1.jpg
Files:
- src/styles/SiteFooter.css:26 — .site-footer-col ul: grid gap 7px, links keep their 17 px line box (line as on main 8099a09b)
- src/components/SiteFooter.tsx:27 — renders each game link inside li
How to fix:
- Change: Add to src/styles/SiteFooter.css (after the max-width: 760px block): @media (pointer: coarse) { .site-footer-col ul { row-gap: 0; margin-block: -10px; } .site-footer-col li > * { display: flex; align-items: center; width: 100%; min-height: 44px; } } (the block dev has at SiteFooter.css:70-73).
- Reuse: dev's SiteFooter.css coarse-pointer block (commit 4ce16a2b)
- Rules: WCAG 2.5.8, UI-28
Acceptance:
- The first footer game link on /profile at phone-390 measures at least 44 px tall (today 149.8x17 px)
- check AC-PROFILE-01 @ account@phone-390 passes
- assertion #1: solo · phone-390 · `/profile` · waitFor main.page.ps-page .ps-link-btn → scroll bottom → wait 500 ⇒ count nav.site-footer-col:first-of-type li:first-child > a >= 1; minSize nav.site-footer-col:first-of-type li:first-child > a 44 44
- verify: node scripts/ui-check/verify.mjs UIC-20261226-1009-008 --from <attached findings.json> --mode dev
Also in this cluster (16 more; full objects in the attached findings.json): UIC-20261226-1009-009 minor, UIC-20261226-1009-012 minor, UIC-20261226-1009-013 minor, UIC-20261226-1009-010 minor, UIC-20261226-1009-011 minor, UIC-20261226-1009-014 minor, UIC-20261226-1009-015 minor, UIC-20261226-1009-016 minor, UIC-20261226-1009-017 minor, UIC-20261226-1009-018 minor, UIC-20261226-1009-019 minor, UIC-20261226-1009-020 minor, UIC-20261226-1009-021 minor, UIC-20261226-1009-022 minor, UIC-20261226-1009-023 minor, UIC-20261226-1009-024 minor
## Pipeline
- Engine protocol: "Fixing a UI-check finding" in .claude/agents/frontend-engine.md; the full finding objects are in the attached findings.json (this body is a summary).
- QA: verify assertion runs the attached findings (node scripts/ui-check/verify.mjs --from <attached findings.json>); every finding must PASS.
- Ship: Target main — branch from origin/main, PR into main, then back-merge main into dev.
- Fingerprints (Source key = rule|route|selector):
- fcb7281884ec = tap-target-touch|/profile|div.app-shell > nav.nav3 > div.nav3-mobile-right.show-md > div.nav3-menu-wrap > button.nav3-user
- 07d415a7450a = tap-target-touch|/|div.auth-stack > form.auth-stack.auth-form > div:nth-of-type(2) > div.auth-pw-wrap > button.auth-pw-toggle
- 0583b18b27d6 = list-out-of-view|/career-path|[role="listbox"]
- fd299b725c0d = list-stays-open|/guess-mvps|[role="listbox"]
- bf2a91661f2e = out-of-view|/fan-favorites|div.endseq > div.endseq-slot > div.gf-inputrow > div:nth-of-type(1) > input
- 4327c39a06cb = out-of-view|/who-are-ya|div.endseq > div.endseq-slot > div.gf-inputrow > div:nth-of-type(1) > input
- 4e5eab787cf2 = results|/series-winner|aside.game-aside
- c1ef7f6afd25 = tap-target-touch|/profile|div.site-footer-inner > nav.site-footer-col:nth-of-type(1) > ul > li:nth-of-type(1) > a
- 523cb0f552db = tap-target-touch|/profile|main.page.ps-page > div.ps-stack > section.ps-card:nth-of-type(2) > div.ps-row:nth-of-type(1) > button.ps-link-btn
- b62544a06113 = tap-target-touch|/career-path|div.gf > div.gf-prompt > span.gf-eyebrow > span > button.chip.cp-toggle
- 6078f0f176e2 = tap-target-touch|/fan-favorites|div.endseq > div.endseq-slot > div.gf-inputrow > div:nth-of-type(1) > input
- 35925c153536 = chip-orphan|/who-are-ya|div.waya-board > div.waya-trail > div.waya-feed > div.waya-row.is-correct > div.waya-chips
- d956abba95c8 = row-uneven|/starting-five|div.gf > div.gf-board > div.s5-board > div.s5-team:nth-of-type(1) > span.tbadge.tbadge--circle
- d3bb0dbc8ab1 = tap-target-touch|/starting-five|div > div.stage-inner > div > div.playing-wrap > button.exit-link
- f4de3b45327d = tap-target-touch|/starting-five|div.s5-card:nth-of-type(1) > div.s5-card-foot > div.s5-card-input > div > input
- 928afdb4feb9 = tap-target-touch|/starting-five|main.page.game-page > div.game-grid > section.stage-col > div.stage-title > button.info-btn
- f6021352cac0 = tap-target-touch|/who-are-ya|div.gf-board > div.waya-board > div.waya-photo-card > div.waya-photo-meta > button.btn.btn-secondary
- 208ceeca04f8 = tap-target-touch|/wordle|div.endseq > div.endseq-slot > div.scorepanel > div.scorepanel-actions > button.btn.btn-primary
- 0d387bb53a6c = card-spill|/series-winner|div:nth-of-type(2) > div > div.mp-choice > div.mp-row > button.btn.btn-secondary
- c5d4d08ee139 = tap-target-touch|/series-winner|div > div > div.om-result-actions > div.om-actions > button.om-btn.om-btn--primary
- 32777fe5c078 = tap-target-touch|/series-winner|div.game-grid > aside.game-aside > div.aside-card.mp-panel > div.aside-card-head > button.info-btn
- 4529613d004c = tap-target-touch|/series-winner|div.modal-panel.modal-panel--wide > div.modal-head > button.modal-close
- 9c92cd483c81 = tap-target-touch|/series-winner|div.stage-inner > div > div.om > div.om-stage.om-stage--results > button.om-review
- a98311d7d758 = tap-target-touch|/series-winner|main.page.game-page > div.game-grid > section.stage-col > div.stage-title > button.info-btn
