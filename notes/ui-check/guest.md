# Guest suite notes (for the judge agents)

Specs: `specs/guest/{layout,navigation,modals,motion,perf,permissions,a11y}.spec.mjs`. Locators:
`pagemap/guest.json` (+ `pagemap/common.json` for nav and drawer). Helpers: `lib/guest.mjs`. Game list:
`lib/games-catalog.mjs` (`visibleGames()`, `hiddenGames()`, parsed from `src/utils/GameUtils.tsx` and
`NOT_ONLINE` in `src/utils/roomSizes.ts`).

## How judges use this file

The `ui-check-guest` judge reads "Intentional exemptions", "Measurement notes" and "Flaky spots" before judging
(what they describe is not a finding) and "Selector tips" when it writes acceptance assertions. After judging it
appends what a later run can reuse (a false positive and why, a selector that works, a flaky spot) as one bullet
`- (<runId>) …` under the matching heading; it never edits or deletes existing lines.

## Selector tips

- The app has no `data-testid`. Stable hooks: `.nav3`, `.nav3-links`, `#nav-drawer` / `.drawer-panel`,
  `.modal-backdrop` > `.modal-panel` (role=dialog, aria-label = title), `.modal-title`, `.modal-close`,
  `.site-footer-feedback`, `aside.rail .rail-item` (desktop), `.rail-strip .rail-chip` (mobile), `section.stage-col h1`
  (game title), `.stage-col .idle` (idle screen), `#games-grid .gtile` (landing cards, `<a href>` unless disabled),
  `footer.site-footer`, `.auth-tabs` / `.seg-thumb` (segmented tabs).
- Breakpoints: nav desktop links vs hamburger at 900px (so phone-* and tablet-768 get the drawer, tablet-1280 and
  desktop get links); rail vs chips at 820px (tablet-768 gets chips).
- The template wrapper is `#root > div` (framer `motion.div.w-full.h-full` from `src/app/template.tsx`).
- A modal opened from the mobile drawer has no surviving trigger (the drawer unmounts), so focus-return is tested
  with triggers that stay mounted: nav Log in (desktop) or the guest panel CTA (<=900px), `.site-footer-feedback`,
  `.lb-viewall`, the game page `(i)` buttons. The `/` page is the only one with the guest panel.
- `/coming-soon` renders the "Soon" variant of `NoPageFound` (title "Nothing here yet") with HTTP 200; `/definitely-not-a-route` and hidden slugs
  return a real 404. Legal pages (`/privacy`, `/terms`) use a plain `<main>` (no `.page`), so `audit.goto` waits on
  `main article h1` for them.
- `/admin` for a guest: `.admin-placeholder` ("Admins only"); `Checking access...` shows first.
- Leaderboard Global/Friends tabs exist only when signed in. The guest equivalent of "segmented tabs" is the login
  modal's Log in / Sign up (`.auth-tabs`). Global/Friends belongs to the account suite.

## Intentional exemptions

- `slow GET /api/get-users/` (`LOCAL_LOAD` in `lib/guest.mjs`) is allowed in the parallel-pass guest `audit.console()` calls: it
  answers 161 bytes in ~0.25s idle, but four browsers on one local `runserver` push it past 1s. The `@perf` tests run
  alone (one worker) and do NOT allow it.
- The 404 routes' document response and Chrome's "Failed to load resource ... 404" console line are allowed, and only
  in the loop that visits 404 routes (per route in G-LAYOUT-01, once after the loop in G-PERM-02).
- Dev-server HMR websockets (`/_next/hmr`) are not counted as a guest socket in G-PERM-03.
- `tap-target-touch` warnings (44px on touch) are soft by design. The footer, rail chips (40px high), the
  hamburger (38px), `(i)` buttons (30px) and the nav brand all warn on touch viewports. The digest shows at most
  20 warning lines per suite, then a `(suite guest)` trailer pointing at results.json.

## Measurement notes

- `recordFrames(page, selector, fn, {tail})` samples a selector on every animation frame from before `fn` until
  `tail` ms after it. A fixed-length window is wrong: a slow click falls outside it. Use it for fades, slides and
  modal entrance/exit. Entrance/exit "animated" means at least one part-way frame (0.03 < opacity < 0.97); counting distinct steps broke on a busy machine that drops frames.
- Route-change latency is measured inside the page (`routeLatency`): capture-phase click to a predicate on a
  frame. Node-side `audit.timing` with `expect(...).toHaveText` adds CDP round trips and up to 250-500ms of
  polling lag, which put 300ms-class noise on a 1000ms budget. Same for the search filter (`searchLatency`).
