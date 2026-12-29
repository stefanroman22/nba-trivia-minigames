# Design — Small follow-ups from the 2026-12-07 review (batch)

Card `t-20261207-small-follow-ups-from-the-2026-12-07` · slug `small-follow-ups-from-the` · tier hard · 2026-12-25
Brief: `.team/run/small-follow-ups-from-the/brief.md`. Owner answer (2026-12-22): "Yes apply for all games".

## 1. Decision summary

Engine: mixed (opus for the throttle and the Starting Five handler, sonnet for the rest).

- **Guest daily-play throttle.** `WordlePlayRateThrottle` (and `ContextoPlayRateThrottle`, which inherits it) checks a
  guest who sends a device id against two counters inside one `allow_request`: first a per-IP ceiling of
  **120/hour per game**, then, only if the ceiling let it through, the device's own bucket at the existing
  **20/hour**. A guest without a device id stays on today's IP bucket (20/hour); a signed-in player stays on the
  account bucket (20/hour). One class, not two stacked classes, so a request the ceiling refuses never creates a
  device counter.
- **Repeat guess.** "What counts as the same guess" lives in one new pure module, `src/utils/repeatGuess.ts`
  (three one-line functions, one per game). Starting Five's ordered verdict (new starter, already found, already
  tried, wrong) is a new pure function `judgeGuess` in `src/utils/startingFive.ts`, because only that game has an
  order that can go wrong. Both are pinned in `scripts/test-answer-accept.mjs`. Wordle and NBA Grid each get one
  early return in the renderer.
- The other items (copy, `multiplayer` prop, Who Are Ya util, single popup timer) follow the brief as written.
- The card is held on `review/small-follow-ups-from-the` for the owner (throttle files are an owner-only surface).
  No step pushes, promotes or adds an `Owner-Review` trailer.

## 2. Interfaces

### Backend (`backend/backend/throttles.py`, `backend/backend/settings.py`)

```python
def _guest_device_ident(request) -> str | None
```
`None` when `request.user.is_authenticated`, when no device id is sent, or when reading it raises (a body that is
not a JSON object). Otherwise `hashlib.sha256(device_id.encode("utf-8")).hexdigest()[:32]`, where `device_id` comes
from `trivia.wordle_daily.resolve_device_id(request)` (imported inside the function, like `_refresh_token_user_id`
does), so the bucket is named by exactly the id the once-per-day gate uses (same field, same 64-character cut).
Hashed because the id is client-chosen text: the cache key stays fixed-length and free of odd characters.

```python
class _GuestIpCeiling(SimpleRateThrottle):   # not applied to a view on its own
    def __init__(self, scope): self.scope = scope; super().__init__()
    def get_cache_key(self, request, view)   # cache_format % {"scope": self.scope, "ident": self.get_ident(request)}
```

`WordlePlayRateThrottle(UserRateThrottle)`, `scope = "wordle-play"` (unchanged), overrides:
- `allow_request(request, view)`: `device = _guest_device_ident(request)`. `None` → `super().allow_request` (account
  or IP key, as today). Else `ceiling = _GuestIpCeiling(f"{self.scope}-guest-ip")`; if `ceiling.allow_request` is
  false, remember it and return `False` **without** calling `super()`; else return `super().allow_request`.
- `get_cache_key(request, view)`: for a guest with a device id,
  `self.cache_format % {"scope": self.scope, "ident": f"device-{device}"}`; else `super()`.
- `wait()`: the ceiling's `wait()` when the ceiling refused, else `super().wait()`.

`ContextoPlayRateThrottle` is untouched: `scope = "contexto-play"` gives it the ceiling scope
`contexto-play-guest-ip` by inheritance.

Rates in `settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]`:

| Scope | Rate | Keyed by | New? |
|---|---|---|---|
| `wordle-play` | `20/hour` | account; guest device (hashed); guest IP when no device id | unchanged value |
| `contexto-play` | `20/hour` | same | unchanged value |
| `wordle-play-guest-ip` | `120/hour` | IP, guests with a device id only | new |
| `contexto-play-guest-ip` | `120/hour` | IP, guests with a device id only | new |

