# UI Shell Constraints (non-game chrome)

**Scope:** everything a player sees that is *not* a game renderer — the App Router shell, routing,
navigation, pages/views, modals/overlays, the shared `components/ui/` and `components/motion/`
toolkits, and their styling conventions. Game renderers (`src/Game Renderers/*.tsx`) and the in-game
stage/idle/loading/feedback/end-of-game system are `docs/GAME_DESIGN_CONSTRAINTS.md` territory — this
doc does not repeat any of those rules (`Stage`, `GameFrame`, `CourtLoader`, `TeamCrest`,
`SubmitGuessPopup`, `.stage-*`, `.playing-wrap`, `.feedback-slot`, etc. are covered there).

The frontend is Next.js 16 (App Router) + React + TypeScript, migrated from Vite/React Router in
Sept 2026. Route files live in `src/app/`; page components live in `src/views/` (not `src/pages/`).

**Reference implementations** (read these before touching shell code):

| Concern | Reference |
|---|---|
| Root layout + global CSS + providers | `src/app/layout.tsx`, `src/app/providers.tsx` |
| Page shell (`app-shell` + `Navigation` + `main.page`) | `src/views/Landpage.tsx`, `src/views/LeaderboardPage.tsx`, `src/views/AllGames.tsx`, `src/views/Trivia/MiniGame.tsx`, `src/views/Admin.tsx` |
| Routing / route-level transition | `src/app/[game]/page.tsx` (one dynamic route for every game), `src/app/template.tsx` + `src/context/PageTransitionContext.tsx` + `src/hooks/useNavigate.ts` |
| Single overlay host | `src/components/ModalHost.tsx`, `src/context/ModalContext.tsx`, `src/components/ui/Modal.tsx` |
| Shared design-system primitives | `src/components/ui/index.ts` |
| Dropdown (pick one of a list) | `src/components/ui/Select.tsx` + `src/styles/Select.css` (UI-24) |
| Sliding tab/pill switcher | `src/components/motion/SegmentedTabs.tsx` + `src/styles/SegmentedTabs.css` + `springs.thumb` in `src/motion/tokens.ts` |
| Animated label swap ("Copy"→"Copied!") | `src/components/motion/SwapText.tsx` (see `src/components/modals/FeedbackModal.tsx`) |
| One-shot system messages (not modals) | `src/utils/Alerts.tsx` |
| Game visibility | `visibleGames` in `src/utils/GameUtils.tsx` |

Everything below is measured from the live codebase. Where the code is inconsistent, the DOMINANT
pattern is documented and the exception is called out explicitly — nothing here is an aspirational
convention the code doesn't actually show.

---

## Rule UI-1: A page owns its own shell — `.app-shell` → `<Navigation>` → `<main class="page …">`

There is no shared `<Layout>` wrapper. `src/app/layout.tsx` + `src/app/providers.tsx` only set up
global CSS, providers and the `#root` container; each top-level page (`src/views/Landpage.tsx`,
`src/views/Trivia/MiniGame.tsx`, `src/views/Admin.tsx`) renders the shell markup itself. The
`.app-shell` / `.page` rules live in `src/styles/LandPage.css`.

```tsx
❌ WRONG — the root layout wrapping every page in a shared shell
// src/app/layout.tsx
<Providers><AppShellLayout>{children}</AppShellLayout></Providers>

✅ RIGHT — every page renders its own shell (Landpage.tsx)
<div className="app-shell">
  <Navigation />
  <main className="page">
    {/* page content */}
  </main>
</div>
```

`src/views/NoPageFound.tsx` (rendered by `src/app/not-found.tsx` and `src/app/coming-soon/page.tsx`)
is the one page that skips the shell (no `Navigation`, no `.app-shell`/`.page`) — it renders a
full-bleed centered message. That is a deliberate exception for the not-found state, not something
to copy for a real page.

## Rule UI-2: A new game is a catalogue entry that the single `[game]` route serves, never a new page

`src/app/[game]/page.tsx` is the one route for every game path: `generateStaticParams` is built from
`visibleGames` in `src/utils/GameUtils.tsx` (minus `coming-soon`, which has its own
`src/app/coming-soon/page.tsx`), `dynamicParams = false` makes every other slug a 404, and it always
renders the same `<MiniGame />`. `MiniGame` resolves the game from the URL
(`games.find(g => g.urlPath === pathname)?.id` in `src/views/Trivia/MiniGame.tsx`)
and hands it to `<GameArea>` (`src/components/GameArea.tsx`), the whole playable area: title row, stage, list of games,
Multiplayer card. The home page mounts the same `GameArea` under the hero (`HomeGame.tsx`, `embedded`: no list of games and no Multiplayer card): Series Winner in `QuickPlay.tsx` beside `MatchPitch.tsx` (Play 1v1, See all games). So a game works in both. Below it the sign-up or profile card stands next to the leaderboard, the same `Leaderboard.tsx` as `/leaderboard` (`home`: the top 5 and a link to the page).

```tsx
❌ WRONG — a bespoke page per game
// src/app/new-game/page.tsx
export default function NewGamePage() { return <NewGameScreen />; }

✅ RIGHT — nothing to route by hand: add the entry to games[] and the [game] route serves it
{ id: "new-game", name: "New Game", urlPath: "/new-game", /* … */ }
```

Adding a game is a `Game` entry in `src/utils/GameUtils.tsx` — the touchpoints are in
`GAME_DESIGN_CONSTRAINTS.md` → "Adding a game"; never a new file under `src/views/` or `src/app/`.

## Rule UI-3: A place in the menu is its own page, never a section of the home page

`src/components/Navigation.tsx` is the same on every page: Games opens `/all-games`, Play online `/online`, Leaderboard
`/leaderboard` (Stefan, 2026-12-30). Each is a real link through `pageLink(path)`: it marks the current page, asks the leave
question in a room or match, and a modified click opens a tab. Ranks and Feedback open windows.

```tsx
❌ WRONG — a menu item that scrolls the home page
<button onClick={() => glideTo(() => sectionTop("games-grid"))} className="nav-link">Games</button>

✅ RIGHT — Navigation.tsx
<a {...pageLink("/all-games")} className="nav-link">Games</a>
```

A page never scrolls itself to `location.hash` in a mount effect: `PageTransitionContext` places every page (UI-25), with
`sectionTop` (`src/utils/ScrolllToSection.tsx`): it sums `offsetTop` up the `offsetParent` chain minus the target's
`scrollMarginTop` (76px: the 64px header + 12), never `scrollIntoView()`, whose rect-based target lands short while
`src/app/template.tsx`'s enter transform (`scale: 0.98`) runs. Online play has its own layout-based scroll, for boxes that
are still swapping and gliding: MULTIPLAYER_CONSTRAINTS MP-17.

## Rule UI-4: One CSS file per page/feature, imported by its owner; the shared layers are imported once, in `layout.tsx`

Feature/page stylesheets live in `src/styles/<Name>.css` and are imported by the component that owns
them (`Navigation.tsx` → `Navigation.css`, `ui/Modal.tsx` → `Modal.css`, `views/Landpage.tsx` →
`LandPage.css`, `views/Trivia/MiniGame.tsx` → `MiniGame.css`, `motion/SegmentedTabs.tsx` →
`SegmentedTabs.css`). All CSS is global under Next (no CSS Modules), and the shared layers are
imported once in `src/app/layout.tsx`: `theme.css`, `ui.css`, `src/index.css` (Tailwind import),
`src/App.css` (`#root`), and `LandPage.css` + `GlobalStyles.css` — the last two globally on purpose,
because `LandPage.css` owns `.app-shell`/`.page` that game and admin pages rely on, and Next would
otherwise scope them to `/`.

```tsx
❌ WRONG — a shell component re-importing the shared layers
import "../styles/theme.css";   // already global via app/layout.tsx
import "../styles/ui.css";

✅ RIGHT — src/components/Navigation.tsx: only the feature's own CSS file
import "../styles/Navigation.css";
```

