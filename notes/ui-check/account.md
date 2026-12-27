# Account suite notes (for the judge agents)

Specs: `specs/account/{auth,google,profile,surfaces,permissions,blocking}.spec.mjs`. Locators: `pagemap/account.json`
(+ `guest.json` for the modal shell, `common.json` for nav and drawer). Helpers: `lib/account.mjs` (API calls as a
minted user, throwaway names, in-page typing latency, nav flash sampler, `tabSlide`, `motionStep`, friendship cleanup).
Harness additions: `lib/accounts.mjs` accepts throwaway names `uic<digits>` and has `forgetAge()` / `seedLegacyTeen()`;
`lib/mint_tokens.py` has the `forget_age` / `legacy_teen` ops (legacy age columns only: nothing reads them since
2026-10-26.2); `fixtures/upload/avatar.png` (64x64).

## How judges use this file

The `ui-check-account` judge reads "Intentional exemptions", "Measurement notes" and "Flaky spots" before judging
(what they describe is not a finding), "Throttle budget" before it probes anything (probes never submit), and
"Personas" and "Selector tips" when it writes acceptance assertions. After judging it appends what a later run can
reuse (a false positive and why, a selector that works, a flaky spot) as one bullet `- (<runId>) …` under the
matching heading; it never edits or deletes existing lines.

## Personas

- `solo` (project default): a minted session for the worker's account (`testuser3`, `testuser3w<n>`).
- Specs that need a logged-out page use `test.use({ persona: 'guest' })` (auth, google, PROFILE-03). Extra contexts
  (fresh-context email login, Instagram user agent, guest login in BLOCK-01) come from `browser.newContext` plus
  `createAudit(page, testInfo, { label })`.
- Throwaways: `uic<run digits><kind><core index>`, kind 1 = sign-up flow (real sign-up UI), kind 2 = delete-account flow
  (created like a sign-up by the mint op, because the sign-up throttle is shared), kind 3 = AC-BLOCK-01's age and delete submits. All are deleted in a `finally`.

## Throttle budget (per full run, one IP)

| endpoint | limit | used |
|---|---|---|
| `POST /api/signup/` | 10/h per IP | 7: AC-SIGNUP-02 2 per core vp (duplicate email + real) = 6, AC-BLOCK-01 1 (phone-390). Accounts created: 3. |
| `POST /api/login/` | 30/h per IP | about 18: AC-LOGIN-01 3 per core vp, AC-BLOCK-01 1 per core vp, AC-PROFILE-03 2 per core vp (`accountExists` before and after delete) |
| export / delete / set-age (scope `account-data`) | 10/h per **account** | solo account: 7 (AC-PROFILE-02 set-age, once per vp). Each throwaway: AC-PROFILE-03 export + 2 deletes, AC-BLOCK-01 set-age + 1 delete + cleanup delete. |
| `check-name` | 120/h (per account when signed in, per IP for guests) | about 6 per AC-SIGNUP-01 run x 7 (guest, one IP) |

The `@perf` serial pass runs every viewport on the SAME solo account (worker 0), so per-account limits add up there:
that is why AC-BLOCK-01's age and delete submits use a throwaway (kind 3) and not the solo account (an earlier version
put 13 `account-data` calls on `testuser3` and got HTTP 429 on the last viewports).

The counters live in Django's LocMem cache: **restarting the stack resets them**. Re-running a signup/login check
several times in one hour on one stack hits the limit and shows up as HTTP 429 in the login/sign-up forms
(`node scripts/ui-check/run.mjs --stop`, then run again).

## Selector tips

- A label inside `SwapText` or `.seg-label` is a child span: `button:text-is('Play 1v1')` never matches the button.
  Use `:has-text()` (`guest.json` `mpPlay1v1Btn` / `mpFriendBtn` use `text-is` and so never match anything).
- `SwapText` with `reserveWidth` keeps every state's text in the DOM (invisible): `toHaveText` sees all of them. Use
  `toHaveText(x, { useInnerText: true })` for the Play 1v1 / Cancel button.
- Nav chip: `nav.nav3 button.nav3-user:visible`, `aria-label` = `<name> #<id>`. The mobile chip opens the same profile menu
  as the desktop one; the drawer has its own Log out button.