Why these values. A device needs one play a day per game, so 20/hour per device is already far above real use and
is left alone (no behaviour change for accounts). 120/hour per address lets 120 different guest devices start the
same daily game from one address inside an hour (four classes of 30; 2,880 a day), six times today's shared 20.
What one address can do at most: 120 + 20 play rows an hour per game (3,360 a day per game, deleted by the daily
prune) and 120 new device counters an hour per game, each expiring after an hour. A ceiling per game, not one
shared by both, keeps the existing rule that one daily game never eats the other's allowance.

No env var, no new endpoint, no model or migration, no client change (the client already sends `device_id`).

### Frontend

`src/utils/repeatGuess.ts` (new, pure, imports only `nameKey` from `./answerMatch`):
```ts
/** A typed player name as it is remembered: nameKey (case, accents, punctuation, spaces ignored). Exact key only,
 *  no suffix forgiveness: "Tim Hardaway" and "Tim Hardaway Jr." stay two players. */
export const guessKey = (typed: string): string
/** NBA Grid: one player on one cell. `cell` is the renderer's cellKey(r, c). */
export const cellGuessKey = (cell: string, playerName: string): string   // `${cell}|${nameKey(playerName)}`
/** Wordle: `word` is already one of the submitted rows (case ignored; null rows skipped). */
export const wordTried = (word: string, rows: ReadonlyArray<string | null>): boolean
```

`src/utils/startingFive.ts` (added):
```ts
export type GuessVerdict =
  | { kind: "correct"; slot: string; name: string }
  | { kind: "found-again"; name: string }
  | { kind: "repeat" }
  | { kind: "wrong"; key: string };          // key = guessKey(typed); the renderer adds it to the tried set
export function judgeGuess(
  starting5: StartingFivePlayer[], posKey: string, typed: string,
  found: Record<string, string>, tried: ReadonlySet<string>,
  knownKeys?: ReadonlySet<string> | null,
): GuessVerdict
```
Order, fixed: `placeGuess` (→ `correct`), then `foundAgain` (→ `found-again`), then `tried.has(guessKey(typed))`
(→ `repeat`), else `wrong`. `placeGuess` and `foundAgain` keep their signatures.

`src/utils/whoAreYa.ts` (new, no React): moved unchanged from `WhoAreYa.tsx`: `WayaPlayer`, `ChipState`, `ChipVal`,
`FeedbackRow`, `buildFeedback(guess: WayaPlayer, mystery: WayaPlayer): FeedbackRow` and the helpers only it uses
(`currentTeam`, `posFamily`, `familiesOverlap`, `ageOf`, `numChip`, `THIS_YEAR`). `WhoAreYa.tsx` keeps
`export type { ChipState, ChipVal, FeedbackRow } from "../utils/whoAreYa"` so `src/types/review.ts`,
`src/components/review/BoardReviews.tsx` and the admin files need no edit.

Props: `ContextoProps` gains `multiplayer?: boolean`. `WhoAreYaProps.multiplayer` exists and is now read. In both,
solo is `!multiplayer`.

Copy: unknown name is `Not in our player pool` everywhere; a repeat is `Already tried` in `var(--muted)`.

## 3. File plan

Backend
- `backend/backend/throttles.py` — `_guest_device_ident`, `_GuestIpCeiling`, the three overrides; docstrings.
- `backend/backend/settings.py` — two new rates and their comment.
- `backend/trivia/tests/test_daily_gate.py` — new class `DailyPlayThrottleTests`.

Frontend
- `src/utils/repeatGuess.ts` — new.
- `src/utils/startingFive.ts` — `GuessVerdict`, `judgeGuess`.
- `src/utils/whoAreYa.ts` — new (moved code).
- `src/Game Renderers/StartingFive.tsx` — `judgeGuess`, tried set, one popup timer.
- `src/Game Renderers/Wordle.tsx` — repeat return, one feedback timer.
- `src/Game Renderers/NbaGrid.tsx` — repeat return, copy.
- `src/Game Renderers/TicTacToe.tsx`, `src/Game Renderers/HeatmapGame.tsx` — copy only.
- `src/Game Renderers/WhoAreYa.tsx`, `src/Game Renderers/Contexto.tsx` — `multiplayer`; Who Are Ya imports the util.
- `src/Game Renderers/RenderGame.tsx` — `multiplayer={multiplayer}` on both.
- `scripts/test-answer-accept.mjs` — new tests. `scripts/test-who-are-ya.mjs` — new. `package.json` — one script,
  `test:who-are-ya`.
