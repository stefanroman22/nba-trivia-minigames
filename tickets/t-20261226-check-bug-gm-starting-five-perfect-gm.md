---
id: "t-20261226-check-bug-gm-starting-five-perfect-gm"
title: "[check-bug] GM-starting-five-perfect, GM-fan-favorites-perfect, GM-tictactoe-perfect, GM-contexto-perfect, GM…"
status: "To Do"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:f8774d78abac cb:GM-starting-five-perfect; cb:GM-fan-favorites-perfect; cb:GM-tictactoe-perfect; cb:GM-contexto-perfect; cb:GM-who-would-win-perfect; cb:GM-series-winner-perfect; cb:GM-guess-mvps-perfect; cb:GM-name-logo-perfect; checker:ui run:20261226-1009"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-26T10:27:32.793Z"
updatedAt: "2026-12-26T10:27:32.793Z"
doneAt: ""
---
The UI check GM-starting-five-perfect, GM-fan-favorites-perfect, GM-tictactoe-perfect, GM-contexto-perfect, GM-who-would-win-perfect, GM-series-winner-perfect, GM-guess-mvps-perfect, GM-name-logo-perfect is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261226-1009 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

On main this run did not verify Starting Five, Fan Favorites, Tic-Tac-Toe or Contexto past the first turn (feedback copy, stage resize, end in place, score, points logged, Play again, Close game), nor Who Would Win's end recap and the three allowlisted full-screen results.

## Current

The games suite runs from the dev checkout against the check-main app (run-meta ref main, head 8099a09b). game-driver.mjs reads scripts/game-result-allowlist.json from the checker tree (dev: {}), while main allowlists series-winner, name-logo and guess-mvps, so those three fail not-in-place + answer-hidden. The dev pagemap and adapters expect dev's redesigned games: Starting Five's single answer row and .gf-lives (main: per-card inputs, .s5-lives) and Fan Favorites' .gf-lives (main: .ff-lives) -> 'adapter: the next turn never became ready' plus a false out-of-view on `.playing-wrap .gf-inputrow input`; Who Would Win's .recap-row (main: .www-summary-row) -> '0 summary rows'; Tic-Tac-Toe / Contexto confirm `button[aria-label='Confirm guess']` (main: 'Confirm player' / 'Submit guess') -> a false list-covers, then helpers.mjs's fallback `confirm.click()` (no timeout) hangs until the 240 s test timeout.

## Expected

A ref-main run judges main's app with checks that match it: either run the games adapters, pagemap and game-result-allowlist.json from the checkout under test (run-meta.repo, check-main) or read at least the allowlist from run-meta.repo; and every adapter fallback click carries a timeout so a missing button is a clear error, not a 240 s hang.

## Files

- scripts/ui-check/lib/game-driver.mjs:17 — ALLOWLIST read from REPO_ROOT (the checker tree), not the app under test
- scripts/game-result-allowlist.json:1 — dev: {}; main (check-main) lists series-winner, name-logo, guess-mvps
- scripts/ui-check/pagemap/games.json:48 — tttConfirm / cxSubmit (line 45) expect aria-label 'Confirm guess'; main's TicTacToe.tsx:634 says 'Confirm player', Contexto.tsx:388 'Submit guess'
- scripts/ui-check/pagemap/games.json:33 — wwwSummaryRows .recap-row; main's WhoWouldWin.tsx:319 renders .www-summary-row
- scripts/ui-check/games/starting-five.mjs:109 — types into the one answer row (games.confirmGuess); main's StartingFive.tsx has per-card inputs and .s5-lives (line 298)
- scripts/ui-check/games/helpers.mjs:222 — fallback `await confirm.click()` has no timeout: a missing button hangs the test 240 s (notes rule 4)

## How to fix

- In run.mjs / game-driver.mjs, load scripts/game-result-allowlist.json from run-meta.repo (the app checkout) when it differs from the checker tree.
- For --ref main, run the games suite's adapters and pagemap from the check-main checkout (it has its own scripts/ui-check), or skip a game whose adapter declares a newer app shape with a coverage-gap reason instead of failing.
- helpers.mjs typeAndConfirm: give the Escape + `confirm.click()` fallback a timeout (e.g. 5000) and throw a named error when the button does not exist.

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-starting-five-perfect,GM-fan-favorites-perfect,GM-tictactoe-perfect,GM-contexto-perfect,GM-who-would-win-perfect,GM-series-winner-perfect,GM-guess-mvps-perfect,GM-name-logo-perfect" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:f8774d78abac = env|games-dev-adapters-vs-main-app.
