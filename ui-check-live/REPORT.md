# UI check of the live code, 2026-12-25: guest and account suites

Code audited: `main` @ 8099a09 (production build, local stack), plus the read-only `--live` run on swishquest.com.
Games and multiplayer suites were run by other sessions and are not in this report.

## Result

15 confirmed issues: 4 major, 9 minor, 2 polish. `dev` already fixes 2 of them (both are the start card being too short); the other 13 are not fixed on `dev`.

| id | severity | where | screen sizes | issue | fixed on dev? | picture |
|---|---|---|---|---|---|---|
| L001b | major | every game, start screen | 844x390 (phone sideways) | Text and Play spill 138-210 px below the card, onto the Multiplayer panel | yes | L001b-landscape-start.jpg |
| L001 | major | Tic-Tac-Toe, start screen | 390x664, 1366x657, 844x390 | Play hangs out of the bottom of the card | yes | L001-tictactoe-play.jpg |
| 001 | major | every page: header, modal backdrop | all sizes (not Safari) | Blur is lost in the production build; page text reads through the header (also seen on the live site) | no | 001-header-blur.jpg |
| NAV-BACK | major | every page move | 390x664, 844x390, 820x1180, 1366x657 | Back lands at the top instead of where you were | no | NAV-BACK.jpg |
| 002 | minor | game pages, side list | 820 px wide and up | Says "ALL GAMES 12"; home and footer have 11 | no | 002-rail-count.jpg |
| 003 | minor | Who Would Win, LeContexto, ... side list | 1280x720, 1366x657, 1920x969 | The open game is scrolled out of the list | no | 003-rail-hides-current.jpg |
| 004 | minor | home search | all sizes | Results resize in one frame, sections below jump | no | 004-search-jump.jpg |
| 005 | minor | profile: Download, Remove photo | 390x664, 1366x657 | No busy state, repeat taps accepted | no | 005-profile-busy.jpg |
| 006 | minor | profile: three labels | 390x664, 1366x657 | Text swaps with no transition | no | 006-profile-labels.jpg |
| 007 | minor | home profile card | 390x664, 1366x657 | Profile and Friends views swap with no transition | no | 007-friends-swap.jpg |
| 008 | minor | friends: Add, Accept | 390x664, 1366x657 | White on orange, about 2.9:1 contrast | no | 008-friends-contrast.jpg |
| NAV-FADE | minor | footer links | all 4 nav sizes | Page changes with no fade (hard cut) | no | NAV-FADE.jpg |
| NAV-MODAL | minor | feedback window | all 4 nav sizes | Back changes the page behind, the window stays open | no | NAV-MODAL.jpg |
| 009 / L004 | polish | home | all sizes | "Log In / Sign Up" and "This Week" in Title Case | no | 009-title-case.jpg |
| 010 | polish | home headline | 360x720 | "IQ." drops to its own line | no | 010-iq-wrap.jpg |

002 = L002 and 003 = L003 (same issue found by both runs). Ids 001-010 are `UIC-20261225-1135-*`, L00x are `UIC-20261225-1153-live-*`.
L001b and NAV-* were measured by hand: they have no checker acceptance, so `ui-fix` cannot take them by id. "dev" verdicts come from reading the diff; for L001b dev's rule was also injected into the local build (/wordle, /career-path: overflow gone).

## Checks run

| suite | pass | fail | skip |
|---|---|---|---|
| guest (7 viewports) | 104 | 1 | 0 |
| account (7 viewports) | 85 | 0 | 20 |
| live, guest @live (3 viewports) | 0 | 21 | 0 |

- The one guest fail (G-MOTION-01, frames of 108 and 114 ms at 1280) is this slow container, not the site.
- The 20 account skips are by design: these actions run on the three core viewports only.
- All 21 live fails are console errors because this container's network refuses the backend host (131 logged, all from that block). 7920 GET/HEAD requests, 0 writes.
- Not filed: tap targets under 44 px (footer links are 17 px tall, menu button 38 px). The checker treats these as warnings by design.

## Page moves (production build)

- A new page opens at the top in every case: OK.
- Game card, game list, logo: exactly one fade through 0, no visible scroll jump: OK.
- Back: one fade-in only (the old page is cut, not faded out).
- Back position: lost in every case (numbers below).
- Cause: `html { scroll-behavior: smooth }` (src/styles/LandPage.css:1) turns the browser's restore into an animation, and framer-motion's height measurement calls `window.scrollTo(0, 0)` about 100 ms later, which cancels it. `src/app/template.tsx` and `PageTransitionContext.tsx` are not the cause.
- Proof (test only): with smooth scrolling switched off, Back returns to the saved position (the "smooth off" numbers); with `window.scrollTo` stubbed out it also does.
- Footer links use a plain `next/link` (src/components/SiteFooter.tsx), so they skip the exit fade in `navigate()`.
- Feedback window: nothing closes it on a route change. Other windows share the same host, so they likely behave the same (not measured).
- Measured in Chromium only.

`y` = scroll position at the end, `exp` = where it should be, `op` = lowest page opacity (0 = a fade, 1 = no fade).