Note: `src/views/Admin.tsx` and `Landpage.tsx` also re-import `LandPage.css`/`GlobalStyles.css`
(harmless duplication; don't add more).

## Rule UI-5: Shell/page markup styles with hand-written CSS classes, not Tailwind utilities

Tailwind is live (`@import "tailwindcss";` in `src/index.css`, loaded by `layout.tsx`;
`postcss.config.js` uses `@tailwindcss/postcss`, which finds the sources itself; there is no `tailwind.config.js`),
but no shell page (`Navigation.tsx`, `src/views/**`, `src/components/modals/**`,
`src/components/ui/**`) styles itself with utilities. They use classes from their own page CSS plus
the shared `ui.css` classes (`.btn`, `.chip`, `.field`, `.surface`, …) and inline `style` for
one-offs.

```tsx
❌ WRONG — new nav item styled with Tailwind utilities
<button className="flex items-center gap-2 px-3 py-2 text-sm text-white/70 hover:text-white">Games</button>

✅ RIGHT — src/components/Navigation.tsx, styled via Navigation.css
<button type="button" onClick={() => go("games-grid")} className="nav-link">Games</button>
```

**Exception:** `src/app/template.tsx` uses `className="w-full h-full"` (the only live Tailwind
utility in the shell). Don't use it as a template.

## Rule UI-6: New component-scoped classes take a short, unique prefix — all CSS is global

Every class is global. Shell components avoid collisions with a per-feature prefix: `.nav3-*`
(`Navigation.css`), `.gtile-*` (`ui.css`), `.lbf-*` / `.fb-*` / `.instr-*` / `.auth-*` /
`.modal-*` (`Modal.css`), `.rail-*` / `.aside-*` (`MiniGame.css`), `.admin-*` (`Admin.css`),
`.seg-*` (`SegmentedTabs.css`).

```css
❌ WRONG — generic names that will collide with something else's .card/.row
.card { border: 1px solid var(--line); }
.row { display: flex; align-items: center; }

✅ RIGHT — src/styles/Modal.css, prefixed per feature
.lbf-row { display: flex; align-items: center; gap: 11px; }
.fb-star { background: none; border: none; cursor: pointer; }
```

## Rule UI-7: Non-game chrome colors come from `theme.css` tokens, and the app is dark-only at runtime

Shell CSS reads the custom properties in `src/styles/theme.css` (`var(--surface)`, `var(--text)`,
`var(--muted)`, `var(--brand)`, `var(--line)`, `var(--shadow)`, …). Never hardcode a hex that has a
token. (Known exceptions: `src/utils/Alerts.tsx` passes `background: "#1c1c1e"` to SweetAlert2 and
the popup CSS overrides it with tokens; `.btn-primary` deliberately uses `#201005` for contrast.)

```css
❌ WRONG — a hardcoded hex where a token already exists
.new-banner { background: #1c1c1e; color: #9c9a95; border: 1px solid rgba(255,255,255,.09); }

✅ RIGHT — the same values, via theme.css tokens
.new-banner { background: var(--surface); color: var(--muted); border: 1px solid var(--line); }
```

`theme.css` also defines a `.light` palette, but `src/app/providers.tsx` strips it on every mount:

```tsx
// src/app/providers.tsx (AppEffects)
document.documentElement.classList.remove("light");
try { localStorage.setItem("nba3via-theme", "dark"); } catch { /* ignore */ }
```

Build and review shell UI as dark-only. There is no theme toggle (the unused `useTheme` hook was
removed 2026-12-07); don't wire one in.

## Rule UI-8: Every overlay goes through the single `ModalHost` + `Modal` shell

`src/components/ModalHost.tsx` is mounted once in `src/app/providers.tsx` and owns the only
`.modal-backdrop`/`.modal-panel`. `src/context/ModalContext.tsx` exposes `open(kind, payload)` /
`close()`; `src/components/ui/Modal.tsx` owns backdrop, panel, title bar, close button,
Escape-to-close, focus trap, focus restore and body-scroll lock (counted in `useFocusTrap`, so one modal
opening another never leaves the page locked), `ModalHost` makes Back close it (UI-25) and wraps it in
`<AnimatePresence>` keyed by `kind`. A new overlay is a new `ModalKind` plus a branch in
`ModalHost.tsx` and a presentational component in `src/components/modals/` that only receives
`onClose` (never its own backdrop). Current kinds: `login`, `feedback`,
`instructions`, `multiplayerInfo`, `gamePicker`, `answerReview` (lazy-loaded: it bundles every
game's review view, which only a game page in a match opens), `reportQuestion`, `ladder` (titled "Ranks"), `confirmLogout` (the "Log out?" confirm,
payload `{ onConfirm }`, opened by `useLogout().requestLogOut`; its Cancel carries `data-autofocus`, which
`useFocusTrap` focuses first). Each opens from a press, never by itself (UI-38), under the title UI-44 gives it.

```tsx
❌ WRONG — a component rendering its own overlay outside ModalHost
function ShareDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel">…</div>
    </div>
  );
}

✅ RIGHT — add a ModalKind, let ModalHost render the shared Modal shell
// src/context/ModalContext.tsx
export type ModalKind = "login" | "feedback" | "instructions" | "multiplayerInfo";

// src/components/ModalHost.tsx
} else if (kind === "multiplayerInfo") {
  title = "Multiplayer";
  content = <MultiplayerInfoModal onClose={close} />;
}
```

Use `wide` (via the `wide` flag set in `ModalHost`, as `ladder` does) rather than a custom
panel width. Open from UI with `useModal().open(kind)`; `Navigation.tsx` closes the mobile drawer
first when it opens a modal.

## Rule UI-9: One-shot system messages use SweetAlert2 via `src/utils/Alerts.tsx`; passing ones the notification at the top

Errors and one-shot confirmations go through `showErrorAlert` in
`src/utils/Alerts.tsx`, which lazy-imports `sweetalert2` (kept out of the startup bundle) and style it
with `swal2-custom-popup` / `swal2-custom-button`. `GameArea.tsx` uses it for a score the server refused
("Your score wasn't saved"). The button says "OK" unless the caller names what it does. An error that has a place on the screen goes there instead (UI-40). Reserve `ModalHost` for in-app content (forms, lists, instructions). There is no toast
library: a passing message slides in at the top through `notify()` (`Notifications.tsx`, MP-18), a question or a problem that needs an answer uses `Alerts.tsx`; the in-game "Correct! +10" line is the shell-owned feedback slot
(`GAME_DESIGN_CONSTRAINTS.md` Rule 6.1), not a toast.

Forms inside a modal report their own outcome inline instead: the auth modal (`LogInSignUp.tsx`)
and `FeedbackModal.tsx` show errors in an inline `role="alert"` slot and success as an in-modal
pane (`SuccessBadge`), never a SweetAlert.

```tsx
❌ WRONG — a one-off error routed through the modal system
open("error", { message: data.error });

✅ RIGHT — src/components/GameArea.tsx
showErrorAlert(data.error, "Your score wasn't saved");
```

The `.swal2-*` overrides live in `src/styles/LandPage.css` (global via `layout.tsx`) even though the
alerts fire from non-landing code — edit that file to change the look. `Swal.fire` is called only in
`Alerts.tsx` (its `fire` helper lets Back close the alert, UI-25); a new kind of alert is a new helper there.

## Rule UI-10: `<Button>` is for CTA-weight actions; small inline controls are hand-rolled `<button>`s

`src/components/ui/Button.tsx` (`.btn .btn-<variant> .btn-<size>` with framer-motion hover/tap, both
disabled under reduced motion) is for primary/secondary calls to action: "Play", "Log in", "Play
<today's game>", "Back to games". Small inline controls — nav links, drawer links, icon buttons, rail
chips — are plain `<button className="…">` styled by the owning page CSS.

```tsx
❌ WRONG — wrapping every small control in the CTA Button component
<Button size="sm" variant="ghost" onClick={() => go("games-grid")}>Games</Button>

✅ RIGHT — src/components/Navigation.tsx, a hand-rolled control for a small nav link
<button type="button" onClick={() => go("games-grid")} className="nav-link">Games</button>

✅ RIGHT — src/views/Landpage.tsx, a CTA using the shared Button
<Button size="lg" onClick={() => openGame(todaysGame.id, todaysGame.urlPath)}>Play {todaysGame.name}</Button>
```

Exception: modal forms use `.modal-primary-btn` (`Modal.css`) rather than `<Button>`. Follow that
inside modals; its colour is the one of UI-42.

## Rule UI-11: Icons in shell chrome are hand-written inline SVG, not an icon library

Every icon in `Navigation.tsx`, `ui/Modal.tsx`, `Landpage.tsx`, `ui/GameTile.tsx` is an inline
`<svg viewBox="0 0 24 24">` with `stroke="currentColor"`, `strokeWidth` 2–2.6 and
`strokeLinecap="round"`.

```tsx
❌ WRONG — pulling in an icon library for a new shell button
import { faBell } from "@fortawesome/free-solid-svg-icons";
<FontAwesomeIcon icon={faBell} />

✅ RIGHT — src/components/ui/Modal.tsx, matching the rest of the shell
<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
  <path d="M18 6L6 18M6 6l12 12" />
</svg>
```

**Exception:** `src/components/LogInSignUp.tsx`
is live (rendered by `ModalHost` for `login`) and imports `FontAwesomeIcon` (`faEye`/`faEyeSlash`,
`faGoogle`). Don't extend FontAwesome into new chrome and don't drive-by rewrite that file.

## Rule UI-12: Fixed/sticky chrome uses the existing z-index scale — don't pick an arbitrary number

Observed shell scale, low to high: `.nav3` (`Navigation.css`) `40` < `.modal-backdrop` (`Modal.css`) `60` < `.drawer-backdrop` and `.drawer-panel` (`Navigation.css`) `70` < `.mv` (`Challenge.css`, the loading screen on the way to a match) `85` < `.ch-host` (`Challenge.css`) `90`: a friend's challenge can be answered for a
minute, so it shows over everything, also an open window. Nothing else goes there. A new
page-level fixed/sticky element slots into this scale, and is built as UI-26 says. Local stacking inside a card (`.gtile-*` 0–2,
`.seg-label` 1, `.feedback-slot` 5 in `MiniGame.css`, `.games-search svg` 1) is a separate concern.
Existing outliers, not to be copied: `EnvBadge.tsx` `9999` (dev-only badge), the confetti layer in
`GameResult.tsx` `9998`, `AutoCompleteInput.tsx` dropdown `1000`.

```css
❌ WRONG — an arbitrary high value for a new floating element
.new-banner { position: fixed; z-index: 999; }

✅ RIGHT — src/styles/Modal.css, a level of the scale
.modal-backdrop { position: fixed; inset: 0; z-index: 60; }
```

## Rule UI-13: Reuse the existing breakpoint set — don't invent new pixel values

Shell breakpoints: `480px` / `640px` / `900px` (`ui.css` `.hide-xs`/`.hide-sm`/`.hide-md`;
`LandPage.css` reflows at `640px` and `900px`), `560px` (`Modal.css` bottom-sheet dock), and
`819px`/`820px` + `1199px`/`1200px` (`MiniGame.css` rail/aside layout; `ui.css` `--stage-max` at
`819px`). The open friend room (`FriendPlay.css`, MP-17) uses the 1px pair `639px`/`640px` with `1199px`, and
`max-height: 620px` for short phones. Per-game CSS files add their own (`400`, `480`, `620`, `760`) — that is game territory,
not a shell precedent.

```css
❌ WRONG — a new breakpoint that doesn't match anything else in the shell
@media (max-width: 768px) { .new-widget { display: none; } }

✅ RIGHT — src/styles/ui.css, one of the existing breakpoints
@media (max-width: 900px) { .hide-md { display: none !important; } }
```

Breakpoints are max-width for the shared utilities and `Navigation.css`; `MiniGame.css` mixes
`min-width: 820px/1200px` with `max-width: 819px/1199px` (keep the 1px pairing exact).

## Rule UI-14: Route-level transitions are owned by `template.tsx` + `PageTransitionContext` — pages don't add their own

`src/app/template.tsx` remounts on every route change and wraps each page in one fade/scale
(`PageFade`, `src/components/motion/PageFade.tsx`: `0.4s easeOut` in, `0.3s easeIn` out). The footer sits in
the layout, outside the template, so it wraps itself in the same file's `LayoutFade` and leaves and arrives with the page. The exit can't be animated by the App Router, so
`navigate()` in `src/context/PageTransitionContext.tsx` sets `leaving`, waits `EXIT_MS = 300` (must
match the exit duration in `PageFade`), then `router.push`. Back/Forward plays the enter fade only,
never an exit fade that would delay it. The first paint (`hasNavigated`
false) does not animate because it is the LCP. A page must not add a second whole-page
enter/exit; scroll-triggered motion inside the page (`src/components/motion/Reveal.tsx`) is fine.

```tsx
❌ WRONG — a page re-animating its own root on top of the template
const Landpage = () => (
  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
    <div className="app-shell">…</div>
  </motion.div>
);

✅ RIGHT — PageFade (template.tsx, and LayoutFade for the footer) is the one route-level transition
<motion.div
  initial={hasNavigated ? { opacity: 0, scale: 0.98 } : false}
  animate={leaving
    ? { opacity: 0, scale: 0.98, transition: { duration: 0.3, ease: "easeIn" } }
    : { opacity: 1, scale: 1, transition: { duration: 0.4, ease: "easeOut" } }}
  className="w-full h-full"
>
  {children}
</motion.div>
```

Server-rendered hero content follows the same LCP logic: `Landpage.tsx` entrances are slide-only
(`initial={{ y: 14 }}`, no opacity 0) so the static page isn't invisible before hydration. Don't
start SSR'd above-the-fold elements at `opacity: 0`.

## Rule UI-15: Use the shared `.hide-xs`/`.hide-sm`/`.hide-md` utilities for simple breakpoint show/hide

`src/styles/ui.css` defines `.hide-xs` (≤480px), `.hide-sm` (≤640px), `.hide-md` (≤900px).
`Navigation.tsx` uses `hide-md` on the desktop links, the right-side block and the username/#id
meta of the user chip (avatar-only on mobile).

```tsx
❌ WRONG — a bespoke media query duplicating a breakpoint ui.css already covers
// SomeWidget.css
@media (max-width: 900px) { .some-widget-extra { display: none; } }

✅ RIGHT — src/components/Navigation.tsx, the shared utility class
<div className="nav3-links hide-md">{navLinks}</div>
<div className="nav3-right hide-md"> … </div>
```

**Exception:** `Navigation.css` defines its own `.show-md` (hidden by default, `inline-flex` at
≤900px) for the hamburger group. Both conventions coexist; default to the shared `hide-*` set for
new work.

## Rule UI-16: Every single-track tab/pill switcher uses `SegmentedTabs`

`src/components/motion/SegmentedTabs.tsx` is the one place tab/pill switchers get their sliding
active-option thumb (a framer-motion `layoutId` span, spring `springs.thumb` from
`src/motion/tokens.ts`, `{ duration: 0 }` under reduced motion). The caller keeps its own track and
button classes for size/shape (`className`, `itemClassName`, `thumbRadius` matching the button's
border-radius); the fill and label layering come from `src/styles/SegmentedTabs.css`, so the
caller's `.is-active` rule must set only the label colour, not a background. Current users:
`Leaderboard.tsx` (`lb-scope`), `FriendsPanel.tsx` (`fr-tabs`),
`LogInSignUp.tsx` (`auth-tabs`), `UserProfile.tsx`. Override the thumb colour with `--seg-thumb-bg`
(default `var(--brand)`).

```tsx
❌ WRONG — a hand-rolled switcher that just toggles a background class
<div className="lb-scope">
  {LEADERBOARD_SCOPES.map((s) => (
    <button key={s.key} className={`lb-scope-btn${scope === s.key ? " is-active" : ""}`} onClick={() => setScope(s.key)}>
      {s.label}
    </button>
  ))}
</div>

✅ RIGHT — src/components/Leaderboard.tsx
<SegmentedTabs className="lb-scope" itemClassName="lb-scope-btn" options={LEADERBOARD_SCOPES} value={scope} onChange={changeScope} />
```

**Known not-yet-migrated exceptions:** `src/views/Admin.tsx` (`.admin-tabs`, separate gapped bordered
chips with a `tablist` role) and the `.fb-pill` filter groups in `src/components/admin/FeedbackTab.tsx`
(period/granularity toggles). Treat them as legacy; a new or reworked single-select switcher must use
`SegmentedTabs`. Multi-select toggles and free-standing chips (`rail-chip`) are not switchers.

## Rule UI-17: Navigate only through `useNavigate` — never `next/link`, `useRouter`, or `react-router`

`src/hooks/useNavigate.ts` is a drop-in for React Router's `navigate(path, { state })` that plays the
exit fade and then pushes the route (`PageTransitionContext`). The `state` option is accepted for
source compatibility but ignored — every game resolves from the URL path. `useRouter` from
`next/navigation` appears only inside `PageTransitionContext.tsx`; elsewhere only read-only
`usePathname` is used (`MiniGame.tsx`, `MultiplayerContext.tsx`, `PageFade.tsx`). There is no `next/link` and no
`react-router` in the app. A text link to another page of ours is `<AppLink href>`
(`src/components/AppLink.tsx`; footer, legal pages): a real `<a href>` (crawlable, a modified click opens
a tab) whose plain click calls `navigate`. A bare `<a href="/…">` is only for `target="_blank"`.
A link to another site is a plain `<a>` (`LegalLink` picks): our page never fades for a page we do not open.

```tsx
❌ WRONG — bypasses the exit transition and the leaving flag
import { useRouter } from "next/navigation";
const router = useRouter();
router.push(g.urlPath);

✅ RIGHT — src/views/Trivia/MiniGame.tsx
import { useNavigate } from '../../hooks/useNavigate';
const navigate = useNavigate();
navigate(g.urlPath, { state: { id: g.id } });
```

Pass hash targets as a plain string (`navigate("/#games-grid")`, as `Navigation.tsx` does). Navigating
to the current path skips the transition: it glides to the hash, or to the top without one.

## Rule UI-18: `src/app/` files are thin server-side wrappers; page logic lives in `src/views/` behind `"use client"`

Route files (`page.tsx`, `not-found.tsx`, `coming-soon/page.tsx`, `admin/page.tsx`) only render a
view and export `metadata`/`generateMetadata` (title template `%s | Swish Quest` from `layout.tsx`;
`/admin` also sets `robots: { index: false, follow: false }`). Views and providers that use hooks,
Redux or framer-motion start with `"use client"` (`Landpage.tsx`, `Admin.tsx`, `NoPageFound.tsx`,
`MiniGame.tsx`, `providers.tsx`, `template.tsx`, `PageTransitionContext.tsx`). Client-only
components (`Navigation`, `ModalHost`, modals) carry no directive of their own and are only imported
from client trees. Keep `layout.tsx` a server component: providers go in `providers.tsx`, not inline.

Route files also own SEO: `metadataBase`, canonical, Open Graph and Twitter tags come from `layout.tsx`
plus each route's `generateMetadata`; every absolute URL derives from `src/configurations/site.ts`
(`SITE_URL`); JSON-LD is rendered with `<JsonLd>` in the route's `page.tsx`; `src/app/sitemap.ts` is built
from `visibleGames`. `robots.txt` comes from `src/app/robots.ts`; a second one in `public/` would fail the build.

```tsx
❌ WRONG — UI logic in a route file
// src/app/admin/page.tsx
"use client";
export default function AdminPage() { const user = useSelector(...); /* … */ }

✅ RIGHT — src/app/admin/page.tsx delegates to the view
export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };
export default function AdminPage() { return <Admin />; }
```

## Rule UI-19: Every user-facing game listing uses `visibleGames`, never raw `games`

`src/utils/GameUtils.tsx` flags unfinished games `hidden: true` (typed at `hidden?: boolean` in
`src/types/types.tsx`) and exports `visibleGames = games.filter((g) => !g.hidden)`. The games grid of the home page and
`/all-games` (`GamesGrid.tsx`), the game rail and mobile strip (`GameArea.tsx`), the multiplayer pickers
(`MultiPlayer/FriendPlay.tsx`, `OnlineMatch.tsx`) and `[game]/page.tsx`'s `generateStaticParams`
all use it, so a hidden game has no tile, no rail entry and a 404 route. Raw `games` is only for
lookups by id/path where the game is already known (`MiniGame.tsx` resolving the URL, `GameArea.tsx`, the
`gameCatalog` id checks in `FeedbackModal.tsx`, `FeedbackTab.tsx`, `Admin.tsx`).

**Random game (owner, 2026-12-29)** is a card in every one of these lists: just before Coming soon on the grids, first in the
rail, the strip and the pickers. On the grids, the rail and the strip it opens its own page, `/random-game`: Play there draws a
game and a level and plays it in place, and the end offers Random again and Change game first (`RunEndContext`). It draws with
equal chance among the games that can be played there, never the last one drawn or a daily already played today. It is no game, so it is not in `games`: `RANDOM_CARD` in `src/utils/randomGame.ts`.

```tsx
❌ WRONG — a new picker listing every catalogue entry, hidden ones included
import { games } from "../utils/GameUtils";
{games.map((g) => <GameTile key={g.id} name={g.name} … />)}

✅ RIGHT — src/views/Landpage.tsx
import { visibleGames as games } from "../utils/GameUtils";
{filtered.map((game, index) => <GameTile key={game.id} name={game.name} … />)}
```

## Rule UI-20: Motion must honour reduced motion — `MotionConfig`, `useReducedMotionSafe`, and the tokens

`src/app/providers.tsx` wraps the tree in `<MotionConfig reducedMotion="user">`, and `theme.css`
shrinks all CSS animation to `0.01ms` under `prefers-reduced-motion: reduce`. Components that
gate their own hover/tap/loops read the preference: components that render in server HTML and derive
markup from it (`Reveal.tsx`, `GameTile.tsx`, `CourtLoader.tsx`) use `useReducedMotionSafe`
(`src/hooks/useReducedMotionSafe.ts`, which returns `null` until hydrated so the first client render
matches the server); purely client-side interactive ones (`Button.tsx`, `SegmentedTabs.tsx`,
`SwapText.tsx`, `AnimatedNumber.tsx`, `Spinner.tsx`) use framer-motion's `useReducedMotion`. Reuse
`durations`/`easing`/`springs` from `src/motion/tokens.ts` and the variants in `src/motion/variants.ts`
rather than inventing curves (some older shell code hardcodes `[0.22, 1, 0.36, 1]` — that is
`easing.out`).

```tsx
❌ WRONG — an infinite/decorative animation with no reduced-motion branch, and an SSR-unsafe hook
const reduce = useReducedMotion();          // in a component rendered into server HTML
<motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity }} />

✅ RIGHT — src/components/motion/Reveal.tsx
const reduce = useReducedMotionSafe();
<motion.div variants={variants} initial={reduce ? "visible" : "hidden"} whileInView="visible" viewport={{ once, amount }} />
```

```tsx
✅ RIGHT — src/components/ui/Button.tsx: hover/tap disabled when the user prefers reduced motion
const interactive = !reduce && !disabled;
whileHover={interactive ? { y: -2 } : undefined}
```

The compact spinner is `src/components/ui/Spinner.tsx` (CSS `.spinner-ring`, optional label);
whole-stage loading is `CourtLoader`.

---

## Rule UI-21: Any visible text that changes with state uses `SwapText`

Any visible text that changes with state uses `src/components/motion/SwapText.tsx` — the
"Copy" → "Copied!" swap (`UserProfile.tsx`): the old text fades up and out, the new one fades up and
in, `durations.swap` (0.18 s) per leg, fade-only under reduced motion. Instant feedback (typing,
timers, counters that already use `AnimatedNumber`) is exempt. Never build a second swap component.

- Give each state an explicit `swapKey` (`"loading"`, `"empty"`, `"no-match"`, `"searching"`, …)
  whenever the children aren't a plain string, or the text can change within one state
  (`Load more (12 left)` stays `"more"`).
- Keep **one** element across the states and swap only its text: a single `.fr-empty` line whose
  `SwapText` goes `loading` → `empty`, not one `<p>` per branch — the box keeps its padding and
  never jumps in height. Don't stack two loading states (a page loader, then a list's own
  "Loading…"): the list's placeholder line owns the one loading → empty transition.