- `valleys(opacities)` is a zigzag with a 0.4 minimum swing. Clean route change = 1 valley (out once, in once).
- The prod template fade ends with a one-frame opacity flash (see report): WAAPI finishes at 0 (or 1) and the
  inline style catches up one frame later. The check reports it as `double-transition` (3 dips).
- Perf budgets (TTFB 800, LCP 2500, CLS 0.1) apply in prod only. Home is loaded twice and the second load is
  measured. Even so, a TTFB or LCP spike can still come from load (4 workers, one Django): re-run that viewport
  alone (`--only G-PERF-01 --vp <id>`) before calling it real. CLS on phones is real (legal notice).
- `--live` runs (`guest-live@<vp>`, digest `· env live`): any non-GET/HEAD request or websocket to a remote origin is
  aborted and fails the test as `live-write`. A `live-write` is never a site bug to file: it is the guard doing its job.
  Known cause: Google Identity Services (`accounts.google.com/gsi/...`) may POST when the login modal mounts the Google
  button; that conservative failure is correct (the check must not send it). Report it to the owner instead of filing a
  finding, and leave the check untagged rather than loosening the guard. Live perf numbers include real network latency.

## Flaky spots

- Stack start: `run.mjs` starting Django itself hung twice in this session (log showed nothing after the header, port
  never opened); starting `manage.py runserver` by hand with the same env worked immediately. See the report.
- Dev mode (`--mode dev`) is for fix loops only: first compile of each route takes 5-20s, the HMR socket and React 19
  `element.ref` dev warnings add console noise. Judge on prod.
- `loaf` (long animation frame) findings depend on CPU. They repeat at 140-250ms on the same transitions at every
  viewport, so they are treated as real, but compare against a single-worker run before filing.
- G-MODAL-01 saw one `net::ERR_CONNECTION_REFUSED` console error on `/` (prod, run 20261012-1350, right after Django
  was started by hand). It never repeated in 3 later full runs.