- `scripts/ui-check/games/tictactoe.mjs`, `scripts/ui-check/notes/games.md` (line 324) — the copy string.
- `docs/team/CODE_MAP.md` — two new entries, one edited.

Not touched: `backend/trivia/wordle_daily.py`, `backend/trivia/views.py`, `src/utils/wordleDaily.ts`,
`multiplayer_server/`, any CSS, any motion value, `scripts/team/`.

## 4. Risks

1. **Rotating device ids.** The id is client-chosen. Prevented by the ceiling being checked first and the device
   counter being written only after it passes: from one address at most 120 requests an hour per game reach the
   view with a device id, and at most 120 device counters an hour per game are created. A test asserts the
   refused request left no device counter.
2. **Stacking two throttle classes would not do this.** As I remember DRF's `APIView.check_throttles`, it calls
   `allow_request` on every class and does not stop at the first refusal, so a second class would write a device
   counter for a request the ceiling refused. Django and DRF are not installed in the design session, so this was
   not read from the installed source. Step 1 reads it first; the one-class design is correct either way.
3. **Cache size on the database tier (existing weakness, made no worse than 240 keys an hour per address).**
   `settings.py` gives `DatabaseCache` no `MAX_ENTRIES`, so Django's default of 300 applies, and, as I remember
   `DatabaseCache._cull`, when the table is over the limit it deletes the lowest keys in key order, which puts
   `throttle_auth-login_*` first. Not verified here for the same reason; whether production runs on Redis
   (`REDIS_URL`) or on this tier was not checked (the deployed backend is not reachable). This is why the ceiling
   is 120 and not 300 or 600. Sizing the cache is a settings change outside this card: report it in `assumed`.
4. **A device hammering the endpoint uses up its address's ceiling** (each request the ceiling lets through counts,
   also when the device bucket then refuses it). Today 20 requests lock out everyone behind the address; after
   this it takes 120. Accepted: stopping it needs a read-only look at the device bucket before the ceiling, and it
   would only protect against a client that loops by accident, which this client does not do.
5. **A false "Already tried" would swallow a legitimate guess for the rest of the game.** Prevented by the exact
   `nameKey` (no suffix forgiveness) and, in Starting Five, by checking for a match before the tried set: a name
   typed before the names list loaded ("Bobby Portis" for "Bobby Portis Jr.") is wrong then and right later, and
   must score. A node test pins that case.
6. **Solo and online told apart by `multiplayer` instead of `onClose`.** If a caller passes `onClose` online or
   omits it solo, a finished solo game could lose its points or a gone online round could be submitted. Step 10
   checks both callers of `renderGame` before changing anything and stops if they differ.
7. **Popup timing is an owner-only surface.** No duration changes: 1500 ms in Starting Five, 1400 ms in NBA Grid.
   Wordle's new `Already tried` uses 1500 ms, the value of the other games.
8. **QA gate (RETRO 2026-12-24).** Seven renderers and `RenderGame.tsx` are touched; `qa.mjs` cuts each ui-audit
   pass at 240 s and its route smoke visited hidden games, which answer 404 by design. NBA Grid is hidden. Whether
   `qa.mjs` skips hidden games now was not checked. A `/nba-grid` 404 or a ui-audit time-out at gate 2 is that
   known signature, not a fault in this diff; the QA list below is kept to three flows for the same reason.
9. **UI-check adapters.** `starting-five.mjs`, `wordle.mjs` and `nba-grid.mjs` never repeat a wrong guess (read
   2026-12-25), so they need no change. Only `tictactoe.mjs` asserts a string this card changes.

## 5. Test plan

Gate 1 (unchanged commands): `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm run build`,
`DATABASE_URL="" python manage.py check && python manage.py test users trivia`.