- A button/inline label whose states differ in width passes `reserveWidth={[…every state]}` so the
  control never resizes mid-swap (it also holds a line at its tallest state if one wraps).
- Don't wrap static text: `<SwapText>Remove</SwapText>` animates nothing.
- **Never pick between same-type elements for a label** (`cond ? <Chip>A</Chip> : <Chip>B</Chip>`):
  React reuses the one element and just replaces its text, so it snaps with no transition at all.
  Render the element once and put the choice inside its `SwapText`. If the label changes the
  element's width (a chip, a pill), wrap the element in `AutoSize axis="width"` (UI-23) so the box
  glides to the new width instead of jumping.

```tsx
❌ WRONG — src/components/FriendsPanel.tsx before: a separate <p> per state, so the text snaps
{loading ? <p className="fr-empty">Loading…</p> : <p className="fr-empty">No players found.</p>}

✅ RIGHT — src/components/FriendsPanel.tsx (EmptyLine): one line, keyed per state
<p className="fr-empty"><SwapText swapKey={state.key}>{state.text}</SwapText></p>
<SwapText swapKey={sending ? "sending" : "add"} reserveWidth={["Add", "Sending…"]}>{sending ? "Sending…" : "Add"}</SwapText>

❌ WRONG — the game page before 2026-10-10: the game tag -> "PRIVATE ROOM" chip snapped
{online ? <Chip …>ONLINE 1V1</Chip> : inLobby ? <Chip …>PRIVATE ROOM</Chip> : <Chip …>{game?.tag}</Chip>}

✅ RIGHT — src/components/GameArea.tsx: one chip, the label swaps and the chip's width glides
<AutoSize axis="width" style={{ marginLeft: "auto" }}>
  <Chip variant="brand" dot><SwapText>{online ? "ONLINE 1V1" : inLobby ? "PRIVATE ROOM" : game?.tag}</SwapText></Chip>
</AutoSize>
```