- (20261014-1153) Probes took 60-100s each with the full stack under load; `axe: ["color-contrast"]` with the guest-panel login modal open reproduces the white-on-#ff6a1a failures; `style` with `main article p a[href^='mailto:'] >> nth=0` works on /privacy.
- (20261016-0003) Probes run in parallel clobber each other result output (all four printed probe 1); run them one at a time. loaf on /name-logo (205ms) was not probed or filed. prod main lacks the min-size on .auth-pw-toggle; home CLS on tablet-768 (~0.135) comes from LegalChangeNotice mounting post-hydration.
- (20261016-2125) G-A11Y-01 .lb-row avatar contrast (white on #ff6a1a) failed in the run but a local probe (phone-390, axe color-contrast) passed: depends on leaderboard rank data, filed with a check criterion. G-LAYOUT-01 `occluded` by `.lcn-wrap` (fixed, dismissible LegalChangeNotice) is treated as intentional, not filed.
- (20261025-0128) G-A11Y-01 `.lb-row` avatar contrast failed again in the run (white on #ff6a1a) while a local phone-390 axe probe on `/` passed: leaderboard rank data decides it; the code cause is `AVATAR_COLORS` in `src/constants/leaderboard.ts` + hard-coded `#fff` in `Avatar.tsx`. Filed with a check criterion only.
- (20261025-0128) G-LAYOUT-01 `clipped` on `.rail-name` "Guess the Series Winner" is real (167px box, 169px text, ellipsis shows); probe `minSize` on `aside.rail .rail-item:nth-of-type(1) .rail-name` reports the box width, so it works as a failing criterion. Same defect appears in G-NAV-03 (dropped as duplicate).
- (20261025-0529-live) Live run: G-A11Y-01 `.lb-row` avatar contrast failed again live (white on #ff6a1a) while a local prod probe (phone-390, axe color-contrast) passed: data-dependent; filed with check criterion `guest@<vp>` (the validator rejects `guest-live@` project ids). G-LAYOUT-01 `clipped` rail-name "Guess the Series Winner" (169px text in 167px box, desktop-1366, every game route) reproduces locally: `minSize` on `aside.rail .rail-item:nth-of-type(1) .rail-name` works as proof. ~430 warnings are tap-target-touch (soft by design).
- (20261101-0226) Guest suite 105/105 pass, no FAIL sections; all ~540 warnings were tap-target-touch (soft). Visual pass found one copy mismatch: rail header `ALL GAMES 12` (counts the coming-soon tile) vs hero `11 GAMES`; probe `text` on `aside.rail .rail-head` at /tictactoe works. Translucent nav showing content blurred behind it (phone/desktop bottom shots) is the design, not filed.
- (20261108-0241) Guest suite 105/105 pass, no FAIL sections; all 2416 warning instances are tap-target-touch (soft). Rail `ALL GAMES 12` vs hero `11 GAMES` mismatch from 20261101-0226 still reproduces (probe `text` on `aside.rail .rail-head` at /tictactoe, desktop-1366); refiled as polish copy finding.
- (20261115-0256) G-MOTION-01 loaf on /name-logo (229ms, phone-390 only, `#document.onclick`) did not reproduce: home card click to /name-logo probed twice on phone-390 prod, longest frame 0ms both times. One-off CPU spike (4th time this route showed a single-viewport loaf); dropped, not filed. The 521 extra guest warnings are all tap-target-touch (soft by design).
- (20261122-0322) Guest suite 105/105 pass, no FAIL sections; all 2416 warning instances are tap-target-touch (soft). Rail `ALL GAMES 12` vs hero `11 GAMES` still reproduces (probe `text` on `aside.rail .rail-head` at /tictactoe, desktop-1366); refiled as polish. probe.mjs has no `--ports` flag (the --keep-stack run finds the stack itself).
- (20261129-0354) Guest suite 105/105 pass, no FAIL sections; all 2416 warning instances are tap-target-touch (soft). Rail `ALL GAMES 12` vs hero `11 GAMES` still reproduces (probe `text` on `aside.rail .rail-head` at /tictactoe, desktop-1366, prod); refiled as polish. No sheets exist when nothing fails, so the visual pass had only probe crops.
- (20261213-1419) G-A11Y-01 `.lb-row:nth-child(6) > span:nth-child(2)` (fg #e9e9ea on #036eb1, 4.47) and `.lb-foot-note > span` (fg #73726f on #1c1c1e) are mid-animation colour blends (staggerItem row fade-in / SwapText fade): axe ran right after `#games-grid .gtile` appeared. Local probes (desktop-1366 after 1.5s, tablet-1280 immediately, twice) passed; dropped, not filed. The check should wait for the leaderboard to settle before `audit.a11y()`.
- (20261213-1419) G-NAV-01 `#games-grid scrolled into view` timeout on tablet-1280 only did not reproduce: probe click Games from `/` (grid top 76px) and from /tictactoe (route to `/#games-grid`) both scroll in. Smooth-scroll (`html{scroll-behavior:smooth}`) under 4 workers; dropped. `withinViewport #games-grid` always FAILS (grid is 733px tall in a 720px viewport), use `#games-grid .gtile >> nth=0` instead.
- (20261213-1419) Rail `ALL GAMES 12` vs hero `11 GAMES` still reproduces (probe `text` on `aside.rail .rail-head`); refiled as polish. No G sheets this run (only 2 failing checks, both dropped).
- (20261220-0601) G-A11Y-01 failed on 3 viewports (phone-390, tablet-1280, desktop-1920) with `.lb-row` / `.tnum` color-contrast at 2.7-4.4 on different nodes per viewport: mid-fade blends again (same as 20261213-1419). Local phone-390 probes (axe color-contrast on `/`, with and without a 2.5s settle) both passed. Dropped as a finding and filed as check bug `g-a11y-01-leaderboard-mid-animation` (spec waits only for `#games-grid .gtile`). Rail `ALL GAMES 12` vs hero `11 GAMES` still reproduces (probe `text` on `aside.rail .rail-head` /tictactoe desktop-1366); refiled polish. No G sheets this run.
- (20261220-0717-live) G-A11Y-01 phone-390 live: `div[role="status"] > p` on / is the CourtLoader label "Loading the board…" (var(--muted) pulsing opacity .5-1, loaderPulse) at 3.86; local prod axe color-contrast probe passed. Mid-animation again; dropped, check bug g-a11y-01-leaderboard-mid-animation (same key). Rail `ALL GAMES 12` vs hero `11 GAMES` still reproduces (probe text on aside.rail .rail-head); refiled polish. ~450 warnings all tap-target-touch.
- (20261227-0700) G-MODAL-01 `snap .modal-panel` on desktop-1920 only (4 of 20 open/close steps) is dropped frames, not a missing animation: without a GPU the full-screen `backdrop-filter` blur leaves 91-147ms between frames, so the 0.28s fade often has 1 part-way frame. 12 cycles repeated alone all passed; with the blur off each had 5-7. Dropped, check bug `modal-fade-software-render`.
- (20261227-0700) Rail `ALL GAMES` count is fixed (11, same as the hero). No warnings in the guest suite. Filed 2 polish findings: legal/credits `main article h1` in the body font, `.mp-choice .fp-sub` left-aligned over a centred button. `style` on `font-family` needs the full string `"Russo One", "Russo One Fallback", system-ui, sans-serif`; run probes one at a time (one started right after another failed with an infra error, fine on retry).