Gate 1 does not run the `scripts/test-*.mjs` files, so the engine runs these once at the end and reports each:
`npm run test:answer-accept`, `npm run test:who-are-ya`, and
`node scripts/ui-check/run.mjs --only "GM-starting-five-*,GM-wordle-*,GM-tictactoe-*,GM-who-are-ya-*,GM-contexto-*" --vp all --mode dev`
(not verified if the app cannot run in the session).

New backend tests, `DailyPlayThrottleTests` in `backend/trivia/tests/test_daily_gate.py`. Rates are patched small
with `mock.patch.dict(WordlePlayRateThrottle.THROTTLE_RATES, {...})` (the pattern in
`backend/users/test_site_review_fixes.py:149`); "refused" means status 429, "let through" means any other status
(a second play of one device is 423, which is the gate, not the throttle):
- `test_two_guest_devices_behind_one_ip_have_separate_buckets` — device rate 2, ceiling 10: device A's third
  request is 429, device B's first is not.
- `test_a_guest_without_a_device_id_is_keyed_by_ip` — rate 2: the third request with no `device_id` from one
  `REMOTE_ADDR` is 429; the same request from another address is not.
- `test_rotating_device_ids_from_one_ip_stops_at_the_ceiling` — ceiling 3: ids d1 to d3 pass, d4 is 429, and the
  cache holds no `wordle-play` counter for d4; a new id from another address passes.
- `test_a_signed_in_player_is_keyed_by_account` — rate 2, ceiling 1: one account from two addresses with two
  device ids is 429 on its third request, and its first two are not stopped by the ceiling of 1.
- `test_contexto_has_its_own_ceiling` — wordle ceiling reached; a Contexto play from the same address passes.
- `test_a_body_that_is_not_an_object_is_keyed_by_ip` — a JSON list body does not raise in the throttle.
- `test_the_rates` — `settings` holds the four rates of section 2, and each ceiling is above its device rate.

New node tests in `scripts/test-answer-accept.mjs`:
- `judgeGuess`: a wrong name is `wrong` with its key; with that key in `tried`, the same name is `repeat` on the
  same card and on another card, also typed in another case and without accents ("Nikola Jokić" / "nikola jokic");
  a different wrong player is `wrong`; a found starter is `found-again` even when his key is in `tried`; an unfound
  starter is `correct` even when his key is in `tried` (the names-list case of risk 5); "Tim Hardaway" in `tried`
  does not make "Tim Hardaway Jr." a repeat.
- `cellGuessKey`: same player and cell give the same key; another cell gives another key; case and accents ignored.
- `wordTried`: a submitted word is tried, case ignored; an unsubmitted word and an all-null board are not.

New `scripts/test-who-are-ya.mjs`: `buildFeedback` with `guess.position = null`, and with
`mystery.position = null`, gives `pos.state === "na"`, and `pos.text === "—"` for the null guess; equal positions
give `"hit"`; "G" against "G-F" gives `"close"`; unrelated positions give `"miss"`.

Gate 2 QA assertions (copied into the brief):
```json
[
  { "flow": "Open /starting-five at 390x844 and press Play. On the first card type 'George Mikan' and confirm: the popup reads 'Not in this lineup' and .s5-lives has aria-label '2 lives left'. Within one second type 'george mikan' on the same card and confirm: the popup reads 'Already tried', and it is still visible 1200 ms after that confirm. Then type 'George Mikan' on another card and confirm: the popup reads 'Already tried' and .s5-lives still has aria-label '2 lives left'." },
  { "flow": "Open /wordle at 390x844 and press Play. Type ZZZZZ and press Enter: one row of .wordle-board is filled and graded. Type ZZZZZ and press Enter again: the popup reads 'Already tried', still exactly one row holds letters, and the next row is empty. Reload the page, resume the daily run, type ZZZZZ and press Enter: 'Already tried' again and still one filled row. If ZZZZZ is today's answer use QQQQQ." },
  { "flow": "Open /heatmap at 390x844 and press Play. Type 'Zzqx Notaplayer' and submit: the popup reads 'Not in our player pool'. Open /tictactoe, press Play, pick a cell, type 'Zzqx Notaplayer' and submit: the popup reads 'Not in our player pool'." }
]
```