---

## Rule UI-22: Every visible screen or conditional-block change enters and exits through the shared motion system; instant feedback is exempt

Anything the player sees appear, disappear or be replaced — a pane, a loader, a result banner, an
empty-state line — goes through the shared pieces in `src/motion/variants.ts` and `src/motion/tokens.ts`
(durations and easing come from there; never a literal `duration:` or cubic). Text uses `SwapText`
(UI-21); numbers that count use `AnimatedNumber`. Under reduced motion the shared pieces already
collapse to a fade (UI-20), so there is nothing extra to write.

- **Mutually exclusive screens or panes** (loader ↔ list, tab A ↔ tab B, grid ↔ empty state,
  Play button ↔ room note) sit in `<AnimatePresence mode="wait" initial={false}>` with one
  `motion.div` child using the `swap` variant (`initial="hidden" animate="visible" exit="exit"`),
  keyed per state (`key={loading ? "loading" : scope}`). Never animate the swapped child's height;
  the container around the `AnimatePresence` resizes through `AutoHeight` (UI-23).
- **Blocks that appear or disappear** (`{cond && <X/>}`) are wrapped in an `AnimatePresence` and
  render a `motion` element with `fadeIn` (quiet blocks) or `popIn` (banners that announce a result).
  Keep the existing `role`/`aria-live` and class names on the motion element.