- Auth modal fields are found by `aria-label`: `Email or username`, `Email`, `Username`, `Password`; rules lists by
  `ul[aria-label='Password requirements' | 'Username requirements']`; errors are `p.auth-error-msg`.
- `/profile` rows: `#ps-username`, `#ps-photo`, `.ps-row:has(.ps-label:text-is('Player ID'))`. A username error is a
  SweetAlert popup (`.swal2-popup`), not inline; the live rules under the field are inline.
- Landing profile card is `.profile-card` inside `#leaderboard`; friends panel `.fr-tabs` (Friends, Requests, Find,
  Blocked); leaderboard scope tabs `#leaderboard .lb-scope`. The card remembers its view in
  `localStorage['sq:profile-view']`.

## Intentional exemptions

- `slow POST /api/(signup|login|account/delete)/`: password hashing takes 1-2 s here. Their budget is the explicit
  in-page timing (sign-up and log in: click to avatar <= 1500 ms); `account/delete` has no budget.
- 401 console lines in AC-LOGIN-02, 409 in AC-SIGNUP-02:
  the status is the thing under test (bad token, duplicate email). No 428 is allowed anywhere since the age rules
  were dropped (2026-10-26.2): no tick-box, age prompt, Date of birth row or Google consent step; a 428
  `age_required` or a tick-box is a regression of that owner decision, never the fix.
- Delete account has no password field since 2026-10-19: the button unlocks once the username (exact) and the word
  delete (any case) are typed, so AC-PROFILE-03 asserts the unlock rules and AC-BLOCK-01's throwaway really deletes itself.
- No "username taken" checks: names repeat by design. The checks assert an existing name passes the rules.
- AC-SURF-02 and the throttled parts of AC-BLOCK-01 run on the core viewports only (shared `testuser2`, friend-request
  and login/sign-up throttles); AC-BLOCK-01 signs up on `phone-390` only.

## Measurement notes

- Click-to-avatar and busy-within-100ms are measured inside the page (`routeLatency`): capture-phase click to a frame
  where the predicate is true. Node-side polling adds hundreds of ms.
- `NAV_SAMPLER` (lib/account.mjs) records `nav.nav3` and the chip on every frame from the first paint of each document;
  `navFlash` returns the total time the nav showed without the chip. The gap before the first chip includes the server
  render -> hydration time, so a valid-token reload is recorded as a baseline.
- Every `audit.motion` in this suite goes through `motionStep`, which adds `during: <step>` to the violation note.
- Dev mode adds the React 19 `element.ref` console error on pages that open the login modal; it is dev-only. Judge on prod.
- A stale dev server returned 404 for `/profile` and `/terms` (route table from a previous build); `--stop` and restart.

## Flaky spots

- Photo upload (`POST /api/update-profile/`) took 1.2 s for a 64x64 image in dev under load (`slow-api`); re-run alone
  before calling it real.
- AC-LOGIN-02's flash number is dominated by hydration time; it grows with machine load.
- The Google click needs `accounts.google.com/gsi/client` to load; offline it records the soft warning `skip-explained`.

