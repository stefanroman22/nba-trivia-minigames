---
id: "t-20261213-check-bug-gm-wordle-daily-lock-gm"
title: "[check-bug] GM-wordle-daily-lock, GM-contexto-daily-lock: daily-lock check expects the old '<n> hours' idle n…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:24c1c32f05df cb:GM-wordle-daily-lock; cb:GM-contexto-daily-lock; checker:ui run:20261213-1419"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-wordle-daily"
commit: "c6aa97b6cbe2daf1a069a9a1b097844e2fac84ff"
model: "sonnet · medium"
createdAt: "2026-12-13T15:41:19.421Z"
updatedAt: "2026-12-14T01:17:13.773Z"
doneAt: "2026-12-14T01:17:13.773Z"
---
The UI check GM-wordle-daily-lock, GM-contexto-daily-lock is out of date with how the app now works (on purpose). Run 20261213-1419 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

The daily-lock scenario's countdown-copy assertion on /wordle and /contexto (phone-390, tablet-768, desktop-1366) fails every run; the rest of the lock check (disabled rail item, no Play) is reported in the same violation list and cannot be told apart.

## Current

checkLocked in games/wordle.mjs:130 and games/contexto.mjs:188 match /Next word|secret player available in (\d+ (minutes?|hours?)|any moment now)\./ and report the note as wrong.

## Expected

Accept the home-card format the app prints since d2a89b98 (2026-12-07): '5h 12m', '5h', '45m', or 'a moment' (formatDailyCountdown in src/utils/wordleDaily.ts:168, dailyCountdownDuration in src/utils/dailyCountdown.ts:6; unit-tested by scripts/test-daily-countdown.mjs).

## Files

- scripts/ui-check/games/wordle.mjs:130 — stale regex and message
- scripts/ui-check/games/contexto.mjs:188 — stale regex and message
- src/utils/dailyCountdown.ts:6 — the current format: Nh Nm / Nh / Nm
- src/utils/wordleDaily.ts:168 — formatDailyCountdown returns the duration or 'a moment'

## How to fix

- Change both regexes to /^\s*Next (word|secret player) available in (\d+h( \d+m)?|\d+m|a moment)\.\s*$/ (per game wording)
- Update the expected text in the problem message to '<n>h <n>m'
- Update the CHECKS.md GM-wordle/contexto daily-lock wording if it names 'hours'

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-wordle-daily-lock,GM-contexto-daily-lock" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:24c1c32f05df = spec|daily-countdown-format.