- **Text** that changes with state uses `SwapText` (UI-21); **counters** (scores, counts) use
  `AnimatedNumber`.
- **Exempt (instant feedback):** typing feedback, per-keystroke validation and search/filter result
  lists, timers and countdown ticks, and the click itself — animate the result of an action, never
  delay the action. No animation may hold up a player action by more than 400 ms.

```tsx
❌ WRONG — the leaderboard before: loader and list are a bare ternary,
so the loader snaps to the list on open and again on every Global ↔ Friends toggle
{loading ? (
  <div style={{ display: "flex", justifyContent: "center", padding: "2rem 0" }}><CourtLoader … /></div>
) : (
  <>{/* head + list */}</>
)}

✅ RIGHT — one keyed swap (the box around it resizes per UI-23)
<AnimatePresence mode="wait" initial={false}>
  <motion.div key={loading ? "loading" : scope} variants={swap} initial="hidden" animate="visible" exit="exit">
    {loading ? <CourtLoader … /> : <>{/* head + list */}</>}
  </motion.div>
</AnimatePresence>
```

---

## Rule UI-23: Containers resize smoothly — every box, card or panel whose content can change size glides; nothing snaps

Any box whose content can change — tabs or segmented views, a loader turning into a list, a collapsed
section opening, a form step, a lobby filling, a chip whose label changes — must never jump to its
new size. Reuse the shared primitives, never hand-roll one:

- **Height:** wrap the changing part in `AutoHeight` (`src/components/motion/AutoHeight.tsx`): it
  measures the content (ResizeObserver) and animates the box's height (the first size is set at once,
  without a glide; only a change glides), clips only while moving
  (focus rings and popovers are never cut off at rest), and is instant under reduced motion. Put it
  around the `AnimatePresence` of UI-22, not on the swapped child. Used by the landing profile card
  (Profile / Friends and the Friends sub-tabs), the game page's Multiplayer card and the game `Stage`
  (every phase and game, GAME_DESIGN_CONSTRAINTS Rule 3.2).
- **Width:** inline boxes (chips, pills, badges) whose label changes use `AutoSize axis="width"`
  (same file) around the element, with `SwapText` inside for the text (UI-21).
- **State styling:** a box that changes border, background or glow with state (for example
  `.aside-card.is-room`) carries a CSS `transition` on exactly those properties (0.3 s ease) so the
  highlight fades in and out.
- **New content inside the box** still enters through UI-22 (`swap` / `fadeIn` / `popIn`).
- Fixed-height placeholders (`reserveWidth`, reserved slots such as `.idle-action`) remain the
  right tool when a box should *not* change size at all.
- **Same component, same spacing.** Every state of one card keeps the same padding and the same
  space below its last element. Never leave an always-mounted empty or placeholder line (`\u00a0`,
  an empty `<p>`) at the end of a state "to reserve room": with the flex `gap` it adds empty space
  only that state has. Mount the line when it has content (UI-22 `fadeIn`) and let `AutoHeight`
  absorb the change. (The friend-room menu once sat ~30 px taller at the bottom than the Play 1v1
  view for exactly this reason.)

```tsx
❌ WRONG — the card snaps to each view's height on every tab switch
<div className="profile-wrap">
  {view === "friends" ? <FriendsPanel /> : <ProfileSummary />}
</div>

✅ RIGHT — src/components/UserProfile.tsx: the card glides between heights
<div className="profile-wrap">
  <AutoHeight>{view === "friends" ? <FriendsPanel /> : <ProfileSummary />}</AutoHeight>
</div>
```

---

## Rule UI-24: Dropdowns are never a native `<select>` — use `ui/Select`

A native `<select>` clips or restyles its arrow per browser and its option list can't animate. Every
pick-one-of-a-list control is `Select` from `src/components/ui` (`src/components/ui/Select.tsx` +
`src/styles/Select.css`), with the native-like API `value` / `onChange(value: string)` /
`options: { value, label, disabled? }[]` / `placeholder` / `disabled` / `aria-label` / `className`.

- **Chevron:** fully visible on the right, pointing **right** while closed. On open it turns (0.2 s,
  `easing.out`) toward the menu — **down** when the menu opens below the trigger, **up** when only the
  space above fits it — and back to right on close. Instant under reduced motion.
- **Menu:** fades in from the trigger side (opacity + a slight scale/travel) and fades out on close;
  `reducedFade` under reduced motion. It renders in a portal at `z-index: 80` (level with `.nav3-menu`,
  above modals), scrolls on its own when long, and opens with the selected option in view.
- **Placement:** the strip under the sticky `.nav3` header is not free space when it picks up or
  down, and the menu closes once its trigger scrolls under the header or off screen.
- **Skin:** pass the look of the surrounding inputs as `className` (`modal-input` in forms,
  `fb-select` in the admin filters); with none it is a `.field`. A name is required: `aria-label`,
  or `aria-labelledby` pointing at a visible label.
- **Closing by pressing outside** swallows that one click, as a native select does: the press that
  closes the menu never also presses the button, link or backdrop under the pointer.
- Keyboard and screen readers come with it (combobox + listbox, focus stays on the trigger; the
  value is read from an always-current hidden copy, not the animating label): don't rebuild a
  dropdown by hand. Trade-off of the portal: on mobile screen readers, swipe order reaches the
  options at the end of the page rather than after the trigger; the trigger's arrow keys and
  `aria-activedescendant` remain the way through the list. Menus of *actions* (the nav profile menu)
  are not selects, but still fade in and out.

```tsx
❌ WRONG — the photo age prompt (src/components/PhotoAgePrompt.tsx, removed 2026-10-26) before: a native select, its arrow clipped, the list snaps open
<select className="modal-input" aria-label="Birth year" value={year} onChange={(e) => setYear(e.target.value)}>
  <option value="" disabled>Birth year</option>
  {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
</select>

✅ RIGHT — the same prompt after (the pattern for any select)
<Select
  className="modal-input"
  aria-label="Birth year"
  placeholder="Birth year"
  value={year}
  onChange={setYear}
  options={years.map((y) => ({ value: String(y), label: String(y) }))}
/>
```

---

## Rule UI-25: Back and scroll position — `navHistory` owns browser history