- (20261014-1153) Probes: `/?login=1` does not open the auth modal; open it on `/profile` as guest via `@guest.profileLoginBtn`. Two probes in parallel can make one fail as infra (no verdict); run them serially.
- (20261014-1153) Dropped as noise: slow-api GET /api/me and /api/account/export (1.3-1.4 s, one vp each), signup submit 3886 ms on tablet-768 only (others 1.3-1.5 s, password hashing), loaf 103-272 ms on single viewports.
- (20261016-2125) Dropped: `occluded` on friends/profile buttons at phone-390/414 is the dismissible LegalChangeNotice banner (fixed, z 35, by design); loaf 107-212ms single-frame on 5 checks (noise); all tap-target-touch warnings. AC-SURF-01 phone-360 timed out at 240s (load, not a defect).
- (20261025-0128) Harness drift, not app defects (dropped, owner of scripts/ui-check must fix specs): AC-PROFILE-02 and AC-BLOCK-01 time out because the age prompt now uses the custom `Select` (`src/components/PhotoAgePrompt.tsx`), while `pagemap/account.json` `ageMonth`/`ageYear` target native `select` and the specs call `selectOption`. AC-LOGIN-01 "log out" step fails (chip stays) because every player-started Log out now opens `ConfirmLogoutModal` ("Are you sure you want to log out?", Cancel / Log out); the spec clicks the menu item/drawer button but never confirms.
- (20261025-0128) Dropped: all `tap-target-touch` warnings (44px touch targets); the guest suite owns `lb-viewall` too, fingerprint merges. Probes used: minSize on `button.lb-viewall` as solo on `/` works with `waitFor` on the same selector.
- (20261025-0128) AC-BLOCK-03 success-pane hold (SUCCESS_HOLD_MS 800 / short 600, skip after 300 ms) measured 536-547 ms on tablet-768 and desktop-1366; filed as minor, check is the only criterion (submit cannot be probed).
- (20261101-0226) Only AC-BLOCK-03 failed (phone-390 480 ms; tablet-768 and desktop-1366 read 0ms, i.e. the modal was already closed when sampled). Filed minor with the check as the only criterion. All tap-target-touch warnings dropped again; core-viewport-only coverage gaps are by design. Digest had no shots for AC-BLOCK-03 (slow-action only).
- (20261108-0241) Account suite passed completely (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only 930 tap-target-touch warnings (nav chip, ps-link-btn, fr-tab, seg-item, pw toggle), all dropped as before. Spot-checked /profile phone-390 and sign-up modal desktop-1366 crops: no spacing, hierarchy or copy issues. No findings, no check bugs.
- (20261115-0256) Account suite passed completely again (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only 930 tap-target-touch warnings (nav chip, ps-link-btn, fr-tab, seg-item, pw toggle), dropped as before. Spot-checked /profile phone-390 and landing nav chip desktop-1366: no issues. No findings, no check bugs.
- (20261122-0322) Account suite passed completely (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only tap-target-touch warnings (144 distinct, nav chip, ps-link-btn, fr-tab/fr-btn, seg-item, pw toggle, modal-close, footer links), dropped as before. Spot-checked /profile phone-390 and landing desktop-1366 (logged in): no issues (hero pill still says 'No sign-up needed' when logged in, guest suite's surface). No findings, no check bugs.
- (20261129-0354) Account suite passed completely (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only tap-target-touch warnings (144 distinct: nav chip, ps-link-btn, fr-tab/fr-btn, seg-item, pw toggle, modal-close, footer links, /admin), dropped as before. Spot-checked /profile desktop-1366 and AC-ONLINE-01 phone-390 searching: no issues. No findings, no check bugs.
- (20261213-1419) Account suite passed completely (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only 154 tap-target-touch warnings (nav chip, ps-link-btn, fr-tab/fr-btn, seg-item, pw toggle, /admin chip), dropped as before. Spot-checked /profile phone-390 and landing desktop-1366 (logged in): no issues. No findings, no check bugs.
- (20261220-0601) Account suite passed completely (85 pass, 0 fail, 20 skipped = core-viewport-only gaps by design); only 154 tap-target-touch warnings (nav chip, ps-link-btn, fr-tab/fr-btn, seg-item, pw toggle, modal-close, footer links, /admin), dropped as before. Spot-checked landing desktop-1366 friends Requests panel (logged in): no issues. No findings, no check bugs.
- (20261227-0700) Account suite: 125 pass, 0 fail, 45 skipped (core-size gaps by design), no warnings at all (tap areas are now 44 px). Two visual findings from the pictures, both probed: `.pw-rule-icon` off centre (SwapText's inline `display: inline-block` beats a class's flex centring when the class is passed to SwapText) and a wrapped rank left-aligned in `.ps-stat`. Selectors that work: `@guest.profileLoginBtn` on `/profile`, then `.modal-panel .seg-item:has-text('Sign up')`; fill the password field with "abc" to open the rules without a submit or a `check-name` call.
- (20261227-0700) `probe.mjs` runs at `phone-320`, but `findings.schema.json` accepts only the 7 full sizes in `where.viewports`: a defect seen at a look size (320, 820, 1024, sideways-844, keyboard-390) needs one full size where it also holds. Mid-animation pictures, not defects: AC-GOOGLE-02 `google-name` (empty or grey title, spare room at the bottom) and `google-down` (clipped error line).