## Implementation plan

1. `[opus]` `backend` — `backend/backend/throttles.py`. First read `APIView.check_throttles` and
   `SimpleRateThrottle.allow_request` in the installed `rest_framework`, and `DatabaseCache._cull` in the
   installed Django, and put in `assumed` whether risks 2 and 3 are as described. Then add `_guest_device_ident`,
   `_GuestIpCeiling` and the three overrides of section 2, and rewrite the `WordlePlayRateThrottle` docstring to
   say who is keyed by what and why the ceiling is checked first. Do not add a second class to
   `@throttle_classes` in `trivia/views.py`. Done: the class reads as section 2; `views.py` and `wordle_daily.py`
   have no diff.
2. `[sonnet]` `backend` — `backend/backend/settings.py`. Add `"wordle-play-guest-ip": "120/hour"` and
   `"contexto-play-guest-ip": "120/hour"` under the two existing daily-play rates, with a comment giving the
   reasoning of section 2 in two lines. Leave `wordle-play` and `contexto-play` at `20/hour` and `CACHES` as it is.
   Done: four daily-play rates, no other line of the file changed.
3. `[sonnet]` `backend` — `backend/trivia/tests/test_daily_gate.py`. Add `DailyPlayThrottleTests` with the seven
   tests of section 5, reusing the file's `cache.clear()` set-up and its `cet_today` patch. Done:
   `cd backend && DATABASE_URL="" python manage.py test trivia.tests.test_daily_gate` passes (run once; a throttle
   cannot be verified by reading).
4. `[sonnet]` `frontend` — `src/utils/repeatGuess.ts` (new), `src/utils/startingFive.ts`,
   `scripts/test-answer-accept.mjs`. Add the three functions and `judgeGuess` exactly as in section 2, and the node
   tests of section 5. Done: `npm run test:answer-accept` passes.
5. `[opus]` `frontend` — `src/Game Renderers/StartingFive.tsx`.
   a. Add `triedRef = useRef<Set<string>>(new Set())`, emptied in the `[gameInfo]` effect.
   b. `handleGuessSubmit` calls `judgeGuess(currentGame.starting_5, posKey, playerName, correctGuesses,
      triedRef.current, knownKeys)` and branches on `kind`. `found-again`: as today ("Already found"). `repeat`:
      popup `Already tried` in `var(--muted)`, clear that card's input, return before `guessLog.add`, no life.
      `wrong`: `triedRef.current.add(verdict.key)`, then today's wrong path. `correct`: today's match path.
   c. One popup timer, the `popTimerRef` and `flashPopup(text, color)` pattern of `CareerPath.tsx` lines 162 to
      169: every `later(() => setShowPointsAnimation(false), 1500)` becomes part of `flashPopup`; the timer is
      cleared on unmount and in the `[gameInfo]` effect. The reveal and end-of-game steps stay on `timersRef` and
      `later`, with their delays unchanged; the last-life miss still shows no popup (Rule 6.3).
   Done: `grep -c "setShowPointsAnimation(false), 1500" "src/Game Renderers/StartingFive.tsx"` is 1; the first
   QA flow of section 5 holds when played by hand.
6. `[sonnet]` `frontend` — `src/Game Renderers/Wordle.tsx`. In `submitGuess`, after the length check and before
   `nextGuesses` is built: `if (wordTried(currentGuess, guesses))` → show `Already tried` in `var(--muted)`, clear
   the typed letters (`setCurrentGuess('')`), return. Nothing else runs: no row, no `guessLog.add`, no
   `updateDailyGuesses`. The message hides after 1500 ms through one `feedbackTimerRef`; that timer is cleared
   whenever feedback is set again (so it cannot hide `Correct! +N`), in `endGame`, and on unmount. Solo, online and
   a resumed daily run all pass through this one check, because `guesses` already holds the restored rows. Done:
   the second QA flow of section 5 holds.