`src/utils/navHistory.ts` is the only code that touches `history` (besides `MiniGame.tsx`'s `?s=` cleanup);
`PageTransitionContext` opens a page through the router and a `#section` through `navHistory.openHash`.
What a player gets:

- **Back / Forward return to the exact y** the page was left at (±3px), also after a reload or a return
  from another site; a new page opens at the top; `/#section` opens with the title under the header. Each
  history entry has a key in `history.state` with its y (no web storage key: the privacy policy lists those).
  On arrival the y is set before the first paint and held up to 1.5 s (5 s while the page is still too
  short), until the player's first input. A list that scrolls inside the page and must come back too carries
  `data-keep-scroll="<name>"` (the home games grid on phones); a new visit starts it at its top.
- **No global smooth scroll.** `html { scroll-behavior: smooth }` animates the browser's own restore and
  breaks it. A glide is explicit: `glideTo(y)`, instant under reduced motion.
- **Back closes an open window first** and stays on the page. While any window is open there is exactly
  one extra history entry; closing by hand gives it back, so no dead Back step is left. Every new window
  registers: `useBackToClose(open, close)` in a component (`ModalHost`, the drawer), or the `fire` helper
  in `src/utils/Alerts.tsx` for a SweetAlert. A question closed by Back answers "Stay". Menus and dropdowns are
  not windows; `BanNotice` cannot be closed and does not register.
- **Back on a live online room or match asks first** and stays on the page: `guardPage` keeps the same extra entry while it lasts
  (MP-6). Leave then really goes back; Stay puts the entry back.

```tsx
❌ WRONG — a window Back does not know: Back changes the page behind it
const [sheet, setSheet] = useState(false);

✅ RIGHT
const [sheet, setSheet] = useState(false);
const closeSheet = useCallback(() => setSheet(false), []);
useBackToClose(sheet, closeSheet);
```

Never call `Swal.fire` outside `Alerts.tsx`, `history.pushState` / `history.back` in a component, or
`window.scrollTo` on mount. State machine test: `npm run test:nav-history`.

---

## Rule UI-26: Sticky and translucent chrome never covers or shows through content

- **A sticky element stays in its own row.** In a grid the browser lets a sticky item travel to the end of the whole
  grid, not of its row, so it slides over what comes next. Put it in a wrapper cell that stretches over exactly the
  rows it may travel (`align-self: stretch`) and make the child sticky. Reference: `.rail-cell` > `.rail`
  (`MiniGame.css`). `contain: size` on the cell keeps a long list from making the rows taller, and
  `height: min(100%, …)` gives the list the rows' height without JavaScript.
- **The game page's columns.** From 820px up `.game-layout` is the grid and `.game-grid` is `display: contents`; the
  How to play row (`HowToPlay`, passed as `children`) is a cell in the stage's column, so both its edges are the
  stage's. Don't line a block up with a column by repeating its widths in margins.
- **A list that opens on one item shows that item.** The games list and the phone strip bring the open game into view by
  setting their own scroll position (never the page's), clear of the list's bottom fade, and leave the list alone once the
  player has scrolled it.
- **Blur: write `backdrop-filter` alone.** The build adds `-webkit-` itself. With both written by hand and
  `-webkit-` last, the minifier keeps only that one and Chromium shows no blur at all.
- **Translucent only with blur.** The default background hides what is behind it; the see-through one goes inside
  `@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))`. Text behind a bar must not be
  readable: a blur fades out near its own edge, so a bar's blur sits on a `::before` taller than the bar and clipped back
  to it (`.nav3::before` in `Navigation.css`). Dimming layers (`.modal-backdrop`, the swal container) need no fallback.
  An endless animation on the page (the hero glow) pauses while a window is open: every frame of it re-blurs the screen.
- **One floating button: Play online** (owner, 2026-12-31), `PlayOnlineButton.tsx`, bottom right on home, all games, leaderboard and
  profile. It fades out while the home game is played and while a text field has focus, and the footer leaves room for it at the end of
  the page. No other one. Feedback lives in the page: "Feedback" in the nav or menu and the "Share feedback" band on
  home. Both open the same form. The footer has no Feedback button (owner, 2026-12-28).
- **The footer is lower than the screen minus the 64px bar** (504px at 320x568). A taller one pushes the sticky bar out
  at the end of the page, because the bar's container ends where the footer starts. Compact layout: `SiteFooter.css`.

```css
❌ WRONG: only the -webkit- line survives the build, and the text behind stays readable
.nav3 { background: color-mix(in srgb, var(--bg) 80%, transparent); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); }

✅ RIGHT: opaque by default, see-through only with blur
.new-bar { background: var(--bg); }
@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {
  .new-bar { background: none; }
  .new-bar::before { /* taller than the bar, clipped back to it: see .nav3::before */ }
}
```

---

## Rule UI-27: Form fields — one design, a real name, the right keyboard

- **One field.** `.field` (`ui/Field`), `.modal-input`, `.modal-textarea` and `.ps-input.is-editing` share one block in
  `ui.css`: 48px high (a textarea at least), 10px radius, `--line2` border, `--surface2`, brand focus ring. Never restyle a
  field inline or per page. The game answer row keeps its own size (GAME_DESIGN_CONSTRAINTS Rule 4.8).
- **At least 16px text under `@media (pointer: coarse)`**, or iOS zooms the page when the field gets focus.
- **A name.** Visible label: `<label htmlFor>` with a `useId` id. No visible label: `aria-label`. A placeholder is not a name.
- **Hints.** Every field has a `name`. Email: `type="email"`, `autoComplete="email"`, `inputMode="email"`. Log in id and
  sign-up username: `autoComplete="username"`. Both: `autoCapitalize="none"`; names and ids also `autoCorrect="off"` and
  `spellCheck={false}`. Passwords keep `current-password` / `new-password`. Searches: `autoComplete="off"`,
  `enterKeyHint="search"`. Hints never change what is sent.
- **Reachable with the keyboard open.** A panel's height is in `dvh`, and its body scrolls to the field and the button.
- **Text on `--brand`** is `#201005` (6.4:1), never white (2.9:1). White belongs on `--brand-deep`.

```tsx
❌ WRONG
<span className="fb-label">EMAIL</span>
<input className="modal-input" style={{ height: 42 }} />

✅ RIGHT
<label className="fb-label" htmlFor={`${id}-email`}>EMAIL</label>
<input id={`${id}-email`} name="email" className="modal-input" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" />
```

---

## Rule UI-28: Touch targets — every control answers in 44x44 on a touch screen

- A control may look smaller, but under `@media (pointer: coarse)` it takes the tap in a box of at least 44x44. Add its
  class to the shared list in `ui.css` ("Touch targets"): a centred `::after` grows the area and moves nothing.
- **Neighbours keep their own 44.** Where the grown boxes would overlap (stars, stacked menu items, footer links), or a
  parent with `overflow` would clip them, give the control real size in its own stylesheet, also under `pointer: coarse`.
- Mouse layouts do not change. Links inside a running sentence (Terms, Privacy) are exempt.

```css
❌ WRONG: bigger for everyone, and the row grows
.my-close { width: 44px; height: 44px; }

✅ RIGHT: add .my-close to the two selector lists of the "Touch targets" block in ui.css
```

---

## How a screen looks at every size (owner, 2026-12-25)

Stefan's words: "UI UX needs to be very good, no overlay, no section unshown, no breakage in pages. Perfect alignment."
UI-30 to UI-37 are that wish as rules (UI-25 to UI-28 above say how the shared parts do it; 29 is free). They hold for every page, window and game. One command
measures the ones a script can see, on a running app, at the five hand-over sizes (320×568, 390×664, 844×390, 820×1180,
1366×657):

```bash
node scripts/ui-check/look.mjs --at /profile,/wordle --url http://localhost:5173 --out <folder for the pictures>
```

It prints one line per finding, named after the rule in brackets below. The full audit is `scripts/ui-check/run.mjs`.

## Rule UI-30: Nothing is covered, cut, squeezed or spilled, at any size

No part of a control lies under something else, no text lies on other text, content stays inside its card, a box is never
pressed to almost nothing, a word is never split over two lines, a button's label and a field's hint fit on one line.

```css
❌ WRONG — the board may shrink to 6 px on a phone held sideways, and the row runs on over the next card
.arena { flex: 1; min-height: 0; }   .actions { flex-wrap: nowrap; }
✅ RIGHT — the page grows and scrolls; the row takes a second line
.arena { flex: 1 0 auto; min-height: 240px; }   .actions { flex-wrap: wrap; }
```

**Check:** `look.mjs` prints none of `covered-part`, `text-covered`, `text-over-text`, `card-spill`, `squeezed`,
`word-broken`, `label-wraps`, `line-gap`, `placeholder-cut`, `clipped`, `overflow-x`.

## Rule UI-31: A part that stays put never covers content, and nothing reads through the top bar

A sticky or fixed part (rail, bar, button) leaves room for what scrolls past it, at every scroll position, down to the
last card. The top bar's background is opaque, or blurred in the production build too: check the built CSS, not the source.

A small floating button counts too: give it a place of its own in the page. The Play online button is the one exception (UI-26).

**Check:** `look.mjs` scrolls in steps of 80 px (steps of 80% of a screen missed it) and prints no `sticky-cover` and no
`see-through-bar`.

## Rule UI-32: Moving between pages feels the same everywhere

- A new page starts at its top. Back and Forward return to where the person was (within 3 px, UI-25).
- Every kind of link (card, menu, footer, brand) plays the same single fade (UI-14, UI-17), with no visible jump.
- With a window open, Back closes the window and the page behind it stays.

**Check:** `node scripts/ui-check/run.mjs --suite guest --only "G-MOVE-*" --vp all --mode prod`. By hand: scroll the home
page to the last row, open that game, press Back: the same row is in view.

## Rule UI-33: What the person needs next is on the screen

After a page opens, a window opens, a message appears or a state changes, the next thing to read or press is in view
without scrolling, below the top bar. Scroll to it only when it is not, and only as far as needed.

**Check:** ui-check `out-of-view` (`G-FORM-01`, `GM-<game>-*`, `MP-LOOK-01`).

## Rule UI-34: Rows line up and sections share their edges

Cards or controls side by side have one top line, one height and one gap, and their titles start at the same height
whatever the text below them does. The sections of a page share a left and a right edge. A chip or button is never left
alone on a second row. No empty box; every picture loads and keeps its proportions.

**Check:** `look.mjs` prints none of `row-uneven`, `section-edge`, `chip-orphan`, `empty-section`, `image-broken`,
`image-squashed`.

## Rule UI-35: Every field can be used with the phone's keyboard open

Text in a field is at least 16 px on touch (less makes an iPhone zoom in), the field has a name for screen readers that is
not only its hint, account fields carry `autocomplete`, and the field and its button both fit in 390×380.

```tsx
❌ WRONG  <input className="modal-input" placeholder="Email" />                      {/* 14.5 px, no name, no autocomplete */}
✅ RIGHT  <input className="modal-input" aria-label="Email" type="email" autoComplete="email" placeholder="Email" />
```

**Check:** ui-check `field-zoom`, `field-name`, `field-autocomplete` (`G-FORM-01`, `AC-LOOK-01`, `AC-LOOK-02`), at
`--vp keyboard-390` too.

## Rule UI-36: Everything a finger presses is at least 44×44

The pressable area counts, not the drawing: a small icon may stay small with an `::after` of 44 px around it. A link inside
a sentence is exempt. Other exceptions are listed with their reason in `scripts/ui-check/lib/touch-exceptions.mjs`; adding
one is the owner's decision.

**Check:** `look.mjs` prints no `tap-target-touch`.

## Rule UI-37: A change is seen happening, and says what is true now

- New text, results and labels come in over several frames, and a box glides to its new height (`SwapText`, `AutoHeight`).
- A button whose request runs shows it within 100 ms and ignores a second tap: Download and Remove photo as much as Save.
- A card never says something runs that has ended (the side card on online results).
- Text on a coloured button reads at 4.5:1 or more.
- Points are written one way everywhere: "12,345" (`toLocaleString("en-US")`), whatever the browser's language.
- A `:hover` look sits in `@media (hover: hover)`: a touch screen keeps `:hover` on what was last tapped, so the button would
  stay lit. The press itself shows through `whileTap` (`Button`) or `:active`.

**Check:** `node scripts/ui-check/run.mjs --only G-SWAP-01,AC-SWAP-01,AC-BLOCK-04,AC-POINTS-01,AC-LOOK-01,MP-RESULT-02 --vp phone-390,desktop-1366 --mode prod`
reports no `text-snap`, `height-jump`, `no-busy-state`, `double-submit`, `contrast`, `points-format` or `results`.

---

## What we put in front of the player (owner, 2026-12-27)

Stefan's words about the privacy notice above the hero: "I really hate having this popup at top". UI-30 to UI-37 say how a screen
is laid out; UI-38 to UI-46 say what may be on it at all. Every rule is a question to answer yes or no on the changed screen, on
a phone first. No script checks them yet: the reviewer answers them. Places that break them today: end of this section.

## Rule UI-38: Nothing opens by itself

The player came to play. A window, bar or bubble appears only after a press that asked for it. No bar above the content, no
sign-up, rating or feedback request that opens on its own, no "new" announcement over the page. Allowed without a press:

| What | Why |
|---|---|
| Ban screen | the account can't be used |
| Consent question for ads, once ads are on | the law and Google require it |
| Something ended that the player was in (the match, the connection) | the screen under it is no longer true |

A rank up is not an exception: it is one line in the result, under the points (owner, 2026-12-27; `RankUpLine`, GAME_DESIGN_CONSTRAINTS Rule 7.5).

**Check:** open the page in a private window, wait 10 seconds, scroll to the end: did only the page itself appear? Another row in
the table is the owner's decision.

## Rule UI-39: News waits in its own place

News about the site (a changed policy, a new feature) stands where people look for it: a small label beside its link in the footer,
or on the page it is about. It never pushes the page down. When the legal pages promise a notice on the home page, keep the promise in the
smallest form: one line on a phone, plain words, a close button, for the promised period and no longer. Don't announce a change
before it is really coming.

**Check:** with the news on, does the first section start at the same height as without it? For a promised legal notice: is it one line at 390 px,
and can it be closed? What the law or our own policy requires wins over looks: change the policy first, never skip the notice.

## Rule UI-40: The answer to a press appears where the press was

A field's error stands under the field, a button's result in or beside the button. The alert window (UI-9) is only for a failure that has no
place on the screen, and for the questions of UI-41. Its button does what it says: "Try again" tries again; if it only closes, it says "OK".

```tsx
❌ showErrorAlert("Username must be 3-20 characters…", "Invalid Username");   // a window over the field it is about
✅ <p role="alert">Use 3 to 20 letters, numbers or underscores.</p>   // under the field
```

**Check:** make the action fail: can the player read why while still seeing the field or button?

## Rule UI-41: Ask "are you sure" only when something is lost

Ask before deleting, before ending a running match or room, before leaving a daily game, and before logging out. Nothing else asks.
The question names what happens ("Your opponent's match ends too."), the button names the action ("Leave match", never "Yes" or "OK"), the safe
choice has the focus, and a step that can't be undone is red (`danger`).

**Check:** does the text say what is lost, and does the button repeat the action?

## Rule UI-42: One main button per view

A view (the first screen of a page, a card, a window) has at most one filled orange button: the thing most people came for. The rest is
outlined or text. Same action, same look and same words everywhere.
One orange (owner, 2026-12-27): every main button is `--brand` with `#201005` text, on pages and in windows. `--brand-deep` is for
selected tabs, not for buttons.
Buttons of different weight never share one row (owner, 2026-12-30, "very bad UI"): the main ones stand together, big, and the small ones
get their own row under them, at every size, a phone held sideways included. Too little height? The content above gets lower or the page scrolls.

**Check:** squint at the view: is exactly one thing filled orange? (A selected tab is not a button.) Are main and small buttons on
separate rows, also at 844×390?

## Rule UI-43: The first phone screen shows what to do

At 390×664 a page opens with its title, its main action, and the top of what comes next, so people see there is more. Text that sells comes
after what does. The home page is the exception (owner, 2026-12-27): it keeps its full intro, so the first games may start
below the screen. Its main button stays in view, and the intro does not grow.

**Check:** first screen at 390×664, no scrolling: main button in view, and (not on home) part of the next section in view?

## Rule UI-44: One name for one thing

The word on the button is the title of what it opens, and a thing has one name on every screen.

| Say | Not |
|---|---|
| Leaderboard | Global Top 100 (fine as a line under the title) |
| Ranks | The ladder |
| Log in, Sign up (the header button says "Sign In": owner, 2026-12-28) | Welcome back, Create account |
| Feedback | |
| Close game | Exit, Leave, Quit |
| the game's `name` in `GameUtils.tsx` | a shorter or older name |

**Check:** press it: does the title repeat the word that was pressed?

## Rule UI-45: Short, plain, true, and big enough to read

- Words a 12-year-old knows. One idea per sentence. No "please", no exclamation mark on an error, no "Are you sure".
- An error says what happened and what to do next. Never a code or a bare "Error".
- A claim on the page is true today (no "new game every week": removed at the owner's request, 2027-01-01).
- Say a thing once per view.
- Nothing under 11 px; what must be read to play or decide is at least 13 px.

**Check:** read it aloud: could a word go? DevTools: no visible text under 11 px?

## Rule UI-46: Nothing important hides behind hover

A phone has no hover. A tooltip or hover effect may repeat something, never be the only place it stands. An info icon opens on a press,
holds a few short bullets, and is never needed to finish the task. Everything pressable still changes colour clearly under a mouse (UI-37).

**Check:** use the screen by touch only: is anything missing?

### Where the site breaks UI-38 to UI-46 (seen 2026-12-27 on `dev`, 390×844 and 1366×768)

A list, not an order to fix: each is its own ticket. Delete the row when it is fixed.

| Rule | Where | What |
|---|---|---|
| 45 | Daily game tile on home, screens up to 340 px wide | the "Next Contexto in 23h 59m" line stays 9.5 px: at 11 px it doesn't fit on one line in the tile |
| 45 | Player rail and friends panel headings and small lines (`.rail-head`, `.fr-*`), the online cards and room card (`.om-*`, `FriendPlay`) | labels of 9 to 10.5 px |

---

## Acceptance checks

Concrete DevTools/console/grep checks a QA agent can run.

**1. Shell present on real pages, absent only on 404s (Rule UI-1).** Visit `/`, `/series-winner`,
`/admin` (signed in as admin), then `/coming-soon` and `/definitely-not-a-route`, and run:
```js
({ shell: !!document.querySelector('.app-shell'), main: !!document.querySelector('main.page') });
```
`/`, `/series-winner`, `/admin` → both `true`. `/coming-soon` and the unknown route (`NoPageFound`)
may be `false`; the unknown route must also return HTTP 404 (Network tab).

**2. Single overlay host (Rule UI-8).** Open Log in, Feedback, Ranks, and a game's info
button in turn:
```js
document.querySelectorAll('.modal-backdrop').length;      // MUST be 1
!!document.querySelector('.modal-backdrop .modal-panel'); // MUST be true
```
Press Escape: the backdrop must disappear and focus return to the trigger.

**3. Z-index scale (Rule UI-12).** With a modal open on `/`:
```js
const z = s => { const e = document.querySelector(s); return e && +getComputedStyle(e).zIndex; };
({ nav: z('.nav3'), modal: z('.modal-backdrop') }); // 40, 60
```
At ≤900px viewport tap the hamburger: `z('.drawer-panel')` → `70`.

**4. Breakpoints (Rules UI-13, UI-15).** Resize to 899px then 901px:
`getComputedStyle(document.querySelector('.nav3-links')).display` goes `none` → `flex`, and
`.nav3-mobile-right` is `inline-flex` only at 899px. On a game page at 819px vs 821px,
`.rail-strip` is `flex` vs `none` and `.rail` is `none` vs `flex`.

**5. Icon libraries limited to documented files (Rule UI-11).**
```bash
grep -rl "@fortawesome\|react-icons\|lucide-react" src --include=*.tsx
```
Expect exactly `src/components/LogInSignUp.tsx`.

**6. No new Tailwind utilities in shell code (Rule UI-5).**
```bash
grep -rnE 'className="[^"]*\b(flex|grid|px-[0-9]|py-[0-9]|w-full|h-full|text-(sm|lg|white)|bg-\[)' src/app src/components/*.tsx src/views src/components/modals src/components/ui
```
Expected hits only: `src/app/template.tsx` (`w-full h-full`) and
false positives whose class merely contains "grid" (`games-grid3` in `Landpage.tsx`,
`fb-detail-grid` in `FeedbackTab.tsx` if that path is included). Anything else is a violation.

**7. Navigation goes through `useNavigate` (Rule UI-17).**
```bash
grep -rnE "useRouter|next/link|react-router" src --include=*.ts --include=*.tsx
```
`useRouter` must appear only in `src/context/PageTransitionContext.tsx`; comments in
`useNavigate.ts` mentioning react-router are fine. In the browser, click a rail chip on a game page:
the page must fade out (~0.3s, `opacity` on the `template` wrapper) before the URL changes.

**8. Route transition not doubled (Rule UI-14).** Hard-load `/wordle`: the template wrapper has no
inline `opacity`/`transform` animation on first paint. Then click "Games" → a game from `/`:
```js
getComputedStyle(document.querySelector('#root > div')).opacity // returns to "1" after ~0.4s
```
and confirm no other full-page wrapper animates.

**9. SegmentedTabs in use (Rule UI-16).** Open `/leaderboard` and switch scope:
```js
document.querySelectorAll('.seg-thumb').length; // exactly 1 per mounted switcher
```
The thumb must slide (not jump) between options. Repeat in Log in ↔ Sign up (`.auth-tabs`) and the
friends panel (`.fr-tabs`). Grep for regressions:
```bash
grep -rn 'role="tab"' src --include=*.tsx   # only SegmentedTabs.tsx and the legacy Admin.tsx
```

**10. Hidden games do not leak (Rule UI-19).** Read the `hidden: true` ids from
`src/utils/GameUtils.tsx`; each must be absent from the landing grid (`.gtile` names), the game rail
(`.rail-item`), and the mobile strip (`.rail-chip`), and `/<its-slug>` must 404. Grep:
```bash
grep -rn "from \"../utils/GameUtils\"\|from '../../utils/GameUtils'" src/views src/components --include=*.tsx
```
Every listing/picker import must be `visibleGames`; raw `games`/`gameCatalog` only for lookups.

**11. Reduced motion (Rule UI-20).** In DevTools → Rendering, set "Emulate CSS prefers-reduced-motion:
reduce", hard reload `/`: `.hero-grain` has `animation-name: none`, `Button` hover doesn't lift,
`CourtLoader` (start any game) shows a static ball, and switching a `SegmentedTabs` option moves the
thumb instantly. Console must show no hydration warnings for `Reveal`/`GameTile`.

**12. Tokens, not hex (Rule UI-7).**
```bash
grep -nE "#[0-9a-fA-F]{3,6}\b" src/styles/Navigation.css src/styles/Modal.css src/styles/SegmentedTabs.css
```
Any hit that duplicates a `theme.css` token (`#101010`, `#1c1c1e`, `#9c9a95`, `#ff6a1a`, …) is a
violation. Also confirm `document.documentElement.classList.contains('light')` is `false` after load.

**13. Swal styling (Rule UI-9).** Trigger "Close or finish current game first." (start a game, click
another rail item on desktop): the popup has `.swal2-custom-popup`, its background resolves to
`var(--surface)`, and no `.modal-backdrop` is added.

**14. State text swaps (Rule UI-21).** Signed in, open the Friends tab on a throttled connection:
the tabs and search box show at once, and the line under the list fades "Loading your friends…" →
"No friends yet — try the Find tab." (or the list) with no jump in the card's height; in Find, type
one letter then two and watch the hint → "Searching…" → "No players found." swap in the same line.

**15. Dropdowns (Rule UI-24).**
```bash
grep -rn "<select" src --include=*.tsx   # MUST print nothing
```
Signed in with an account whose age is unknown, add a profile photo on `/profile` to open the birth
month + year prompt. Closed: the chevron points right and is fully inside the field. Scroll so the
field sits near the bottom of the viewport and open it: the menu opens above and the chevron turns
up; near the top it opens below and the chevron turns down. The menu fades in and out (sample
`getComputedStyle(document.querySelector('.sel-menu')).opacity` over a few frames: it climbs from 0
to 1). Keyboard: Enter opens, typing "19" jumps to 1999, Enter picks it, Escape closes the menu only
and focus stays on the trigger.

**16. Sticky and translucent chrome (Rule UI-26).** On a game page at 820, 1024 and 844x390, scroll from top to bottom,
idle, in a game and with a private room open: the `.rail` and `.game-aside` rectangles never intersect. In the
production build:
```js
getComputedStyle(document.querySelector('.nav3'), '::before').backdropFilter; // "blur(16px)", never "none"
```

**17. Form fields (Rule UI-27).** On a touch viewport, with Log in, Sign up, Feedback or `/profile` > Delete open:
```js
[...document.querySelectorAll('.modal-panel input, .modal-panel textarea, .ps-delete input, .field, .fr-stack input')].map(e =>
  [e.name, e.offsetHeight, getComputedStyle(e).fontSize, e.getAttribute('aria-label') || e.labels[0]?.textContent]);
```
Every row: a name, a height of 48 (textarea: more), at least `16px`, and a label. At 390x380 focus each field: it is
inside the panel, and scrolling the panel reaches the submit button.

**18. Touch targets (Rule UI-28).** On a touch viewport, scroll a control to the middle of the screen, select it as `$0`:
```js
(() => { const r = $0.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  return [[-20,-20],[20,-20],[-20,20],[20,20]].every(([a, b]) => $0.contains(document.elementFromPoint(x + a, y + b))); })();
```
MUST be `true`, also for its neighbours, and `document.documentElement.scrollWidth` stays `innerWidth`.

**19. Back and scroll position (Rule UI-25).** By real clicks, never `page.goto`. On `/` scroll to a game
card, note `scrollY`, click it: the game opens at `scrollY` 0. Scroll it to 350, Back: `scrollY` is the noted
value within 3px. Forward: 350. At 390px also scroll the games grid to its last game, open it, Back: the
grid is where it was. Then open Ranks (and, at ≤900px, the menu) and press Back: the
window is gone, path and `scrollY` unchanged, and one more Back leaves the page. Open it again, close it with
the X, then with Escape: ONE Back leaves the page each time. Grep:
```bash
grep -rnE "scroll-behavior: smooth|Swal\.fire" src   # only Alerts.tsx
```