| case | 390x664 | 844x390 | 820x1180 | 1366x657 |
|---|---|---|---|---|
| home card: click | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 |
| home card: Back | y 0 (exp 542), op 0; smooth off: 542 | y 0 (exp 851), op 0; smooth off: 851 | y 2 (exp 668), op 0; smooth off: 668 | y 0 (exp 775), op 0; smooth off: 775 |
| home card: Forward | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 2 (exp 0), op 0 | y 0 (exp 0), op 0 |
| home footer → Privacy: click | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 |
| home footer → Privacy: Back | y 0 (exp 2382), op 1; smooth off: 2382 | y 0 (exp 2796), op 1; smooth off: 2796 | y 0 (exp 2440), op 1; smooth off: 2440 | y 0 (exp 1998), op 1; smooth off: 1998 |
| game page → list: click | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 |
| game page → list: Back | y 0 (exp 20), op 0; smooth off: 20 | y 0 (exp 150), op 0; smooth off: 150 | y 0 (exp 150), op 0; smooth off: 147 | y 0 (exp 150), op 0; smooth off: 150 |
| game page → footer game: click | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 | y 0 (exp 0), op 1 |
| game page → footer game: Back | y 0 (exp 1263), op 1; smooth off: 1263 | y 0 (exp 942), op 1; smooth off: 941 | y 0 (exp 319), op 1; smooth off: 319 | y 0 (exp 669), op 1; smooth off: 621 |
| game page → logo: click | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 | y 0 (exp 0), op 0 |
| game page → logo: Back | y 0 (exp 400), op 0; smooth off: 400 | y 0 (exp 400), op 0; smooth off: 400 | y 0 (exp 319), op 0; smooth off: 308 | y 0 (exp 400), op 0; smooth off: 400 |
| feedback window open: Back | y 2, op 0; smooth off: 542 | y 10, op 0; smooth off: 851 | y 11, op 0; smooth off: 668 | y 58, op 0; smooth off: 775 |

## Not covered

- Games and multiplayer suites (other sessions).
- Live: anything that needs the backend (leaderboard, logged-out profile data); no login or play on the live site, by design.
- Phone held sideways is not among the checker's 7 viewports: only start screens and page moves were looked at there, not play or end screens.
- Safari and Firefox. Google sign-in round trip (manual owner check).
- The live run has no screenshots of the public windows; they were not judged on live.

## Appendix A: generated report, local run 20261225-1135

# UI check report — run 20261225-1135

mode prod · 2026-12-25 11:35 · 210 test result(s)

- Suites: guest, account
- Viewports: phone-360, phone-390, phone-414, tablet-768, tablet-1280, desktop-1366, desktop-1920
- Findings: 10 (10 open, 0 fixed) · blocker 0 · major 1 · minor 7 · polish 2
- Rejected: 0

## Summary

| severity | frontend | backend | ci | total |
|---|---|---|---|---|
| blocker | 0 | 0 | 0 | 0 |
| major | 1 | 0 | 0 | 1 |
| minor | 7 | 0 | 0 | 7 |
| polish | 2 | 0 | 0 | 2 |
| total | 10 | 0 | 0 | 10 |

| severity | guest | account | games | multiplayer | total |
|---|---|---|---|---|---|
| blocker | 0 | 0 | 0 | 0 | 0 |
| major | 1 | 0 | 0 | 0 | 1 |
| minor | 3 | 4 | 0 | 0 | 7 |
| polish | 2 | 0 | 0 | 0 | 2 |
| total | 6 | 4 | 0 | 0 | 10 |

## Coverage matrix

✓ pass · ✗ fail · – skipped · blank: not run

| check | phone-360 | phone-390 | phone-414 | tablet-768 | tablet-1280 | desktop-1366 | desktop-1920 |
|---|---|---|---|---|---|---|---|
| G-A11Y-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-LAYOUT-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-LAYOUT-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-MODAL-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-MOTION-01 | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ | ✓ |
| G-MOTION-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-MOTION-03 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-NAV-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-NAV-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-NAV-03 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-NAV-04 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-PERF-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-PERM-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-PERM-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| G-PERM-03 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-BLOCK-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-BLOCK-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-BLOCK-03 | – | ✓ | – | ✓ | – | ✓ | – |
| AC-GOOGLE-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-LOGIN-01 | – | ✓ | – | ✓ | – | ✓ | – |
| AC-LOGIN-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-ONLINE-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-PERM-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-PROFILE-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-PROFILE-02 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-PROFILE-03 | – | ✓ | – | ✓ | – | ✓ | – |
| AC-SIGNUP-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-SIGNUP-02 | – | ✓ | – | ✓ | – | ✓ | – |
| AC-SURF-01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| AC-SURF-02 | – | ✓ | – | ✓ | – | ✓ | – |

## Coverage gaps