7. `[sonnet]` `frontend` — `src/Game Renderers/NbaGrid.tsx`. Add `triedRef` (a `Set<string>`), emptied where
   `usedNamesRef` is reset. In `submitGuess`, after the `usedNamesRef` check and before `ok` is computed:
   `if (triedRef.current.has(cellGuessKey(key, matched.full_name)))` → `flash("Already tried", "var(--muted)")`,
   return. In the wrong branch add that key before `setGuessesLeft`. Change `No player by that name` to
   `Not in our player pool`. `Already used on this grid` stays. Done: read the function; a repeat reaches neither
   `guessLogRef.current.push` nor `setGuessesLeft`.
8. `[sonnet]` `frontend` — copy. `src/Game Renderers/TicTacToe.tsx` (lines 347 and 412) and
   `src/Game Renderers/HeatmapGame.tsx` (line 194, colour unchanged) say `Not in our player pool`; every
   `Not in our player index` in `scripts/ui-check/games/tictactoe.mjs` (comments and assertions) and in
   `scripts/ui-check/notes/games.md` line 324 becomes `Not in our player pool`. Done:
   `grep -rnE "Not in our player index|No player by that name|Not an NBA player we know" src scripts/ui-check`
   returns nothing.
9. `[sonnet]` `frontend` — `src/utils/whoAreYa.ts` (new), `src/Game Renderers/WhoAreYa.tsx`,
   `scripts/test-who-are-ya.mjs` (new), `package.json`. Move the code of section 2 without changing it, import it
   back into `WhoAreYa.tsx`, keep the type re-export, add the test (same loader header as
   `scripts/test-answer-accept.mjs`) and the script `"test:who-are-ya": "node --experimental-strip-types
   scripts/test-who-are-ya.mjs"`. Done: `npm run test:who-are-ya` passes; `src/utils/whoAreYa.ts` imports nothing
   from React and no `.tsx` file.
10. `[sonnet]` `frontend` — `src/Game Renderers/RenderGame.tsx`, `WhoAreYa.tsx`, `Contexto.tsx`. First read the two
    callers of `renderGame` and confirm `multiplayer` is truthy exactly where `onClose` is not passed. If that does
    not hold for one of the two games, leave that game on `onClose`, say so in `assumed`, and go on. Otherwise pass
    `multiplayer={multiplayer}` to both, add `multiplayer?: boolean` to `ContextoProps`, destructure it in both
    components, and replace each use of `onClose` as a solo test with `!multiplayer`: `WhoAreYa.tsx` line 261
    (`pendingEndRef`) and line 401 (`onShare`), `Contexto.tsx` line 246, and any other that
    `grep -n "onClose" ` shows in the two files. `onClose` handed on to `ScorePanel` stays. Done: both elements in
    `RenderGame.tsx` carry `multiplayer={multiplayer}`; no `onClose ?` or `&& onClose` is left in the two files.
11. `[sonnet]` `frontend` — `docs/team/CODE_MAP.md` and the report. Add entries for `src/utils/repeatGuess.ts` and
    `src/utils/whoAreYa.ts` in the format of the `startingFive.ts` line, and name `judgeGuess` in that line. Run
    the three commands of section 5 once and report each result. Write `build-report.json`; `assumed` names: C-18
    struck out by the owner's decision; the Starting Five lives role already in place; the `DatabaseCache`
    `MAX_ENTRIES` default as a follow-up; the outcome of step 1's source check; the card is to be held for the
    owner because of the throttle files.

## Self-review

- Coverage: Starting Five repeat (4, 5) · Wordle repeat incl. online and resume (6) · NBA Grid repeat (4, 7) ·
  C-17 (1 to 3) · copy in Tic-Tac-Toe, NBA Grid, Heatmap and the checker (7, 8) · `multiplayer` prop (10) ·
  Who Are Ya util and null-position test (9) · single popup timer (5c) · C-18 and the lives role struck out (11).
- Picked where the card reads two ways: a Wordle repeat clears the typed letters (as every other game clears its
  input on a repeat, and it makes "one row is filled" exact); a repeat in Starting Five counts across cards; an
  empty key (punctuation only) is treated like any other wrong entry, as today.
- Scope: no retrofit of the four games that already handle repeats inline, no cache sizing, no client change for
  the 429 a refused guest gets (unchanged path), no constraint-doc edit.
