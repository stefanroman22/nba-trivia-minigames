# Game Design Constraints

Every game renderer (`src/Game Renderers/*.tsx`) fits into one shared shell: idle screen, loading,
playing frame, feedback, end of game. The shell and the shared components own the layout; a game
owns only its board. Reference renderers: `PlayOffSeries.tsx` (Guess the Series Winner — a rounds
game, ends on its recap) and `FanFavorites.tsx` (a board with a progressive reveal).

Verify layout with the harness, not by reading code: `npm run dev`, then `npm run ui:audit` (every
visible game, at 1100×900, 854×694 and 390×844, one screenshot each). Never call a game compliant
without a rendered screenshot. History and rationale for these rules live in `docs/team/DECISIONS.md`.

## Rules at a glance

| ID | Rule | Enforced by |
|---|---|---|
| 0 | Your root MUST be `<GameFrame>`; a game MUST NOT set its own root width, gap, margin or padding | `ui:audit` (`usesGameFrame`, root gap 20 px) |
| 0.1 | Colours MUST come from `theme.css` tokens, with one accent; every number MUST carry `.tnum` | review |
| 1.0 | Children MUST size against `--stage-avail`, never `--stage-max` | review (`grep stage-max src/styles`) |
| 1.1 | The play area MUST fit 390×844 with no in-game scroll (sideways phones: Rule 1.2) | `ui:audit` mobile (`playAreaFitsViewport`, reported) + QA |
| 1.2 | A game that cannot fit MUST let the shell grow (content game, page scrolls) — never clip, never squash — and MUST have a deviations entry; under 480 px of height every game grows | `ui:audit` (`shellContainsGame`) + review |
| 2.1 | The idle screen is shell-owned; a game MUST NOT build its own | review |
| 3.1 | Loading is shell-owned (`CourtLoader`, 800 ms minimum hold); a game MUST NOT add a full-stage loader | review |
| 3.2 | Every game MUST enter and resize through the shared shell (the stage height glides, the frame fades in with its phase); a game MUST NOT animate its own entrance or container height, nor wrap its own wait in `<GameFrame>` | manual rAF check (snippet in the rule) |
| 4.1 | Every game MUST be classified: a board that scrolls internally → `<GameFrame fill>`; anything else → `<GameFrame>` | `ui:audit` (`gameToExit` per family) |
| 4.2 | The three shell distances MUST be identical in every game | `ui:audit` (`shellTop`, `gameToExit`, `exitToBottom`) |
| 4.2a | An empty slot MUST be omitted, never rendered | `ui:audit` (lone-slot alignment) |
| 4.2c | The status row has three fixed places: progress left, lives or clock centre, the number right; it MUST NOT wrap | review + `ui:audit` (`status`) |
| 4.2b | A content game MUST NOT be given a height floor | `ui:audit` (`shellTop`) |
| 4.3 | Column counts MUST be explicit per breakpoint; media MUST keep its aspect ratio | review |
| 4.4 | Labels above repeated cells MUST reserve their maximum line count | manual DevTools check |
| 4.5 | Space above the first and below the last component MUST equal `--stage-pad` in every state | `ui:audit` (playing) + manual (idle, loading, ended) |
| 4.6 | One leave control per screen, labelled `Close game`; a game MUST NOT render its own | review |
| 4.7 | Every component MUST sit on the frame's centre line, judged by its visible content; the status row is the only left/right element | `ui:audit` + ui-check (`off-centre`, `GM-SHELL-01`, `GM-<game>-<scenario>`) |
| 4.8 | The input field MUST be centred on the frame, its one submit button hanging to its right and never counted; always `GameFrame.InputRow` with `AutocompleteInput`, one look, one placeholder pattern, `locked` while an answer shows | `off-centre` (the field) + review |
| 4.9 | What the player needs now (the game, the answer field, the message, the result) MUST be in view; a game MUST NOT scroll the page itself | manual check (in the rule) |
| 4.10 | Everything a thumb taps MUST take a 44×44 px press on touch, and two press areas MUST NOT overlap | manual DevTools check |
| 4.11 | A name or an answer MUST NOT be cut: it wraps between words or steps its size down | manual check at 320 px |
| 5.0 | A progress bar MUST be the shared `<ProgressBar>` in the frame's second slot, or omitted | review |
| 5.1 | Between rounds only the content that changed MUST animate | motion-reviewer |
| 6.0 | Feedback copy MUST come from `FEEDBACK` (`src/constants/messages.ts`), in the fixed colours | review |
| 6.1 | Per-guess feedback MUST be `<SubmitGuessPopup>` in the shell's `.feedback-slot` | manual DevTools check |
| 6.2 | Transient content MUST NOT resize the container | manual ResizeObserver check / QA |
| 6.3 | Running out of lives MUST NOT be announced anywhere | review (`grep` the banned strings) |
| 6.4 | Feedback MUST NOT outlive play: the shell hides `.feedback-slot` when a game ends in place | ui-check `feedback-over-end` (`GM-<game>-<scenario>`) |
| 7.0 | The score line MUST sit above Play again / Close game | review |
| 7.1 | The score line MUST be the points alone (`160/200 pts`), win or loss: no words beside them, no count the board already shows | `ScoreLine` (has no label prop) + games suite `loss-label` |
| 7.2 | A reveal MUST NOT re-animate what the player already earned | review |
| 7.3 | Every visible game MUST end in place (`{ inPlace: true }`, `EndSequence`, `ScorePanel`); a rounds game's final board is `<RoundRecap>` | `scripts/check-game-results.mjs` (`npm run lint`) |
| 7.5 | A rank up MUST be the one `RankUpLine` under the points, never a window | ui-check `rank-up-line` |
| 7.4 | A full-screen result MUST appear at once — no "Calculating" beat, no loader, no timeout | review |
| 8.1 | Shared components MUST be reused, never re-implemented | review + `docs/team/CODE_MAP.md` |
| 9.1 | `pointsPerCorrect × rounds` (the best-paid level's `points`, when levels pay differently) MUST equal `maxPoints`; time MUST NOT add points | `scripts/check-game-points.mjs` (`npm run lint`) + review |
| 10.1 | An ad MUST be the one `<AdSlot>` of its page, on the approved map (home: between sections; game: below the whole game area), at least 150 px from every control, link and drop-down; never in the shell, a modal, the nav or the footer; no pre-roll | manual DevTools check (snippet in the rule) |
| 11.1 | A game MUST hold in every state at the five hand-over sizes: nothing covered, cut, squeezed or spilled | `scripts/ui-check/look.mjs` + ui-check `GM-<game>-look` |
| 11.2 | What the player needs next MUST be on the screen after Play, a wrong answer, the end, Play again and a match start | ui-check `out-of-view` |
| 11.3 | The same part MUST look and read the same in every game | ui-check `inconsistent` (`GM-SAME-01`) |
| 11.4 | The suggestion list MUST be on the screen, MUST NOT cover the submit button and MUST close on submit | ui-check `list-out-of-view`, `list-covers`, `list-stays-open` |
| 11.5 | During the reveal the field and submit MUST be disabled, and a Wordle key MUST NOT be coloured before its tile | ui-check `live-during-reveal`, `key-before-tile`, `off-centre` |
| 11.6 | Tic-Tac-Toe MUST keep its column names on top and its team names on the left, and Wordle its keyboard below the tiles, at every size | manual check (in the rule) |

"Review" means the code reviewer checks it by reading; "manual" means a DevTools snippet given in the
rule. Neither is automated — treat them as the rules most likely to regress.

## Terms

| Term | Meaning |
|---|---|
| **shell** | Everything `GameArea.tsx` + `Stage.tsx` render around your root: title row, `.stage-shell`, `.stage-inner`, `.playing-wrap`, `.feedback-slot`, the `Close game` link. |
| **content game** | `<GameFrame>` without `fill`. It hugs its content; the shell sizes to it. |
| **fill game** | `<GameFrame fill>`. Its board takes the remaining height and scrolls internally. |
| **slot** | One of `GameFrame`'s fixed children: `Status`, `ProgressBar`, `Prompt`, `Board`, `Action`. |
| **transient content** | Anything that appears and then goes away: feedback, reveal label, hint, badge, spinner, error. |
| **full-screen path** | The game calls `onGameEnd(score)`; the shell swaps in the full-screen `GameResult`. No visible game uses it (Rule 7.3). |
| **in place** | The game calls `onGameEnd(score, { inPlace: true })`; the game UI stays and `EndSequence` → `ScorePanel` shows the points under it. |
| **Close game** | The one control that leaves a game. Never "Exit", "Leave" or "Quit" in UI copy. |

---

## 0. Root and tokens

### RULE 0 — Your root is `<GameFrame>`. This rule outranks every other rule here.
Your renderer's root is `<GameFrame>` (`src/components/ui/GameFrame.tsx`) in every state the game
renders, including its own empty/error states (its own wait is the one exception, Rule 3.2). Never
declare a root class, `max-width`, `gap`, `margin` or `padding` at the top level, and never hand-roll a
status row. `Board` is the only free-form region. `GameFrame.Action` returns `null` when empty.

```tsx
<GameFrame>                                   {/* owns width, max-width, 20px gap */}
  <GameFrame.Status left={<GameFrame.Label>ROUND 1/5</GameFrame.Label>} right={<GameFrame.Score value={score} />} />
  <ProgressBar value={…} max={…} />           {/* optional — Rule 5.0 */}
  <GameFrame.Prompt eyebrow="First Round · 1978-79" title="Who won the series?" />
  <GameFrame.Board>{/* the ONLY free-form region */}</GameFrame.Board>
  <GameFrame.Action>{/* input row, EndSequence, buttons */}</GameFrame.Action>
  <SubmitGuessPopup … />                      {/* Rule 6.1 */}
</GameFrame>
```

**Why:** prose layout specs let each game re-implement the root, and they drifted. A component cannot.
**Check:** `npm run ui:audit` fails on a root that is not `.gf` or whose gap is not 20 px. If you are
writing `.xx-wrap`, stop. A width override needs a selector on `.gf:has(…)` and a deviations row.

### RULE 0.1 — Colours come from tokens; one accent; `.tnum` on every number
Use the `src/styles/theme.css` tokens below; never hardcode a hex that has one, and never add a second
accent colour. `Russo One` (`.font-display` / `.disp`) is for headings, game, team and player names and
the VS label; `Chakra Petch` is the body font (`.font-accent` forces it). Every number, score, timer,
count and rank carries `.tnum`. Reduced motion is owned by UI-20 in `UI_SHELL_CONSTRAINTS.md`.

| Token | Value | Use |
|---|---|---|
| `--bg` / `--bg2` | `#101010` / `#161616` | page background |
| `--surface` / `--surface2` / `--surface3` | `#1c1c1e` / `#232327` / `#2b2b30` | cards and stage / choice buttons, inputs / progress track, inert fills |
| `--line` / `--line2` | `rgba(255,255,255,.09)` / `rgba(255,255,255,.17)` | hairlines / stronger borders |
| `--text` / `--muted` | `#f5f3ef` / `#9c9a95` | body / secondary text |
| `--brand` | `#ff6a1a` | the **only** accent |
| `--brand2` / `--brand-deep` / `--brand-soft` | `#ff8a3d` / `#c2510a` / `rgba(255,106,26,.14)` | gradient partners / tinted fills |
| `--good` / `--good-soft` | `#2fc762` / `rgba(47,199,98,.16)` | correct |
| `--bad` / `--bad-soft` | `#ff4d4d` / `rgba(255,77,77,.16)` | wrong |
| `--shadow` / `--radius` / `--ease-out` | `0 22px 60px -18px rgba(0,0,0,.65)` / `14px` / `cubic-bezier(.22,1,.36,1)` | elevation / corner / house easing |

**Why:** one palette and tabular digits are what make every game read as one app.
**Check:** `grep -nE '#[0-9a-fA-F]{3,6}\b' src/styles/<Game>.css` — every hit is either a token-less
value with a deviations row (white on brand fills) or a bug.

---

## 1. The shell

`GameArea.tsx` + `Stage.tsx` own this chain (on a game's page and in the home page's playable game alike); a renderer supplies only the node marked *your root*.
Styles live in `src/styles/ui.css` (`.stage-*`) and `src/styles/MiniGame.css` (`.playing-wrap`,
`.exit-link`, `.feedback-slot`). Never add your own outer padding; `.stage-inner`'s `--stage-pad` is
the only one.

```
section.stage-col
├── div.stage-title          h1 name left · in a series the pill GAME 1 OF 3 (no dot) in the middle, otherwise none (owner, 2027-01-01) · info button right (`StageHeading`)
└── div.stage-shell          border, radius 16px, overflow visible (dropdowns escape)
      ├── div.stage-dots     decorative
      └── AutoHeight         the shell's height glides to its content (Rule 3.2)
            └── div.stage-inner    padding: var(--stage-pad); align-items: safe center
                  └── motion.div   Stage phase cross-fade (0.25 s, `stageEnter`)
                        └── .idle | CourtLoader | .playing-wrap › your root + .feedback-slot + .exit-link | GameResult
```

### RULE 1.0 — Size children against `--stage-avail`, never `--stage-max`
`.stage-inner` exposes `--stage-max` (its own border-box cap, `calc(100dvh - 188px)`, `216px` below
820 px) and `--stage-avail` (`--stage-max` minus twice `--stage-pad` — what a child may occupy).

```css
❌ .playing-wrap { height: min(var(--stage-max, 620px), 600px); }   /* eats the padding, sits on the border */
✅ .playing-wrap { height: min(var(--stage-avail, 620px), 600px); }
```

**Why:** a child sized to `--stage-max` consumes the padding it should sit inside.
**Check:** `grep -n 'stage-max' src/styles/*.css` — only `ui.css` may set it (a mention in a comment is fine).

### RULE 1.1 — The play area must fit one 390×844 viewport
At 390×844, the `Close game` link's bottom edge is at or above the viewport bottom, with no scrolling
inside the game. The multiplayer aside below the stage may scroll the page; it is not the play area.

**Why:** a player must never scroll to reach the board's controls mid-round.
**Check:** at 390×844, mid-game: `document.querySelector('.exit-link').getBoundingClientRect().bottom <= innerHeight`
(also reported by `ui:audit` mobile as `playAreaFitsViewport`).

### RULE 1.2 — If it genuinely cannot fit, grow the stage; never clip and never squash
When Rule 1.1 cannot hold without breaking Rule 4.3 (squashed media), the game is a content game: the
stage has no height cap for content games (`ui.css`: `.stage-inner:has(.gf:not(.gf--fill))`), so the
shell grows and the page scrolls. Never leave content clipped by `max-height` or rendered outside the
shell border, and never shrink media to fit. Record the overflow in Accepted deviations.

**Sideways phones.** Under 480 px of viewport height (`@media (max-height: 480px)`, `ui.css` + `MiniGame.css`) the shell
tightens (`--stage-pad` 14 px, frame gap 8 px, a smaller idle thumbnail) and drops every height cap, fill games
included: `.stage-inner`, `.playing-wrap` and `.gf--fill` take their content's height and a fill board stops scrolling
inside. Every game grows and the page scrolls; this needs no deviations entry. A game's own `dvh` sizes keep a floor
that stays legible there.
A game whose board and input together are taller than that screen puts them side by side from 560 px of width (Who Are Ya,
LeContexto): the player answers without scrolling. Wordle never does: its keyboard stays below the tiles and both get lower (Rule 11.6).

**Why:** a page scroll is a small cost; content outside the shell border or a squashed photo is broken.
**Check:** `exit.bottom <= shell.bottom` (`ui:audit` `shellContainsGame`) at every viewport.

---

## 2. Idle

### RULE 2.1 — The idle screen is shell-owned
`GameArea.tsx` renders the idle screen from the `Game` entry in `src/utils/GameUtils.tsx`: thumbnail
(`backgroundImage`), `name`, `description`, a rounds chip (`roundsLabel`, default `5 rounds`), an
`up to {maxPoints} pts` chip, and the Play button. In a friend room the Play button is replaced by the
room note. A game whose format differs changes its `Game` entry (e.g. `roundsLabel: "10 matchups"`),
never the idle markup.

Play is on the screen without scrolling at every size from 320×568 and 667×375 up, levels or not: the thumbnail and the gaps
give way first, and on a phone held sideways what the game is (`.idle-about`) stands beside what to do (`.idle-go`).

**Difficulty.** A game that declares `difficulties` in its `Game` entry also gets the shell's one
Easy / Medium / Hard switch (`src/components/DifficultySwitch.tsx`, state in
`src/hooks/useDifficulty.ts`) between the chips and Play:
- always the same three levels with these labels, never two and never a game-specific label; default
  Medium (Easy in the home page's playable game: `defaultDifficulty`); the pick reaches `fetchData({ difficulty })`;
- hidden in a friend room and while a daily game is locked (or its lock check is still pending);
  omitted for a game without `difficulties`, never an empty slot (Rule 4.2a);
- remembered per game in `localStorage` (`sq:difficulty:<gameId>`), no URL parameter or server
  preference;
- painted at the saved level in the first frame: the server renders the track without a thumb, and
  the hook reads the level in a layout effect, so the thumb is created at that level before the first
  client paint and never slides from Medium;
- when the levels pay differently (`points` on each entry of `difficulties`), one reserved line under the switch says
  what the picked level pays; the chip keeps the game's `maxPoints`, and the result is out of the played level's maximum
  (`levelPoints` in `src/utils/gameScoring.ts`);
- picking a level moves nothing else on the idle screen.

**A friend's round.** A shared Series Winner result links to the round it came from (`src/utils/friendRound.ts`). Until
that round is finished, the idle screen says how the friend did where the switch would be (the round has its level) and
the points chip reads `no points`; the end shows both scores (`friendScore` on `ScorePanel`). The play is logged as mode
`challenge`, which pays nothing. A pilot: no other game gets it before the owner has seen it.

A new game only adds `difficulties` to its entry; it never adds idle markup or its own switch.

**Why:** the idle screen is the same promise for every game; a fork drifts.
**Check:** the renderer has no idle state of its own; `git diff src/components/GameArea.tsx` is empty
for a new game.

## 3. Loading

### RULE 3.1 — Loading is shell-owned
Pressing Play shows `<CourtLoader label="Warming up the court…" />` (scale 1) and starts loading the
game's data at once; the loader holds for at least **800 ms** from the press, or until the data is in
if that takes longer (`handleStart()` in `GameArea.tsx`), so it never flashes. A game never adds its own
full-stage loader. For a small inline wait (pending vote, end-of-game score) use `Spinner`.

**Why:** one loading moment for every game.
**Check:** no `CourtLoader` import in `src/Game Renderers/`; a renderer's own wait is an inline
`Spinner` returned in place of its `<GameFrame>` (Rule 3.2).

### RULE 3.2 — Every game enters and resizes through the shared shell. **HARD RULE.**
Every game enters and resizes through the shared shell: `Stage` wraps `.stage-inner` in `AutoHeight`
(UI-23), so the shell's height glides to whatever a phase renders, and every phase enters on
`stageEnter` (`src/motion/variants.ts`: fade up from 12 px, 0.25 s, `easing.out`). A game root that mounts after its
phase has already entered (its own wait resolved, e.g. a names list) replays that same entrance from
`GameFrame`, opacity-only under reduced motion. So the game owns none of it:
- never animate your root's entrance, and never set a height, `min-height` or transition on a wrapper
  to bridge loader → board; the shell already does both, for every game;
- an in-game wait is an inline `Spinner` returned **instead of** your `<GameFrame>`; the shell keeps it at
  the loader's height (`.playing-wrap:not(:has(> .gf))`) and your frame enters when the data lands;
- never wrap that wait in `<GameFrame>`: the frame would mount before its content, which would then
  appear in one frame with nothing to fade it.

```tsx
❌ return <GameFrame><Spinner label="Loading players…" /></GameFrame>;   // board pops in when names land
❌ <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}><GameFrame>…</GameFrame></motion.div>
✅ if (names === null) return <Spinner label="Loading players…" />;      // WhoAreYa.tsx: the shell fades the frame in
   return <GameFrame>…</GameFrame>;
```

**Why:** the stage used to jump to each game's height in one frame (100–550 px) and the games with a
names fetch showed their board at full opacity in one frame; only Series Winner and Name the Club looked
smooth, because their board happens to be about the loader's height and mounts with the phase.
**Check:** paste this in DevTools on the idle screen, press Play, and after ~5 s `snaps()` must be `[]`
at 1280 and 375 px (a step > 4 px that starts and ends in one frame, or the frame first painted ≥ 0.9
opaque):

```js
const shell = document.querySelector('.stage-shell'), f = [];
// read after each frame has painted (a read inside rAF can catch motion mid-commit)
(function tick() { requestAnimationFrame(() => setTimeout(() => {
  const gf = document.querySelector('.stage-inner .gf'); let o = 0;
  if (gf) { o = 1; for (let e = gf; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; }
  f.push({ h: shell.getBoundingClientRect().height, gf, o });
  if (f.length < 360) tick();
})); })();
var snaps = () => f.flatMap((x, i) => {
  const a = f[i - 1], b = f[i + 1], z = f[i - 2];
  const jump = a && b && Math.abs(x.h - a.h) > 4 && Math.abs(b.h - x.h) < 0.5 && (!z || Math.abs(a.h - z.h) < 0.5);
  const pop = a && x.gf && x.o >= 0.9 && !(a.gf === x.gf && a.o >= 0.5);
  return [...(jump ? [`height ${a.h.toFixed(0)}→${x.h.toFixed(0)}`] : []), ...(pop ? ['frame popped in'] : [])];
});
```

---

## 4. Playing shell

### RULE 4.1 — Every game MUST be classified, and the classification is mechanical
Ask: **does the board contain a `flex:1` region that scrolls internally (`overflow-y:auto`)?**
- **Yes → fill game:** `<GameFrame fill>`. Game → `Close game` gap is **12 px**.
- **No → content game:** `<GameFrame>`. It hugs its content. Game → `Close game` gap is **28 px**.

There is no third option and no id list: `MiniGame.css` reads the prop through
`.playing-wrap:has(> .gf:not(.gf--fill))`. Never use `fill` on a fixed-size board — `flex:1` strands
it in dead space with `Close game` pushed to the bottom.

**Why:** the wrong mode produces either dead space above `Close game` or a board that overflows.
**Check:** `ui:audit` fails when `gameToExit` does not match the declared family.

### RULE 4.2 — The three shell distances are identical in every game
| Distance | Value | Owned by |
|---|---|---|
| Stage top → first component | `--stage-pad` | `.stage-inner` padding |
| Game bottom → `Close game` | 28 px (content) / 12 px (fill, and under quiet buttons, Rule 4.8) | `.playing-wrap` gap (`--pw-gap`) |
| `Close game` (or last component) → stage bottom | `--stage-pad` | `.stage-inner` padding |

`--stage-pad` is **30 px** at ≥ 820 px wide, `clamp(14px, 2.6vw, 30px)` below, and 14 px under 480 px of height (`ui.css`). It is
the same in every game whether or not it has a progress bar or a status row. A different top offset
is a classification bug (Rule 4.1), never a reason to add margin or padding.

**Why:** these three numbers are what make games look like one product.
**Check:** `ui:audit`, or in DevTools while playing (each value against `--stage-pad`, never a literal):

```js
const r = el => el.getBoundingClientRect(), inner = document.querySelector('.stage-inner');
const game = document.querySelector('.playing-wrap').firstElementChild, exit = document.querySelector('.exit-link');
({ pad: getComputedStyle(inner).paddingTop, top: r(game).top - r(inner).top,
   toExit: r(exit).top - r(game).bottom, bottom: r(inner).bottom - r(exit).bottom });
```

### RULE 4.2a — Never render an empty slot; omit it
A slot with no content contributes no node. `GameFrame.Status` omits an empty side: a lone label
centres, a lone score stays flush right. Never pass `""`, `<span />` or `&nbsp;` to fix alignment.

**Why:** an empty node still takes a flex position and a gap, so alignment lands half a gap off.
**Check:** `ui:audit` fails a lone left slot more than 1.5 px off centre or a lone right slot not flush.

### RULE 4.2c — The status row has three fixed places
`<GameFrame.Status left center right>`: `left` is the progress, `center` the lives (`<GameFrame.Lives left={n} max={3} />`)
or a clock, `right` the number (`<GameFrame.Score>`). Online, a game with levels shows the match's level in `center`
(`levelTag`; owner, 2026-12-29); the Tic-Tac-Toe duel's move clock is a pill before Steal (Rule 4.8). Never put one of them anywhere else, and never on a row of its own.

| Game | `left` | `center` | `right` |
|---|---|---|---|
| Series Winner, Name the Logo, Award Winner | `ROUND n/5` | – | `SCORE` |
| Who Would Win | `MATCHUP n/10` | – | `SCORE` |
| Starting Five | `FOUND n/5` | hearts | `SCORE` |
| Fan Favorites | `FOUND n/N` | hearts | `SCORE` |
| Tic-Tac-Toe | `FILLED n/9` | clock | `SCORE` |
| Career Path, Who Are Ya | `NAME THE PLAYER` | – | `GUESSES LEFT n` |
| Wordle (its board takes only a last name, so the label says it; 18 characters, measured to fit at 320 px) | `PLAYER'S LAST NAME` | – | `GUESSES LEFT n` |
| Contexto | `NAME THE PLAYER` | – | `GUESSES n` |

The centre item sits on the frame's centre line whatever the sides measure. Nothing in the row wraps: a label is at
most about 15 characters, so the row holds at 320 px.

**Why:** the player finds the same fact in the same corner of every game.
**Check:** at 320 px every slot is one line; `.gf-status-center`'s centre is `.gf`'s centre within 1.5 px.

### RULE 4.2b — A content game must never be given a height floor
Nothing above a content game may impose a `min-height`; `ui.css` removes the stage floor for content
games (`.stage-inner:has(.gf:not(.gf--fill)) { min-height: 0 }`). The floor stays for idle, loading
and fill games. A content game's shell height is output, not input — two content games of different
size SHOULD have different shell heights; only the padding around them must match.

**Why:** a floor makes short games float, with a bigger top and bottom offset than every other game.
**Check:** `ui:audit` (`shellTop` and `exitToBottom` equal `--stage-pad`).

### RULE 4.3 — Column counts are chosen per breakpoint, never left to `auto-fit`
Set the column count explicitly at each breakpoint; `auto-fit`/`minmax()` reflows unpredictably on
phones. Prefer legible cells to one row (two per row at 390 px beats five unreadable ones). Centre an
odd cell left alone on the last row. Media (photo, artwork) **always keeps its aspect ratio** — buy
height back from controls, headers and labels; if it still cannot fit, apply Rule 1.2. `auto-fit` is
allowed only for genuinely open-ended lists (a results feed, a guess list).

```css
❌ .s5-cards { grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); }
✅ .s5-cards { grid-template-columns: repeat(5, minmax(0, 1fr)); }
   @media (max-width: 480px) { .s5-cards { grid-template-columns: repeat(6, minmax(0, 1fr)); } }   /* 3 + 2, centred */
❌ @media (max-width: 620px) { .s5-card-stage { aspect-ratio: auto; height: clamp(58px, 8dvh, 116px); } }
```

**Why:** silent reflow multiplies square rows and blows the viewport budget.
**Check:** `grep -n 'auto-fit' src/styles/<Game>.css`; resize through 390 / 620 / 1100 px.

### RULE 4.4 — Reserve label height across repeated cells
A label above a row of repeated cells reserves its maximum line count (`min-height: 2.4em` for two
lines), so one short label does not shift its column.

**Why:** "Center" (one line) next to "Point Guard" (two) knocks that column 11 px out of line.
**Check:** `new Set([...document.querySelectorAll('<cell body>')].map(c => c.getBoundingClientRect().top.toFixed(1))).size === 1`

### RULE 4.5 — Top space equals bottom space equals `--stage-pad`, in every state
Idle, loading, playing and ended (in place or full-screen result): the space above the first
component and below the last is the stage padding. Never compensate with margin or padding on a
root, and never leave an invisible element holding space under the last component. When a game ends
in place and its review names a question (`src/utils/reviewRounds.ts`), the shell turns `.exit-link`
into `Report a problem` (`.is-report`: same element, same box, so nothing moves). Otherwise the shell
adds `.is-ended`, which hides **and collapses** it (height and its flex gap, `MiniGame.css`), because
the `ScorePanel` buttons are then the last component.

**Why:** the padding must not change when the phase changes.
**Check:** measure first-child top and last-child bottom against `.stage-inner` in each state.

### RULE 4.6 — One leave control per screen, labelled `Close game`
While playing, the only leave control is the shell's `.exit-link` (`Close game`). On a result it is
the end panel's `Close game` button (`GameResult` or `ScorePanel`); the shell link is then hidden or
becomes `Report a problem`, which leaves nothing (Rule 4.5). A game never renders its own leave control and never labels one anything else.
Online, a 1v1 says `Close game` too; a private room says `Leave room` or `Close room`.

A solo game can be left at any moment and keeps the points it earned (Stefan, 2026-12-29): a renderer that pays per right
answer reports its running score with `useReportScore(score, onScore)`, and the shell saves it once, whichever way the player
leaves. Daily games keep their board instead; a game that pays only for the solved answer has nothing to report.
The home page's Series Winner is kept too (Stefan, 2026-12-30; `src/utils/keptRound.ts`): for the browser session it comes back
at the same question with its answers and score, and no new questions are dealt on that level until it is finished. Points saved
on leaving are not saved again: the rest of the round saves only what it earns on top.

**Why:** two leave controls, or three names for one, make the player hesitate.
**Check:** `grep -nE 'Exit|Leave|Quit' "src/Game Renderers/<Game>.tsx"` finds no button copy.

### RULE 4.7 — One centre line. **HARD RULE.**
Every component in the frame sits on the frame's centre line, judged by its **visible content** (ink),
not its box. A reserved width (a count-up, a text swap) is either symmetric or sized to the value it
ends on, so the line is stable while it changes and dead centre when it lands. The status row (left
label, right score, Rule 4.2a) is the only left/right element. On a low, wide screen a board may put its
parts beside each other (Who Are Ya, LeContexto): together they are one block, centred on the frame,
and what stands inside a part is centred on that part.

```tsx
❌ <span style={{ minWidth: "3ch", textAlign: "right" }}>0</span>/500 pts   {/* reserves 3 digits, shows 1: ink sits right of centre */}
✅ reserve the width of the value the number counts to (`ScoreLine`: `--digits` = `score`'s length)
```

**Why:** a box can be centred while what the player sees is a digit or a button off to one side.
**Check:** `off-centre` in `npm run ui:audit`, ui-check `GM-SHELL-01` (playing) and `GM-<game>-<scenario>`
(end state). Tolerance 1.5 px for boxes, 2 px for text ink.

### RULE 4.8 — The input row: the field is centred, the button hangs beside it
The answer field is centred on the frame. Its submit button hangs to the field's right and is never
counted when centring. One submit button per row: a secondary action (Give up, a hint) goes on its own centred
line below the row: `EndSequence`'s `quiet`, with `<GiveUp>` (Contexto, Who Are Ya; Heatmap still has its own). **One small gap, `--gap-tight`
(12 px, `ui.css`), stands above and below that line and around a start line above the field**, equal as painted (owner,
2027-01-01). A start text is as tall as its letters: no room kept empty for guesses to come. Give up ends the game with 0
points through the same path as running out of guesses, online too. Always `GameFrame.InputRow`, never a hand-built row: it renders the first
child as the field and the rest as actions, in a 3-column grid whose side columns are both as wide as the actions.
A game with several answers on screen still has one row, under the board (Starting Five).
TicTacToe's online duel follows it too: the move clock (pressed: "Time to make a move") and Steal share the line below, two 44 px
pills. No session timer there: time decides nothing. A held square shows its player's drawn X or O over the name. Known exception: up to 365 px of viewport width
field and button fill the card as one block, because the mirrored column would cut the placeholder.

| Part | Value |
|---|---|
| Field | `AutocompleteInput`, 46 px high, 16 px text (iOS zooms the page into anything smaller), padding `0 14px`; no style props in a visible game |
| Button | `Confirm`, `aria-label="Confirm guess"`; below a 460 px row a 46×46 icon with the same name (the label stays in the DOM) |
| Placeholder | `PLACEHOLDER` (`src/constants/messages.ts`): `Name the player…` / `Name the team…` / `Name the winner…` / `Name an answer…` / `Pick a square…` |
| Answer on screen | `locked` on the field (dimmed, no typing, no submit; the focus stays, on touch it goes with the keyboard) and `disabled` on the button; never `disabled` on the field, never unmount the row |

The suggestion list is the component's. It opens down when there is room between the field and the bottom of what the
player sees (the keyboard left out), else up, never taller than that room (5 rows at most, 2 at least). It is the one thing
that may lie over the board. It closes on a pick, a press anywhere else, focus leaving, Enter or Confirm, Escape,
Tab, `value` cleared by the game, and `locked`.

```tsx
❌ <div className="xx-row"><AutocompleteInput … /><Button>Guess</Button></div>   {/* field lands half a button left of centre */}
✅ <GameFrame.InputRow>
     <AutocompleteInput placeholder={PLACEHOLDER.player} locked={revealing} … />
     <Button aria-label="Confirm guess" disabled={revealing || !guess.trim()} onClick={submit}>Confirm</Button>
   </GameFrame.InputRow>
```

**Why:** a flex row centres field plus button as one block, so the field the player types into sits off
the centre line; and a list left open covered the board, the message and Close game after every answer.
**Check:** `off-centre` on the field in `ui:audit` and ui-check, or `field.centre − .gf.centre` within 1 px at 1100 and 390 px.
Type two letters, press Confirm without Escape: `document.querySelector('[role=listbox]')` is `null`.

### RULE 4.9 — What the player needs now is in view. **HARD RULE.**
The visible band runs from the bottom of the sticky nav to the bottom of the visual viewport (above the keyboard). The
shared parts scroll the page for every game, all through `src/utils/bringIntoView.ts`.

**One place to rest** (owner, 2026-12-31; `restFor`), solo and online, every width: the card fits the screen from the top of the
page down to its last control (its own bottom padding left out) → **the page is at its very top**. It does not → **the card's top is
8 px under the header, never further**, also when the card is taller than the screen. Something that would be off the screen
from there comes first in two cases only: the answer row (Wordle: its keys) with its message line on a phone held sideways (under 480 px high), and a result's buttons.

| Moment | What the page does | Owner |
|---|---|---|
| Play / Play again | lower than the card's top: up to it, for the loader; else nothing | `GameArea.tsx` |
| the game mounts | the place to rest. The keyboard is not counted | `GameFrame` |
| a message shows | it stands in its own place under the answer row and never on anything else (Rule 6.1); below the screen: the least scroll that shows it, moving along with a board that grows (Who Are Ya's new row), so the answer row holds still. Nothing while the keyboard is up: the line stands with the row above it. | `SubmitGuessPopup` |
| the result shows, or its rank-up line arrives (Rule 7.5) | the place to rest, with the result's buttons on screen | `EndSequence`, `RankUpLine`; `GameArea.tsx` for a result on its own screen and a series' standings |
| the card grows during play (a guess, an answer added) | nothing | |
| the keyboard opens under a focused field | the answer row and its message line stick just above it (`src/utils/answerKeyboard.ts`). Where the row would cover the board, the page glides up once with it, until the board ends above the row and never past the card's top 8 px under the header (`KEYBOARD_GLIDE`; `false`: the page never moves for the keyboard). The list opens over the board, or down where there is room | `AutocompleteInput` |
| typing, the list, a picked name, Confirm or Enter with another guess to come | nothing: the field keeps the focus, so the keyboard and the page stay. | `AutocompleteInput`, `GameFrame.InputRow` |
| the answer shows (`locked`), or the board has to be used first (`boardFirst`: pick a square) | the field lets the keyboard go; then the next row | `AutocompleteInput` |
| the keyboard closes (an answer was sent) | the row goes back, and one glide back to where the page rested, unless the player scrolled; a result comes in as in the row above | `AutocompleteInput`, `EndSequence` |

It scrolls smoothly (at once under reduced motion), and
drops a pending scroll the moment the player scrolls or types. An online round follows the same table; the screens
around it (intro, waiting, results) and the match's notices are `useInView.ts`'s (MULTIPLAYER_CONSTRAINTS MP-17). A game never calls `scrollIntoView`,
`scrollTo` or `scrollBy` on the page.

**Why:** on a phone the board ended under the fold, the answer under the keyboard, and the result nobody saw.
**Check:** at 360×708 and 844×390, after Play from any scroll position: `scrollY` is 0 with the card's last control on screen, or `.stage-shell`
is 8 px under the header, or (844×390 only) the answer row is at the bottom.
`grep -nE 'scrollIntoView|window\.scroll' "src/Game Renderers/<Game>.tsx"` finds nothing.

### RULE 4.10 — A thumb gets 44×44 px
On touch (`@media (pointer: coarse)`) every control takes a press of at least 44×44 px. A control that must look smaller
(the info button, `Close game`, `Report a problem`) keeps its box and grows its press area with `::after` and a negative inset,
so no distance moves (Rule 4.2). Two press areas never overlap: `Close game` reaches 8 px up (4 px in a
fill game) and the rest down. Keys and board cells too many to be 44 px wide on a phone (a keyboard) get the height.
Exception: on a phone held sideways Wordle's keys are 36 px high, so the tiles and the keyboard share the screen (Rule 11.6).

**Why:** a missed tap next to `Close game` ends the run.
**Check:** `document.elementFromPoint` 21 px from a control's centre, up, down, left and right, returns that control.

### RULE 4.11 — Names and answers are never cut
No `text-overflow: ellipsis` and no `line-clamp` on a name or an answer. It wraps between words (reserve the lines,
Rule 6.2) or its size steps down (`src/utils/nameFit.ts`, `.gf-feedback`); a word never breaks in the middle.

**Why:** "Los Angeles…" is two teams.
**Check:** at 320 px with the longest entries (`Portland Trail Blazers`, `Giannis Antetokounmpo`, `Shai Gilgeous-Alexander`):
no text node's box is wider than its element, and none ends in `…`.

---

## 5. Rounds

### RULE 5.0 — Progress bar: the shared component, in the second slot, or nothing
If a game has linear progression, it renders the shared `<ProgressBar value max />` as the second
child of `<GameFrame>`, right under `Status`. Never move it, restyle its track or fill, or substitute a
custom bar. A game with no linear progression (open boards, daily puzzles, lives-as-progress) omits
it and gets a deviations row.

**Why:** the bar's position is the same distance from the top in every game.
**Check:** `grep -n 'ProgressBar' "src/Game Renderers/<Game>.tsx"` — one import from `components/ui`.

### RULE 5.1 — Between rounds, only the content that changed animates. **HARD RULE.**
The round body mounts once and is never re-keyed per round — no `<AnimatePresence key={round}>` or
`key={currentIndex}` around a group.

| Element | When the round changes |
|---|---|
| Constant (question, `VS`, labels, the cards and buttons themselves, the input row) | Nothing. Stays mounted. |
| Changing text (eyebrow, names, `ROUND 4/5`) | `<SwapText>` (UI-21); it animates only when the text differs. |
| Changing media (crest, logo, headshot) | Swap only the media inside its fixed box: `<SwapText swapKey={id}>` with opacity-only variants. |

Player photos always go through `<PlayerPhoto personId=… />` (`src/components/ui/PlayerPhoto.tsx`), never a
hand-built `cdn.nba.com` URL: the CDN answers a missing photo with its own grey silhouette (a 200,
so `onError` never fires). `PlayerPhoto` picks cdn.nba.com, else Wikimedia Commons, else the shared orange
`PlayerSilhouette`, from the map `scripts/player-photos/build.mjs` generates. Give it the game's photo and
fallback classes and declare the frame kind: `frame="avatar"` for circles and tiny boxes (≤ ~70px, a Commons
photo may zoom further), `"card"` (default) for reveal cards and tiles, `"strip"` for a wide band. Every
photo is framed like an NBA headshot (same face size and position, in a centred window of the headshot's
shape when the frame is wider) inside a frame `<span>` that takes the game's class, so size the frame with
that class (width/height or aspect-ratio). A new game showing photos also gets an entry per viewport in
`scripts/player-photos/frames.json`, and `python scripts/player-photos/check_fit.py` must exit 0.

Key the swap by content identity (team, player id), never by round index; key repeated cells by
position (`key={i}`). Reference: `PlayOffSeries.tsx`.

**Why:** a whole-card fade every round reads as a reload and hides what actually changed.
**Check:** play two rounds that share an eyebrow; only names and crests may change, nothing blinks.

### Shared constants
| Constant | Value | Where it comes from |
|---|---|---|
| Loading hold (minimum) | 800 ms | `GameArea.tsx` (Rule 3.1) |
| Reveal dwell (lock → next round) | 1800 ms | game timer; `PlayOffSeries.tsx` |
| In-place loader beat | 1.5 s | game timer (Rule 7.3) |
| End-of-game stagger | 260 ms per item, ~300 ms lead-in | game timer (Rule 7.2) |
| Feedback slot | the gap above the leave link (`bottom: 18px`, `height: var(--pw-gap)`), absolute, `pointer-events: none` | `MiniGame.css` (Rule 6.1) |

---

## 6. Feedback

### RULE 6.0 — Feedback copy and colour are fixed
Every message comes from `FEEDBACK` in `src/constants/messages.ts`; a game never writes its own string.

| Outcome | Copy | Colour |
|---|---|---|
| Right | `correct(points)` → `Correct! +60`; Fan Favorites `fansSaid(count)` → `+34 fans said it!` (a find names its fans, not points); a right answer left off its board (8 at most) shows `Right, but not a top answer` in `var(--muted)` and costs no heart | `ON_BOARD`: not drawn, screen readers only |
| Answer revealed | `was(name)` → `It was X`; `wasThe(team)` → `It was the X` | `var(--bad)` |
| Wrong, answer still hidden | `notInLineup`, `notOnBoard`, `notHim`, `notAFit` ("Not …") | `var(--bad)` |
| Hint asked for (LeContexto) | `hint(name, rank)` → `Hint: X #25` | `IN_LIST`: not drawn, screen readers only; the new row shows it |
| No-op | `alreadyTried` (a wrong answer again), `alreadyFound` (a right one again), `notFound` (nobody we know) | `var(--muted)` |

**A right answer has no message on screen (owner, 2026-12-31).** The answer shows on the board (or, in Guess the Award
Winner, green in the field: `AutocompleteInput right`) and its points only in `GameFrame.Score`. Points are written in
`var(--brand)` everywhere, never green: the score, the recap's `+20`, Fan Favorites' fan counts.

**Points have one effect: the orange `+20` (owner, 2026-12-31).** `GameFrame.Score` shows it by itself when its value goes up:
an overlay over the middle of the status row for 1.1 s, where the level label, the hearts or the clock steps aside. The score
itself changes at once, without counting. A game never builds its own. A game with one answer (Career Path, Who Are Ya, Wordle,
LeContexto) has no `SCORE` while playing, so its points come only on the end line.

No full stops, never a bare "Wrong". A new outcome is a new entry in `FEEDBACK`, in the same pattern. The guess that
empties the last life follows Rule 6.3. `SubmitGuessPopup` owns the type and motion; never restyle it.

**Why:** the same outcome reads the same in every game, and a wrong answer teaches the right one.
**Check:** `grep -n 'SubmitGuessPopup\|setPopUpInfo\|flashPopup' "src/Game Renderers/<Game>.tsx"`: every text is a `FEEDBACK` entry.

### RULE 6.1 — Feedback is an overlay in the shell slot. There is exactly one placement.
Per-guess feedback is `<SubmitGuessPopup show text color />`, a direct child of `<GameFrame>` after
`<GameFrame.Action>`. It portals into the shell's `.feedback-slot` (absolute, `pointer-events: none`), which is exactly
the empty gap above `Close game`, so it has zero layout footprint. **It never touches or covers anything drawn** (owner, 2026-12-31): at
least 4 px of clear space to everything around it, as painted: the field with its focus ring, a button with its glow, the board,
the keys, the clock and players online, the links, the keyboard. The gap is 28 px for that (ring 4, air 4, line 16, air 4), solo,
online, sideways and above the keyboard (`--kb-line`). Under quiet buttons (Rule 4.8) the gap is 12 px, so there the message takes
their row: they fade out for its 1.5 s, cannot be pressed meanwhile, and nothing moves. It fades without a slide, and a long message steps down from 14 px to
11 px on its one line: keep every text short enough for that at 320 px. It is always in view (Rule 4.9). Never
build a per-game popup and never reserve an in-flow row for the message. End-of-game panels are
covered by Rule 7.3, not this rule.

**Why:** an in-flow message row grows the card and puts the message somewhere different in each game.
**Check:** with a message showing, `document.querySelector('.feedback-slot').children.length === 1`,
and the root's height is the same before answering, after a correct and after a wrong answer.

### RULE 6.2 — Transient content must never resize the container. **HARD RULE.**
The container changes size only when a permanent component mounts or unmounts (a real phase change).
Transient content reserves its space up front and costs zero pixels. Techniques, in order:
1. portal into `.feedback-slot` (Rule 6.1);
2. keep the node mounted and swap its content, reserving the line with a non-breaking space;
3. `min-height` / `min-width` sized to the longest state;
4. `position: absolute` inside a parent that already reserves the space.

The one list that may grow is a guess list in `.glide-list` (`ui.css`, `useGlideList`): Who Are Ya and LeContexto (owner, 2026-12-31 and
2027-01-01). Start line, then a row taller per guess in 0.35 s up to `--list-max` (Who Are Ya 2 to 4 rows, LeContexto 3 to 7 by
screen height), then it scrolls inside, so the field never leaves the screen. Sideways Who Are Ya keeps one height: its photo
stands beside the list.

Never conditionally mount an in-flow node, toggle `display: none`, or change line count between states.

```tsx
❌ {showWinner && <span>{t.wins} wins</span>}
✅ <span aria-hidden={!showWinner}>{showWinner ? `${t.wins} wins` : " "}</span>
```

**Why:** the board jumps under the player's cursor mid-interaction.
**Check:** zero height variance across a round with one correct and one wrong answer:

```js
const gf = document.querySelector('.gf'), seen = new Set([gf.getBoundingClientRect().height.toFixed(2)]);
new ResizeObserver(() => seen.add(gf.getBoundingClientRect().height.toFixed(2))).observe(gf);
// …play a round… then: seen.size === 1
```

### RULE 6.3 — Lives running out is never announced, anywhere. **HARD RULE.**
No surface announces the loss: not `SubmitGuessPopup`, not the score line, not a
status banner. Banned strings: "Out of guesses", "Out of lives", "Out of hearts", "Game over",
"Run over". A loss ends with the plain points line (Rule 7.1) and the reveal. On the life-ending guess,
either reuse the ordinary wrong-guess copy (Rule 6.0) or skip the popup. A warning before the last
life is spent (Pack 5's `Missed.`) is ordinary feedback and is allowed.

**Why:** the lives indicator and the reveal already say it; a third message is noise.
**Check:** `grep -rniE 'out of (guesses|lives|hearts)|game over|run over' "src/Game Renderers"` finds no user-facing string (hits inside code comments are fine).

### RULE 6.4 — Feedback never outlives play
When a game ends in place the shell hides `.feedback-slot` (`is-ended`, a 0.08 s fade then
`visibility: hidden`, always shorter than `EndSequence`'s 0.12 s input exit), because `ScorePanel`'s buttons take the spot above `Close game` where the popup
floats. A popup can therefore never paint over the end panel, and a game must not rely on a popup still
showing after `onGameEnd` (Contexto flashes `It was <name>` and ends 1500 ms later, so it is gone
anyway). Do not shorten or extend a game's own popup timers for this.

**Why:** `Board cleared! +300` lives 1500 ms but the in-place end lands at 700 ms; the green popup sat
over Play again / Close game for 27 frames.
**Check:** ui-check `feedback-over-end` (`GM-<game>-<scenario>`, frame sampling): no frame has a visible
`.feedback-slot` child overlapping the end buttons.

---

## 7. End of game

A game ends exactly once, through `onGameEnd`. Which path it takes is decided by Rule 7.3.

### RULE 7.4 — A full-screen result appears at once
No visible game takes this path any more (Rule 7.3); a hidden one that does: `onGameEnd(finalScore)` with no options; the shell swaps in `GameResult`
(`src/components/GameResult.tsx` — shell-owned, never restyle). Nothing sits between the last
round and the result except the `Stage` cross-fade: no "Calculating…" beat, no loader, no artificial
timeout. Points are logged and awarded in the background (`awardPoints` in `GameArea.tsx`); a slow or
failed request never delays or breaks the screen.

**Why:** the score is known the instant the game ends; any wait is fake.
**Check:** no `setTimeout` between the final answer's dwell and `onGameEnd`; the result shows with the
network throttled.

### RULE 7.3 — Every visible game ends in place. **HARD RULE.**
There is no screen change at the end: call
`onGameEnd(finalScore, { inPlace: true })` and drive `<EndSequence phase input score />` through
`input` (the live action row) → `loader` (`<Spinner label="Calculating score…" />`, 1.5 s, while the
answers reveal — Rule 7.2) → `score` (`<ScorePanel>` with `onPlayAgain` and `onClose`). A game that
puts its result at the top renders `ScoreLine` in `Status` and `ScoreActions` in the score slot.
`EndSequence`, `ScorePanel` and `Spinner` are shell-owned; never restyle them.

**After an online game** (owner, 2026-12-30, later the same day): Play again, and the other options in two rows directly under it (MP-22). Before it the
board stays 2 s with every answer and your points (MP-23).

**The buttons are the same after every solo game** (owner, 2026-12-30): two big ones, Play again and Change game
(`.om-actions`), and under them a row of small ones (`.om-pills`): Share, Play series, Close game. Both rows
fit on one line from 320 px up. They stay two rows at every size, a phone held sideways included: never all five on one line, which
puts main and small buttons at one level (owner, 2026-12-30). Too little height? The board above gets lower. `ScoreActions` draws them; what differs comes from `RunEndContext`, and a game passes nothing for it:
- the random page: Random again instead of Play again;
- a daily game (Wordle, LeContexto): Next game, which starts one game without a daily limit (`NEXT_GAME_ID` in
  `src/utils/nextGame.ts`) on its own page. Never another round of the same daily. The second row stays inside the height the frame
  already has (Rule 6.2). The idle card of a daily already played today shows `Next: <game>` under the countdown;
- inside a solo series: where the series stands, Next game (See results after the last one) and Close game, nothing else.

**A solo series** (`src/utils/soloSeries.ts`, on `/random-game`): 3, 5 or 10 random games without the dailies, each worth up to
100 points in the series and its normal points on the profile. The best total per length and level stays on the device.

**Rounds games** (Series Winner, Name the Logo, Award Winner, Who Would Win) have no board left at the end, so their final
board is `<RoundRecap rows label />` (`src/components/RoundRecap.tsx`) in `Board`: one row per round with its number, the
question, the answer (green right, red wrong, muted neither) and the points. Nothing is left to reveal, so they go
straight from the last round to `score`, with no `loader` (Who Would Win keeps it: its score waits for the last votes). The recap hugs its content and never scrolls inside.
More than five rounds (Who Would Win has ten): `limit={5}` shows five, and "View all 10" opens the rest with a glide (owner, 2026-12-29).

A hidden game may keep `GameResult`, with a written reason in `scripts/game-result-allowlist.json`. A call that ends through another flow is
exempted with `// game-results: online-duel` on its line (TicTacToe's online duel).

```tsx
❌ onGameEnd?.(finalScore);                      // the answer vanishes behind a full-screen card
✅ onGameEnd?.(finalScore, { inPlace: true });   // answer stays; EndSequence → ScorePanel, no resize (Rule 6.2)
```

**Why:** the answer is the payoff; hiding it behind a score card throws it away.
**Check:** `npm run check:games` (run by `npm run lint`, so CI) fails on a visible game without
`{ inPlace: true }` and no allowlist entry, and on a stale allowlist entry.

### RULE 7.0 — Score above the buttons, always
`ScorePanel` is a column: the score line sits above Play again / Close game at every width, never
beside them and never reordered by wrapping.

**Why:** the player reads the result, then chooses an action.
**Check:** `scoreLine.getBoundingClientRect().bottom <= buttonRow.getBoundingClientRect().top` at 390 and 1100 px.

### RULE 7.5 — A rank up is one line under the points
`<RankUpLine />` (`src/components/RankUpLine.tsx`, shell-owned): a small star in the new rank's colour and "Rank up! You are
now a Sixth Man". It reads `pendingRankUp` from the store and sits directly under the points: in `ScorePanel`, in a game that
shows its `ScoreLine` at the top (Career Path), and under the headline of an online result. The award answers after the result
is on screen, so the line glides open and fades in then, and the buttons stay in view (Rule 4.9). It stays for that result and is
cleared by the next run or match. A streak bonus the game paid ("🔥 5 days in a row: +150 pts") is a second line in the same
slot, under the same rules. It is news, not a button, and never a window (UI_SHELL_CONSTRAINTS UI-38).

**Why:** a window over the result hides the points and the answers the player just earned.
**Check:** `GM-<game>-share` (`rank-up-line`): the line shows and no window is open.

### RULE 7.1 — The score line is the points alone; the answers carry the result
The score line shows the final points and nothing else (`160/200 pts`), in every game, win or loss (owner, 2026-12-30): never
words beside them ("Got it!", "Board cleared!"). `ScoreLine`/`ScorePanel` take no label. Colour each revealed answer (`var(--good)` got,
`var(--bad)` missed) and omit any "Found 3/5" tally. Only a friend's shared round names its two scores,
`You` and `Friend`, above each line. In-game feedback (Rule 6.0) is not the score line.

**Why:** the board already shows the result; repeating it competes with the reveal.
**Check:** `loss-label` and `end-colour` in ui-check; read the result copy for words or a count beside the points.

### RULE 7.2 — Never animate a reveal the player has already earned
The end-of-game stagger applies only to answers the player never got; solved items are already face
up and cost zero reveal time. Step 260 ms with a ~300 ms lead-in.

```js
✅ const toReveal = SLOTS.map(s => s.key).filter(k => !correctGuesses[k]);
   toReveal.forEach((key, i) => later(() => reveal(key), 300 + i * 260));
```

**Why:** the wait should scale with what the player missed, not with the size of the board.
**Check:** finish with everything solved — the score appears after the loader beat only.

---

## 8. Shared components

### RULE 8.1 — Reuse the shared components; never re-implement them
`GameFrame` (`Lives` for hearts), `Stage`, `Button`, `Chip`, `ProgressBar`, `AutoCompleteInput` (pass `maxResults` for
large pools), `EndSequence`, `ScorePanel` / `ScoreLine` / `ScoreActions`, `RankUpLine`, `RoundRecap`, `Spinner`,
`SubmitGuessPopup`, `CourtLoader` (full-stage loading only), `TeamCrest`, `SessionTimer`,
`AnimatedNumber`, `SwapText`, `motion/*`. Alias-aware answer matching: `src/utils/answerMatch.ts`. Messages
and placeholders: `src/constants/messages.ts`. Numbers print with `toLocaleString("en-US")`.

**Why:** a copy drifts from the shell the first time the original changes.
**Check:** search `docs/team/CODE_MAP.md` and `src/` before writing a component (reuse-first).

## 9. Scoring

### RULE 9.1 — Points add up, and time never adds points
`pointsPerCorrect × rounds` equals the `maxPoints` on the idle chip; when the levels pay differently, the best-paid level's
`points × rounds` does. Aim for about 20 points per
correct answer and 100–200 per session (a perfect game 100–200; the daily Wordle's 500 is the one jackpot). The backend caps each game at its `maxPoints` (`trivia/awarding.py GAME_MAX_POINTS`): change both together, with the `game-points` skill. Time is the multiplayer tiebreak only — it never adds points.
Build single-player first, but shape score and state so online and friend modes slot in without a
redesign (in multiplayer, show both players' running scores).

**Why:** the idle chip is a promise; the result must be able to reach it.
**Check:** `npm run check:game-points`.

## 10. Ads

### RULE 10.1 — Ads live only on the approved map, 150 px from every control
Ads are off until the owner switches them on (`NEXT_PUBLIC_ADS_ENABLED`); while off, `<AdSlot>` renders
nothing and costs zero pixels. The map below is the owner's decision (D9) and holds before and after the
switch. An ad is only ever `<AdSlot placement>` (`src/components/ads/AdSlot.tsx`), at one of the
`AD_PLACEMENTS` in `src/configurations/ads.ts`, and there is at most one per page:

| Page | Allowed | Mount |
|---|---|---|
| Home (`/`) | Between two sections | `landing`: after `#games-grid`, before the feedback band (`Landpage.tsx`) |
| Game (`/<game>`) | Below the end-of-game panel and below the how-to-play text | `game`: after `.game-layout`, still inside `<main>` (`MiniGame.tsx`) |

- **150 px.** The slot's box sits at least 150 px (`AD_MIN_CLEARANCE`) from every game control, link,
  navigation item, input and drop-down above and below it, measured in document flow at scroll 0. `AdSlot`
  owns that space as its own top and bottom margin, so a page never adds or trims it. The sticky nav
  follows the viewport and is judged by its flow position.
- **Never inside the game.** Not in a renderer, `<GameFrame>`, `.stage-col` / `.stage-shell`, the
  result panel (`EndSequence`, `ScorePanel`, `GameResult`), between rounds, a modal, the nav or the footer
  link rows.
- **Below the game.** The how-to-play text is the instructions modal (the stage title's info button), and
  the end-of-game panel ends in place inside the stage (Rule 7.3), so "below both" means below the whole
  `.game-layout`: the stage, the rail and the Multiplayer card. On a phone the slot comes after the game, never
  before it.
- **No pre-roll.** Nothing ad-related stands between opening a page and playing: no interstitial, no
  overlay, no wait.

A new placement is an owner decision: a row in the table above, an `AD_PLACEMENTS` entry, and this check
passing at every viewport.

```tsx
❌ <GameFrame.Action><AdSlot placement="game" /></GameFrame.Action>   // inside the shell, next to the controls
❌ <div style={{ marginTop: 24 }}><AdSlot placement="game" /></div>    // a page-set gap under the Multiplayer buttons
✅ </div>{/* .game-layout */}
   <AdSlot placement="game" />                                       // below the whole game; AdSlot owns the 150 px
```

**Why:** games are where accidental clicks happen; an ad near a game control, a link or a drop-down
breaks the AdSense placement policy and gets the site rejected or limited
(`docs/marketing/research/2026-12-07-analytics-growth-ads.md` section 5).
**Check:** with the flag on in a local run (never committed), at 360×640, 390×844 and desktop, on `/` and
on a game page (idle and after an in-place end), at scroll 0 both gaps are ≥ 150 and the last value is `true`:

```js
const ad = document.querySelector('aside[aria-label="Advertisement"]'), a = ad.getBoundingClientRect();
const clip = (el) => { let { top, bottom } = el.getBoundingClientRect();       // a list's scrolled-out items don't count
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
    if (getComputedStyle(p).overflowY !== 'visible') { const r = p.getBoundingClientRect(); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
  return { top, bottom }; };
let up = Infinity, down = Infinity;
for (const el of document.querySelectorAll('button, a, select, input, [role=button]')) {
  if (ad.contains(el) || getComputedStyle(el).position === 'fixed') continue;
  const r = clip(el); if (r.bottom <= r.top || !el.getClientRects().length) continue;
  if (r.bottom <= a.top) up = Math.min(up, a.top - r.bottom);
  else if (r.top >= a.bottom) down = Math.min(down, r.top - a.bottom);
  else up = down = -1;                                                          // beside or over the slot
}
[up, down, up >= 150 && down >= 150 && !ad.closest('.stage-col, .stage-shell, [role=dialog], nav, footer')]
```

With the flag off, `document.querySelectorAll('aside[aria-label="Advertisement"], ins.adsbygoogle').length === 0`.

---

## 11. Every size, every state, every game the same (owner, 2026-12-25)

His words: "no overlay, no section unshown, no breakage in pages. Perfect alignment", and "we must not have games that are
not consistent". The rules for pages are UI-30 to UI-37 in `docs/constraints/UI_SHELL_CONSTRAINTS.md`; they hold inside games too.

### RULE 11.1 — Every state holds at the five hand-over sizes
Idle, playing, after a right and a wrong answer, the end and Play again, at 320×568, 390×664, 844×390, 820×1180 and
1366×657. When there is not enough height the page grows and scrolls (Rule 1.2); a board never shrinks to fit.

**Why:** the boards were measured at 390×844 and on computers, and broke at the sizes in between and sideways.
**Check:** `node scripts/ui-check/look.mjs --at /<game> --url <running app>` prints no finding.

### RULE 11.2 — What the player needs next is on the screen
Play when the game opens; the board or question with the answer field and its button after Play, after Play again and when a match
starts; the message and the field after a wrong answer; the score at the end. Scroll only when it is not in view.

**Why:** on phones a match started with the game off screen, and Play again left the player at the bottom of the lineup.
**Check:** ui-check `out-of-view` in `GM-<game>-*` and `MP-LOOK-01`.

### RULE 11.3 — The same part is the same in every game
Title, status row, answer field (height, text size, hint from `PLACEHOLDER`, Rule 4.8), submit label and height, wrong-answer message, end buttons
(Rule 7.3), end screen. A board game is compared with Wordle. Use the shared part (Rule 8.1), never
a size of its own.

**Why:** one game with another button height or word reads as another product.
**Check:** `node scripts/ui-check/run.mjs --suite games --only GM-SAME-01 --vp phone-390,desktop-1366 --mode prod`. Approved
differences: `CONSISTENCY_EXCEPTIONS` in `scripts/ui-check/lib/consistency.mjs` (the owner decides).

### RULE 11.4 — The suggestion list helps and then leaves
It opens where there is room (above the field when the keyboard takes the space below), shows at least one whole
suggestion, never covers the submit button, and closes when the guess is submitted.

**Why:** with the keyboard open, eight games showed no suggestion at all, and the list stayed open over the result.
**Check:** ui-check `list-out-of-view`, `list-covers`, `list-stays-open` in `GM-<game>-look` at `--vp keyboard-390`;
`message-covered` and `list-next-round` in `GM-LIST-01`.

### RULE 11.5 — The answer is shown before anything else moves on
While the answer is on the screen the field and the submit button are disabled; they come back with the next round. A Wordle
key takes its colour only after the tile of that letter has turned, and its "Correct! +N" (screen readers) comes once the last tile has turned
(at once with reduced motion). A waiting line ("Counting votes…") sits on the centre
line of its card, like the text above it.

**Why:** a coloured key gives the word away before the tiles do, and a live field during the reveal takes a guess for a
round that is over.
**Check:** ui-check `live-during-reveal` (`GM-REVEAL-01`), `key-before-tile` (`GM-KEYS-01`), `off-centre` (`GM-COUNT-01`).

### RULE 11.6 — Two boards keep their shape at every size (owner, 2026-12-25)
- **Tic-Tac-Toe always has an x axis and a y axis:** column names on top, team names in a column on the left, a 4-column
  grid, solo, online and in the answer review. Team names never move above or inside their row. Both axes have one look
  (`var(--text)`, bold, 12 px; one whose widest word does not fit steps down, to 10 px at the least).
- **Wordle's keyboard is always below the tiles**, never beside them. The board has as many boxes a row as the word has
  letters (5 or 6), and one line above the tiles that is always there: `Clue after 3 misses`, the clue, then the player's
  full name at the end. It never adds or removes a row (Rule 6.2).

They give way in size only, never in layout. Tic-Tac-Toe on a phone: the board takes the card's side padding down to 3 or 4 px, the left
column is 21% of the screen (72 to 90 px), names and headings are 12 px and wrap between words (owner, 2027-01-01; down to 10 px only
where a word is wider than its box: "Timberwolves", "International" at 320 px), squares stay at least 44 px high and wide. Wordle on a phone held sideways: 36 px keys as wide as the frame, and tiles that take the height that is left (`Wordle.css`).

**Why:** "we should always have x axis an y axis", "keep keyboard below the container always".
**Check:** at 320×568, 390×664, 844×390 and 667×375: each `.ttt-crit--row` ends left of its squares and no word has two client
rects; `.wk` starts below `.wordle-board`, and at 844×390 and 667×375 `.gf-status` to `.wk` is on the screen at once.

---

## Accepted deviations

Deliberate and reviewed — do not "fix" these. A game may break a rule only with a row here.

| Game | Deviation | Rule | Reason | Date |
|---|---|---|---|---|
| Who Are Ya | the guess list is one line before the first guess, then glides one row taller per guess until it is full (`.waya-trail`, `growsPerTurn` in its ui-check adapter) | 6.2 | owner: no big empty space before an answer is given | 2026-12-31 |
| Starting Five | root `max-width: 720px` (`.gf:has(.s5-cards)`) | 0 | the five-card lineup wraps below ~720 px | ≤ 2026-10 |
| Contexto | at the end `.endseq` is 150 px, 156 px on touch, and the list gives up one row (`.is-short`) | 6.2 | two rows of buttons under the score | ≤ 2026-10 |
| Heatmap, Contexto, TicTacToe, Who Are Ya, Connections, Wordle, Starting Five, Fan Favorites | no progress bar | 5.0 | no linear progression, or the board, rows or lives already are the progress | ≤ 2026-10 |
| Connections, Heatmap, Contexto, Wordle, Who Are Ya, Career Path, TicTacToe, Bingo, SuperDraft, Imposter | no `ROUND n/total` label | 0 | these games have no rounds | ≤ 2026-10 |
| SuperDraft | correct copy is not `Correct! +N` | 6.0 | no per-answer points exist, so `+N` would be false | ≤ 2026-10 |
| Contexto | a miss has no message on screen: its row in the list shows the rank, screen readers hear it (`IN_LIST`), and Give up stays where it is | 6.0 | the rank is the clue the game is played on, and it stands in the list already (owner, 2027-01-01) | 2027-01-01 |
| Bingo | keeps `Dabbed!` | 6.0 | scoring is terminal-only; there is no per-dab constant | ≤ 2026-10 |
| Who Would Win | no per-matchup popup; points (more with the crowd than against, 0 for Skip) show in the Score slot and the split bar | 6.1 | there is no right answer to flash; the crowd split is the feedback | 2026-10 |
| Who Would Win | taller than a short phone; the page scrolls, the board never scrolls inside | 1.1 | two cards with their split cannot be squeezed further (Rule 1.2) | 2026-12-25 |
| TicTacToe | up to 480 px wide the board reaches 10 or 11 px into the card's side padding (`.gf .ttt-grid`) | 0, 4.5 | the left column and three squares need the width to keep every word whole (Rule 11.6) | 2026-12-25 |
| TicTacToe | the duel on a phone held sideways: field, arrow, clock and Steal on one line as wide as the board (`.ttt-act`), the field not on the centre line | 4.8 | all of it fits in 360 px of height | 2027-01-01 |
| TicTacToe | solo pays per cell by level, and a cleared board one cell extra (`TTT_POINTS`, `tttScore`); online pays the relay's fixed win / draw / loss (`TTT_ONLINE`) | 9.1 | a round total for a cleared board; owner-set per level | 2026-12-23 |
| Contexto | `pointsPerCorrect` is the cost per guess past the tenth, not a per-answer reward; solving never pays less than the floor | 9.1 | one open-ended solve; owner-set scale (`contextoScore` in `src/utils/gameScoring.ts`) | 2026-10-20 |
| Starting Five, Who Are Ya, TicTacToe, Contexto | a perfect game above the 100–200 aim (Tic-Tac-Toe on Hard only) | 9.1 | owner-set values, progression spec §1 "Amended 2026-10-18" | 2026-10-20 |
| Career Path | no `loader` beat (`input → score`); result line in `Status`, career/answer toggle in `Prompt`, actions alone in `Action` | 7.3 | the answer shows first at every end, found or not, and the toggle leads to the whole career (owner, 2027-01-01), so nothing is calculated; the owner's bound is that no button waits more than 400 ms; every slot keeps its play-time height (Rule 6.2) | 2026-10 |
| Heatmap | `.endseq` min-height 100 px (`.gf:has(.hm-controls)`); Give up on its own line under the input row | 6.2, 4.8 | its Give up + input row is taller than the default end slot; same pattern as Contexto | 2026-10 |
| NBA Grid | `.endseq` min-height 70 px, 127 px up to 480 px wide (`.gf:has(.ng-board)`) | 6.2 | its hint and input dock share one height; on phones the stage is as tall in play as at the end, so the page below it settles where it was | 2026-12-25 |
| SuperDraft | bespoke `.sd-result` panel | 8.1 | it has a Share action with no shared equivalent; it ends in place, so there is one end screen | ≤ 2026-10 |
| Imposter | custom explainer screen | 2.1 | multiplayer-only rules screen inside the room, not the shell idle | ≤ 2026-10 |
| Wordle, Contexto | `ScorePanel` with Next game instead of Play again | 7.3 | once per day solo: a replay POSTs `daily-play` and hits the 423 lock | 2026-10 |
| Wordle, TicTacToe, Heatmap, Who Would Win | `color: #fff` on brand/good fills | 0.1 | no white token exists; `ui.css` sets the same precedent | ≤ 2026-10 |
| All games showing teams | team colours from nbaTeamColors as badge fill, ring and name gradient (not tokens) | 0.1 | team identity is data; contrast is computed per theme/surface (teamBadge.ts, teamNameGradient.ts), ≥4.5:1 text, ≥3:1 ring | 2026-10 |

---

## Adding a game — the 4 touchpoints

1. Routing is automatic: `src/app/[game]/page.tsx` serves every `urlPath` in `games[]` (UI-2).
2. A `Game` entry in `src/utils/GameUtils.tsx` — `id`, `name`, `tag`, `description`, `intro`, `rules`,
   `instruction`, `loadingMessage`, `backgroundImage`, `urlPath`, `pointsPerCorrect`, `maxPoints`,
   `fetchData`, `handleError` (and `roundsLabel` if not 5 rounds).
3. In `src/Game Renderers/RenderGame.tsx`: a `preloadable(...)` line for the renderer (each game is its own
   chunk, never a static import), its id in the `RENDERERS` map, and a `case` — the renderer receives
   `{ gameInfo, onGameEnd, onPlayAgain, onClose }` and calls `onGameEnd` exactly once.
4. A server endpoint in `multiplayer_server/src/gameEndpoints.js` (only once multiplayer is wired).

Then classify it (Rule 4.1: `fill` or not), choose its end path (Rule 7.3), and run `npm run ui:audit`
and `npm run lint` before calling it done.
