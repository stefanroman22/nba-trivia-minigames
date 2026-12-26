---
id: "t-20261224-check-bug-gm-series-winner-perfect-mp"
title: "[check-bug] GM-series-winner-perfect, MP-RESULT-01: Series Winner adapter takes its expected points from the …"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:598531b78ae3 cb:GM-series-winner-perfect; cb:MP-RESULT-01; checker:ui run:20261224-1030"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-series-winner"
commit: "3e17d1f64eb8c778921d26a24f11bc2e30a90556"
model: "sonnet · medium"
createdAt: "2026-12-24T10:36:33.205Z"
updatedAt: "2026-12-26T10:11:42.693Z"
doneAt: "2026-12-26T10:11:42.693Z"
---
The UI check GM-series-winner-perfect, MP-RESULT-01 is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261224-1030 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

Series Winner single-player feedback copy (Rule 6.0), final score (7.0/9.1) and points logging (AUTH-6) on phone-390 and desktop-1366, and the host's/opponent's scores in MP-RESULT-01: a real regression in Series Winner scoring on main would be hidden behind this failure until dev is promoted.

## Current

scripts/ui-check/games/series-winner.mjs imports SERIES_POINTS and seriesDifficulty from '../../../src/utils/…' (the checker's own tree, dev since 07e413cc) and sums 10/20/40 per series. A --ref main run (run-meta ref main @ 8099a09b) plays main's PlayOffSeries, which pays GameUtils.tsx pointsPerCorrect 20 per pick, so it expects 'Correct! +40'/'+10', a final 130/140 and log-session score 130/140 while the app correctly shows '+20', 100 and logs 100 (main's app is self-consistent). MP-RESULT-01 expects 110 for the same reason.

## Expected

The expected points come from the app under test, like the game catalogue already does (lib/games-catalog.mjs reads appRepo()/src/utils/GameUtils.tsx): load gameScoring.ts / seriesDifficulty.ts from appRepo() when they exist, else fall back to the catalogue entry's pointsPerCorrect (20 on main). Then GM-series-winner-perfect passes on main and on dev.

## Files

- scripts/ui-check/games/series-winner.mjs:12 — imports SERIES_POINTS / seriesDifficulty from the harness tree, not appRepo()
- scripts/ui-check/games/series-winner.mjs:44 — pointsPerCorrect: null forces the per-level expectedScore even when the app pays a flat rate
- scripts/ui-check/lib/games-catalog.mjs:12 — the existing pattern: reads the app under test's GameUtils.tsx through appRepo()
- scripts/check-core/lib/stack.mjs:41 — appRepo() = UI_CHECK_REPO, the checkout run.mjs serves
- ../check-main/src/utils/GameUtils.tsx:109 — main's series-winner entry: pointsPerCorrect 20 (and the guide says 20 per correct prediction); main has no src/utils/seriesDifficulty.ts
- ../check-main/src/Game Renderers/PlayOffSeries.tsx:147 — main's feedback copy `Correct! +${pointsPerCorrect}`

## How to fix

- In games/series-winner.mjs replace the static imports with a dynamic import of path.join(appRepo(), 'src/utils/gameScoring.ts') and seriesDifficulty.ts when both files exist (await at module load or lazily in answer()).
- When they do not exist (an app before 07e413cc), set pointsPerCorrect from the catalogue entry (visibleGames() / GameUtils.tsx pointsPerCorrect) and return no per-turn points, so expectedScore falls back to rounds x pointsPerCorrect.
- Apply the same app-tree lookup in specs/multiplayer/results.spec.mjs (MP-RESULT-01 expected host score).
- Verify: node scripts/ui-check/run.mjs --only "GM-series-winner-perfect,MP-RESULT-01" --ref main and --ref dev both pass.

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-series-winner-perfect,MP-RESULT-01" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:598531b78ae3 = env|series-winner-points-from-harness-tree.