- AC-PROFILE-03 [AC-PROFILE-03] export downloads the data as JSON; delete account needs the username and the word delete (no password), then logs out (phone-360, phone-414, tablet-1280, desktop-1920): core viewports only
- AC-SURF-02 [AC-SURF-02] friend request round trip: a request from testuser2, then the friendship, both seeded through the API, render in the friends panel (Requests count and row, Find status, Friends row) (phone-360, phone-414, tablet-1280, desktop-1920): shared testuser2 and friend-request throttles — core viewports only
- AC-SIGNUP-02 [AC-SIGNUP-02] @perf real sign-up of a throwaway user: errors inline, success closes the modal, avatar within 1500 ms (phone-360, phone-414, tablet-1280, desktop-1920): core viewports only
- AC-LOGIN-01 [AC-LOGIN-01] @perf log in by username and by email, wrong password inline, session survives reload, log out (phone-360, phone-414, tablet-1280, desktop-1920): core viewports only
- AC-BLOCK-03 [AC-BLOCK-03] @perf after a successful log in the page behind the modal is usable within 400 ms of the success message (phone-360, phone-414, tablet-1280, desktop-1920): core viewports only

## Findings

### UIC-20261225-1135-001 · Header and modal backdrop blur is missing in the production build: page text reads through the header

**major** · frontend · visual · guest · persona guest · viewports phone-360, phone-390, phone-414, tablet-768, tablet-1280, desktop-1366, desktop-1920 · status open
Where: `/privacy` (scrolled, sticky header over text) · `.nav3` · rule `hierarchy` · acceptance proven to fail before the fix (prod mode)

**Current** — The computed backdrop-filter of .nav3 and .modal-backdrop is 'none' in the production build (Chromium): the CSS minifier keeps only -webkit-backdrop-filter, so on Chrome, Edge, Firefox and Android the text scrolled under the header is readable and overlaps the logo and site name. Same for the home tile points chip (.gtile-pts) and the LandPage.css:429 blur.

**Expected** — backdrop-filter blur(14px) on the header and blur(3px) on the modal backdrop, as the stylesheets declare.

**Evidence** — metrics: .nav3 backdrop-filter none (declared blur(14px)) (phone-390); .modal-backdrop backdrop-filter none (declared blur(3px)) (desktop-1366) · shots: [guest@phone-390-bottom-privacy.jpg](shots/G-LAYOUT-02/guest@phone-390-bottom-privacy.jpg), [PROBE-20261225-120941-assertion-1.jpg](probe/shots/PROBE-20261225-120941-assertion-1.jpg)

**Files**
- `src/styles/Navigation.css:12` — backdrop-filter is declared before -webkit-backdrop-filter; the minifier then emits only the -webkit- one
- `src/styles/Modal.css:12` — same pair on the modal backdrop
- `src/styles/LandPage.css:429` — same pair
- `src/styles/ui.css:125` — same pair on .gtile-pts

**How to fix**
- Change: Delete the hand-written -webkit-backdrop-filter declarations at the four places (the build adds the prefix itself from the standard property); if one is kept, it must come BEFORE backdrop-filter. Lightning CSS (node_modules/@tailwindcss/postcss/node_modules/lightningcss) drops the standard property when the prefixed one follows it.
- Change: After the change confirm the built CSS carries both properties, and that the mobile drawer (.drawer-panel, position:fixed inside nav.nav3) still covers the whole screen: a backdrop-filter makes .nav3 the containing block of its fixed children.

**Acceptance criteria**
- Header computed backdrop-filter is blur(14px)
- Modal backdrop computed backdrop-filter is blur(3px)
- assertion #1: guest · phone-390 · `/privacy` · scroll 1210 → wait 500 ⇒ style .nav3 backdrop-filter blur(14px)
- assertion #2: guest · desktop-1366 · `/` · wait 800 → click .nav3 button:has-text('Log in') >> nth=0 → wait 800 ⇒ style .modal-backdrop backdrop-filter blur(3px)
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-001`

### UIC-20261225-1135-002 · Game rail says 'ALL GAMES 12' while the home page and footer count 11

**minor** · frontend · copy · guest · persona guest · viewports tablet-1280, desktop-1366, desktop-1920 · status open
Where: `/who-would-win` (game idle, desktop rail) · `.rail-head` · rule `copy` · acceptance proven to fail before the fix (prod mode)

**Current** — The rail header counts the 'Coming Soon' placeholder: 'ALL GAMES 12'. The home hero says '11 GAMES' and the footer lists 11.

**Expected** — The rail header shows the number of playable games (11 today).

**Evidence** — metrics: rail header 12; home hero 11; footer links 11 · shots: [guest@desktop-1366-idle-contexto.jpg](shots/G-LAYOUT-01/guest@desktop-1366-idle-contexto.jpg), [PROBE-20261225-120954-assertion-1.jpg](probe/shots/PROBE-20261225-120954-assertion-1.jpg)

**Files**
- `src/views/Trivia/MiniGame.tsx:671` — prints visibleGames.length, which includes the coming-soon entry
- `src/components/SiteFooter.tsx:13` — the footer already filters id 'coming-soon' out

**How to fix**
- Change: In the rail header count only games whose id is not 'coming-soon' (the rail list itself keeps the placeholder).
- Reuse: the filter used in src/components/SiteFooter.tsx:13 / the home hero's playableCount

**Acceptance criteria**
- Rail header reads 'ALL GAMES 11' with today's catalogue
- assertion #1: guest · desktop-1366 · `/who-would-win` · waitFor .rail-head ⇒ text .rail-head 11
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-002`

### UIC-20261225-1135-003 · Desktop game rail hides the current game for games low in the list

**minor** · frontend · layout · guest · persona guest · viewports tablet-1280, desktop-1366, desktop-1920 · status open
Where: `/who-would-win` (game idle, desktop rail) · `.rail-item.is-active` · rule `feedback-gap` · acceptance proven to fail before the fix (prod mode)

**Current** — The rail list opens at scrollTop 0 and never scrolls to the current game: the list ends at y=591 while the highlighted item sits at y=771-829 on /who-would-win and y=705-763 on /contexto (same at 1280, 1366 and 1920 wide). No highlighted entry is visible, and after clicking such a game in the rail the list jumps back to the top.

**Expected** — The current game is visible in the rail on load and after a switch, as the mobile chip strip already does.

**Evidence** — metrics: active item top vs list bottom on /who-would-win 771px vs 591px (desktop-1366); active item top vs list bottom on /contexto 705px vs 591px (desktop-1920) · shots: [guest@desktop-1366-idle-contexto.jpg](shots/G-LAYOUT-01/guest@desktop-1366-idle-contexto.jpg), [PROBE-20261225-120948-assertion-1.jpg](probe/shots/PROBE-20261225-120948-assertion-1.jpg)

**Files**
- `src/views/Trivia/MiniGame.tsx:181` — the layout effect brings only the mobile strip's active chip into view
- `src/views/Trivia/MiniGame.tsx:670` — desktop rail: .rail-list scrolls but nothing positions it
- `src/views/Trivia/MiniGame.tsx:250` — the rail height is set here by the ResizeObserver, so the list must be positioned after it

**How to fix**
- Change: In MiniGame.tsx, after the rail height is applied (and on gameId change), set .rail-list scrollTop so the [aria-current=true] item is inside the list's box, without scrolling the window (do not use scrollIntoView); keep the list position when the item is already visible, remembering it across game switches as the chip strip does with sessionStorage.
- Reuse: the strip's existing logic in the useLayoutEffect at src/views/Trivia/MiniGame.tsx:181

**Acceptance criteria**
- On /who-would-win at desktop-1366 the highlighted rail item is on screen after load
- assertion #1: guest · desktop-1366 · `/who-would-win` · waitFor .rail-item.is-active → wait 1000 ⇒ withinViewport .rail-item.is-active
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-003`

### UIC-20261225-1135-004 · Home search results resize in one frame and the leaderboard section jumps

**minor** · frontend · motion · guest · persona guest · viewports phone-360, phone-390, phone-414, tablet-768, tablet-1280, desktop-1366, desktop-1920 · status open
Where: `/` (typing in Search games) · `#games-grid` · rule `motion-missing` · acceptance proven to fail before the fix (prod mode)

**Current** — Filtering swaps or shrinks the grid with no height glide: on phone-390 #games-grid goes 548px to 240px in one frame and #leaderboard jumps from y=668 to 360; at 1920x969 it goes 734px to 187px (853 to 306).

**Expected** — The results box glides to its new height (UI-23) while the existing grid/empty cross-fade plays.

**Evidence** — metrics: #games-grid height in one frame 548→240px (phone-390); #games-grid height in one frame 734→187px (desktop-1920); the noSnap sampler does not flag this one (it sees the cross-fade's style writes), so the criterion looks for the animated box · shots: [guest@phone-390-search-empty.jpg](shots/G-NAV-04/guest@phone-390-search-empty.jpg), [PROBE-20261225-121227-assertion-1.jpg](probe/shots/PROBE-20261225-121227-assertion-1.jpg)

**Files**
- `src/views/Landpage.tsx:173` — AnimatePresence swaps grid and empty line with no AutoHeight around it

**How to fix**
- Change: Wrap the AnimatePresence in Landpage.tsx in <AutoHeight className="games-results">. Check that tile hover lift and focus rings are not clipped at rest and that the phone grid's max-height scroll still works.
- Reuse: AutoHeight in src/components/motion/AutoHeight.tsx
- Rules: UI-23
- Rules: UI-22

**Acceptance criteria**
- The search results sit in one AutoHeight box (.games-results with an animated inline height)
- assertion #1: guest · phone-390 · `/` · wait 800 → fill input[aria-label='Search games'] zzzzqx → wait 900 ⇒ count #games-grid .games-results[style*='height'] == 1
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-004`

### UIC-20261225-1135-005 · Profile settings: Download and Remove photo give no busy feedback and accept repeat taps

**minor** · frontend · flow · account · persona solo · viewports phone-390, desktop-1366 · status open
Where: `/profile` (logged in, Your data and Profile photo rows) · `.ps-row:has(.ps-value:text-is('Download my data')) button.ps-link-btn` · rule `feedback-gap` · acceptance proven to fail before the fix (prod mode)

**Current** — After a tap on Download (or Remove) nothing changes until the server answers; the button stays enabled, so each extra tap sends another request.

**Expected** — The button is disabled and reads Preparing… (Removing… for the photo) until the request ends; a second tap sends nothing.

**Evidence** — check `AC-PROFILE-03` · metrics: handleExport and handleRemovePhoto set no busy state; neither button has a disabled attribute or a SwapText label · shots: [account@phone-390-copied.jpg](shots/AC-PROFILE-02/account@phone-390-copied.jpg)

**Files**
- `src/views/ProfileSettings.tsx:114` — handleExport has no busy flag or double-tap guard
- `src/views/ProfileSettings.tsx:276` — the Download button
- `src/views/ProfileSettings.tsx:263` — the Remove photo button
- `src/hooks/useProfilePhoto.ts:70` — handleRemovePhoto has no busy flag

**How to fix**
- Change: Add an exporting state around handleExport (return early while it is set, finally clears it), disable the button and label it <SwapText reserveWidth={["Download", "Preparing…"]}>
- Change: Add a removingPhoto state in useProfilePhoto around handleRemovePhoto and use it to disable the Remove button and label it Removing… the same way
- Reuse: SwapText in src/components/motion/SwapText.tsx
- Reuse: .ps-link-btn:disabled style in src/styles/ProfileSettings.css
- Rules: UI-10
- Rules: UI-21

**Acceptance criteria**
- The Download button is disabled with a SwapText busy label while the export is being prepared
- The Remove photo button is disabled with a busy label while the removal runs
- assertion #1: solo · desktop-1366 · `/profile` · waitFor .ps-logout button → wait 600 ⇒ count .ps-row:has(.ps-value:text-is('Download my data')) button.ps-link-btn > span >= 1
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-005`

### UIC-20261225-1135-006 · Profile settings: Log out, Delete my account and photo state labels snap

**minor** · frontend · motion · account · persona solo · viewports phone-390, desktop-1366 · status open
Where: `/profile` (logged in, busy and photo state changes) · `.ps-logout button` · rule `motion-missing` · acceptance proven to fail before the fix (prod mode)

**Current** — "Log out" to "Logging out…", "Delete my account" to "Deleting…" and "No photo" to "Shown to other players" replace the text instantly, while Change/Saving…/Saved and Copy/Copied! on the same page animate.

**Expected** — All three labels swap through SwapText, and the two buttons keep their width while busy (reserveWidth).

**Evidence** — check `AC-PROFILE-03` · metrics: 0 SwapText spans in .ps-logout button, the Delete my account button and the Profile photo value · shots: [account@phone-390-delete-unlocked.jpg](shots/AC-PROFILE-03/account@phone-390-delete-unlocked.jpg)

**Files**
- `src/views/ProfileSettings.tsx:336` — loggingOut ternary rendered as plain text
- `src/views/ProfileSettings.tsx:327` — deleteBusy ternary rendered as plain text
- `src/views/ProfileSettings.tsx:258` — photo state ternary rendered as plain text

**How to fix**
- Change: Wrap the Log out label in <SwapText reserveWidth={["Log out", "Logging out…"]}>
- Change: Wrap the delete label in <SwapText reserveWidth={["Delete my account", "Deleting…"]}>
- Change: Wrap the Profile photo value text in <SwapText>
- Reuse: SwapText in src/components/motion/SwapText.tsx (already imported in this view)
- Rules: UI-21

**Acceptance criteria**
- Log out, Delete my account and the photo state text animate on change through SwapText
- assertion #1: solo · desktop-1366 · `/profile` · waitFor .ps-logout button → click button.ps-link-btn--danger → waitFor .ps-delete input[name='confirm_text'] → wait 600 ⇒ count .ps-logout button > span >= 1; count .ps-delete button:has-text('Delete my account') > span >= 1; count .ps-row:has(.ps-label:text-is('Profile photo')) .ps-value > span >= 1
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-006`

### UIC-20261225-1135-007 · Landing profile card: Profile and Friends views swap with no transition

**minor** · frontend · motion · account · persona solo · viewports phone-390, desktop-1366 · status open
Where: `/` (logged in, Profile/Friends toggle on the landing profile card) · `.profile-card .profile-view-body` · rule `motion-missing` · acceptance proven to fail before the fix (prod mode)

**Current** — Tapping Profile or Friends slides the thumb and glides the card height, but the card body is replaced instantly (bare ternary inside AutoHeight). The Friends sub-tabs right below it do cross-fade.

**Expected** — The old view fades and slides out and the new one in with the shared swap variant, like the Friends sub-tabs.

**Evidence** — check `AC-SURF-01` · metrics: no animated wrapper around .profile-view-body (0 matches for .profile-card div[style*=opacity] > .profile-view-body); the .fr-stack sub-tab pane has one · shots: [account@phone-390-friends-blocked.jpg](shots/AC-SURF-01/account@phone-390-friends-blocked.jpg)

**Files**
- `src/components/UserProfile.tsx:89` — view === "friends" ? ... : ... ternary with no AnimatePresence

**How to fix**
- Change: Inside <AutoHeight>, wrap the two views in <AnimatePresence mode="wait" initial={false}> with one motion.div keyed by view, variants = swap (reducedFade under reduced motion), initial="hidden" animate="visible" exit="exit"; .profile-view-body stays its direct child
- Reuse: swap and reducedFade in src/motion/variants.ts
- Reuse: the same pattern in src/components/FriendsPanel.tsx (swapVariants)
- Rules: UI-22
- Rules: UI-23

**Acceptance criteria**
- Switching Profile and Friends on the landing card cross-fades the card body through the shared swap variant
- assertion #1: solo · desktop-1366 · `/` · waitFor .profile-card .profile-view-body → click .profile-view-toggle button[role='tab']:has-text('Friends') → waitFor .profile-card .fr-tabs → wait 900 ⇒ count .profile-card div[style*='opacity'] > .profile-view-body >= 1
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-007`

### UIC-20261225-1135-008 · Friends panel Add and Accept buttons put white text on bright orange (2.9:1)

**minor** · frontend · a11y · account · persona solo · viewports phone-390, desktop-1366 · status open
Where: `/` (logged in, Friends view, Find results (Add) and incoming request (Accept)) · `.fr-row button.fr-btn-primary` · rule `token` · acceptance proven to fail before the fix (prod mode)

**Current** — 11.5px white (#fff) text on var(--brand) #ff6a1a, contrast about 2.9:1 (WCAG AA needs 4.5:1).

**Expected** — Dark text #201005 on var(--brand), as the shared primary button (.btn-primary) uses, about 6.4:1.

**Evidence** — check `AC-SURF-02` · metrics: Add button text / background rgb(255,255,255) on rgb(255,106,26) (desktop-1366) · shots: [account@desktop-1366-request-incoming.jpg](shots/AC-SURF-02/account@desktop-1366-request-incoming.jpg)

**Files**
- `src/styles/Friends.css:65` — .fr-btn-primary sets color: #fff on var(--brand)
- `src/styles/Friends.css:66` — the hover rule repeats color: #fff
- `src/styles/ui.css:33` — .btn-primary shows the contrast-safe pairing

**How to fix**
- Change: In .fr-btn-primary and .fr-btn-primary:hover:not(:disabled) replace color: #fff with color: #201005
- Reuse: the .btn-primary colour pairing in src/styles/ui.css
- Rules: UI-7
- Rules: WCAG 1.4.3 color-contrast

**Acceptance criteria**
- The Add and Accept buttons use dark text on the brand orange and meet 4.5:1
- assertion #1: solo · desktop-1366 · `/` · waitFor .profile-card → click .profile-view-toggle button[role='tab']:has-text('Friends') → click .fr-tabs button[role='tab']:has-text('Find') → fill .fr-find input[placeholder^='Search by name or player ID'] testuser2 → waitFor .fr-row button.fr-btn-primary → wait 900 ⇒ style .fr-row button.fr-btn-primary color rgb(32, 16, 5)
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-008`

### UIC-20261225-1135-009 · Title case on two home labels where the same words are sentence case elsewhere

**polish** · frontend · copy · guest · persona guest · viewports phone-360, phone-390, phone-414, tablet-768, tablet-1280, desktop-1366, desktop-1920 · status open
Where: `/` (guest home; leaderboard card on This week) · `.hero-cta-row button` · rule `copy` · acceptance proven to fail before the fix (prod mode)

**Current** — The hero button reads 'Log In / Sign Up' while the drawer, guest panel and profile read 'Log in / Sign up'; the leaderboard card title reads 'This Week' while its tab and the modal title read 'This week'.

**Expected** — 'Log in / Sign up' and 'This week'.

**Evidence** — metrics: hero 'Log In / Sign Up' vs guest panel 'Log in / Sign up'; card title 'This Week' vs tab 'This week' · shots: [guest@phone-390-idle-home.jpg](shots/G-LAYOUT-01/guest@phone-390-idle-home.jpg), [PROBE-20261225-121005-assertion-1.jpg](probe/shots/PROBE-20261225-121005-assertion-1.jpg), [PROBE-20261225-121017-assertion-1.jpg](probe/shots/PROBE-20261225-121017-assertion-1.jpg)

**Files**
- `src/views/Landpage.tsx:136` — hero label and its reserveWidth list
- `src/components/Leaderboard.tsx:68` — card title 'This Week'

**How to fix**
- Change: In Landpage.tsx change both occurrences to 'Log in / Sign up' (the reserveWidth entry and the label).
- Change: In Leaderboard.tsx change 'This Week' to 'This week'.

**Acceptance criteria**
- Hero button reads 'Log in / Sign up'
- Leaderboard card title reads 'This week'
- assertion #1: guest · desktop-1366 · `/` · wait 800 ⇒ text .hero-cta-row button >> nth=1 Log in / Sign up
- assertion #2: guest · desktop-1366 · `/` · click .lb-card .lb-scope-btn >> nth=1 → wait 900 ⇒ text .lb-card h3 This week
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-009`

### UIC-20261225-1135-010 · On a 360px phone the hero headline splits 'hoops IQ.' across two lines

**polish** · frontend · visual · guest · persona guest · viewports phone-360 · status open
Where: `/` (guest home) · `.hero-h1 span` · rule `improvement` · acceptance proven to fail before the fix (prod mode)

**Current** — The orange phrase breaks as 'Test your hoops / IQ.', leaving 'IQ.' alone on its own line.

**Expected** — 'hoops IQ.' stays together on one line.

**Evidence** — metrics: 'IQ.' alone on line 2 at 360px · shots: [guest@phone-360-idle-home.jpg](shots/G-LAYOUT-01/guest@phone-360-idle-home.jpg), [PROBE-20261225-121048-assertion-1.jpg](probe/shots/PROBE-20261225-121048-assertion-1.jpg)

**Files**
- `src/views/Landpage.tsx:114` — the accent span may break between its two words

**How to fix**
- Change: Add whiteSpace: "nowrap" to the accent span inside .hero-h1.

**Acceptance criteria**
- The accent span does not wrap
- assertion #1: guest · phone-360 · `/` · wait 800 ⇒ style .hero-h1 span white-space nowrap
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1135-010`

## Appendix B: generated report, live run 20261225-1153-live

# UI check report — run 20261225-1153-live

mode prod · 2026-12-25 11:53 · 21 test result(s)

- Suites: guest
- Viewports: phone-390, tablet-768, desktop-1366
- Findings: 4 (4 open, 0 fixed) · blocker 0 · major 1 · minor 2 · polish 1
- Rejected: 0

## Summary

| severity | frontend | backend | ci | total |
|---|---|---|---|---|
| blocker | 0 | 0 | 0 | 0 |
| major | 1 | 0 | 0 | 1 |
| minor | 2 | 0 | 0 | 2 |
| polish | 1 | 0 | 0 | 1 |
| total | 4 | 0 | 0 | 4 |

| severity | guest | account | games | multiplayer | total |
|---|---|---|---|---|---|
| blocker | 0 | 0 | 0 | 0 | 0 |
| major | 1 | 0 | 0 | 0 | 1 |
| minor | 2 | 0 | 0 | 0 | 2 |
| polish | 1 | 0 | 0 | 0 | 1 |
| total | 4 | 0 | 0 | 0 | 4 |

## Coverage matrix

✓ pass · ✗ fail · – skipped · blank: not run

| check | phone-390 | tablet-768 | desktop-1366 |
|---|---|---|---|
| G-A11Y-01 | ✗ | ✗ | ✗ |
| G-LAYOUT-01 | ✗ | ✗ | ✗ |
| G-LAYOUT-02 | ✗ | ✗ | ✗ |
| G-NAV-02 | ✗ | ✗ | ✗ |
| G-PERF-01 | ✗ | ✗ | ✗ |
| G-PERM-02 | ✗ | ✗ | ✗ |
| G-PERM-03 | ✗ | ✗ | ✗ |

## Coverage gaps

- none

## Findings

### UIC-20261225-1153-live-001 · Tic-Tac-Toe idle screen: the Play button hangs out of the bottom of the game card

**major** · frontend · layout · guest · persona guest · viewports phone-390, desktop-1366 · env live · status open
Where: `/tictactoe` (idle) · `.stage-col .stage-inner` · rule `alignment` · acceptance proven to fail before the fix (prod mode)

**Current** — The card is capped at 469px (desktop-1366) / 448px (phone-390) while its content plus padding needs about 512px / 477px, so Play straddles the bottom border and the bottom padding is gone.

**Expected** — The card grows with its content: Play sits inside the border with the same padding below as above (Rules 1.2 and 4.5).

**Evidence** — check `G-LAYOUT-01` · metrics: card height / .idle height 469px / 452px (desktop-1366); card height / .idle height 448px / 449px (phone-390) · shots: [guest-live@desktop-1366-idle-tictactoe.jpg](shots/G-LAYOUT-01/guest-live@desktop-1366-idle-tictactoe.jpg), [guest-live@phone-390-idle-tictactoe.jpg](shots/G-LAYOUT-01/guest-live@phone-390-idle-tictactoe.jpg)

**Files**
- `src/styles/ui.css:185` — .stage-inner max-height: var(--stage-max) caps the idle screen; only .gf content games and .om-stage screens are uncapped (lines 193, 198)
- `src/views/Trivia/MiniGame.tsx:548` — the difficulty switch adds about 64px to the idle column (only Tic-Tac-Toe declares difficulties)

**How to fix**
- Change: In src/styles/ui.css, next to the two existing :has() exceptions, add .stage-inner:has(.idle) { max-height: none; } so the idle card grows instead of clipping (keep the min-height floor; do not shrink the thumbnail).
- Reuse: AutoHeight in src/components/ui/Stage.tsx already glides the height change
- Rules: RULE 1.2
- Rules: RULE 4.5

**Acceptance criteria**
- On /tictactoe idle at 1366x657 and 390x664 the whole Play button is inside the card border, with the thumbnail at its normal size
- assertion #1: guest · desktop-1366 · `/tictactoe` · waitFor .stage-col .idle-action button → wait 1500 ⇒ minSize .stage-col .stage-inner 100 510; minSize .stage-col .idle-thumb 300 160
- assertion #2: guest · phone-390 · `/tictactoe` · waitFor .stage-col .idle-action button → wait 1500 ⇒ minSize .stage-col .stage-inner 100 476; minSize .stage-col .idle-action button 44 44
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1153-live-001`

### UIC-20261225-1153-live-002 · Game list header says "ALL GAMES 12" while the home page says 11 games

**minor** · frontend · copy · guest · persona guest · viewports desktop-1366 · env live · status open
Where: `/series-winner` (idle, desktop game list) · `aside.rail .rail-head` · rule `copy` · acceptance proven to fail before the fix (prod mode)

**Current** — The desktop game list is headed "ALL GAMES 12": it counts the "Coming Soon" placeholder. The home hero says "11 GAMES" and the footer lists 11.

**Expected** — "ALL GAMES 11": the count covers playable games only, as on the home page.

**Evidence** — check `G-LAYOUT-01` · metrics: count rail 12, home 11 (desktop-1366) · shots: [guest-live@desktop-1366-idle-series-winner.jpg](shots/G-LAYOUT-01/guest-live@desktop-1366-idle-series-winner.jpg)

**Files**
- `src/views/Trivia/MiniGame.tsx:671` — renders visibleGames.length, which includes the coming-soon entry
- `src/views/Landpage.tsx:70` — playableCount excludes id coming-soon

**How to fix**
- Change: In MiniGame.tsx line 671 count visibleGames.filter((g) => g.id !== "coming-soon").length (the Coming Soon row itself can stay).
- Reuse: the playableCount filter of src/views/Landpage.tsx

**Acceptance criteria**
- The desktop game list header shows the same number of games as the home hero
- assertion #1: guest · desktop-1366 · `/series-winner` · waitFor aside.rail .rail-head → wait 1000 ⇒ text aside.rail .rail-head 11
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1153-live-002`

### UIC-20261225-1153-live-003 · Desktop game list does not scroll to the current game, so later games show no highlight

**minor** · frontend · flow · guest · persona guest · viewports tablet-1280, desktop-1366 · env live · status open
Where: `/who-would-win` (idle, desktop game list) · `aside.rail .rail-item.is-active` · rule `feedback-gap` · acceptance proven to fail before the fix (prod mode)

**Current** — On the later games (Tic-Tac-Toe, LeContexto, Who Would Win...) the highlighted row is below the fold of the list, which opens at the top: at 1366x657 the Who Would Win row sits at y 771-829. The mobile chip strip does bring the current chip into view.

**Expected** — The list opens with the current game visible and highlighted, above the bottom fade.

**Evidence** — check `G-LAYOUT-01` · metrics: active row y 771-829px in a 657px viewport (desktop-1366) · shots: [guest-live@desktop-1366-idle-who-would-win.jpg](shots/G-LAYOUT-01/guest-live@desktop-1366-idle-who-would-win.jpg), [guest-live@desktop-1366-idle-contexto.jpg](shots/G-LAYOUT-01/guest-live@desktop-1366-idle-contexto.jpg)

**Files**
- `src/views/Trivia/MiniGame.tsx:672` — .rail-list has no scroll handling; only the mobile strip (the useLayoutEffect above it) reveals the active entry
- `src/views/Trivia/MiniGame.tsx:249` — the rail height is set here by the ResizeObserver, so the scroll must run after the first height is applied

**How to fix**
- Change: After the rail has its height, set .rail-list scrollTop (not scrollIntoView, which can move the page) so the [aria-current="true"] row is fully visible above the 52px fade, once per gameId.
- Reuse: the reveal logic of the mobile strip useLayoutEffect in src/views/Trivia/MiniGame.tsx

**Acceptance criteria**
- On /who-would-win the highlighted row is visible in the game list without scrolling
- assertion #1: guest · desktop-1366 · `/who-would-win` · waitFor aside.rail .rail-item.is-active → wait 1500 ⇒ withinViewport aside.rail .rail-item.is-active
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1153-live-003`

### UIC-20261225-1153-live-004 · Home hero button is capitalised "Log In / Sign Up", everywhere else "Log in / Sign up"

**polish** · frontend · copy · guest · persona guest · viewports phone-390, tablet-768, desktop-1366 · env live · status open
Where: `/` (guest hero) · `.hero-cta-row button >> nth=1` · rule `copy` · acceptance proven to fail before the fix (prod mode)

**Current** — "Log In / Sign Up" on the hero; the guest panel, drawer, profile gate and ranks modal say "Log in / Sign up".

**Expected** — "Log in / Sign up" everywhere.

**Evidence** — check `G-LAYOUT-01` · metrics: hero label Log In / Sign Up (desktop-1366) · shots: [guest-live@desktop-1366-idle-home.jpg](shots/G-LAYOUT-01/guest-live@desktop-1366-idle-home.jpg), [guest-live@phone-390-idle-home.jpg](shots/G-LAYOUT-01/guest-live@phone-390-idle-home.jpg)

**Files**
- `src/views/Landpage.tsx:137` — the label (and the SwapText reserveWidth on line 136)

**How to fix**
- Change: Use "Log in / Sign up" on lines 136 and 137 (and the comment on line 48).

**Acceptance criteria**
- The hero auth button reads "Log in / Sign up"
- assertion #1: guest · desktop-1366 · `/` · wait 2000 ⇒ text .hero-cta-row button >> nth=1 Log in / Sign up
- verify: `node scripts/ui-check/verify.mjs UIC-20261225-1153-live-004`
