---
id: "t-20261208-check-bug-gm-who-are-ya-perfect-who-are"
title: "[check-bug] GM-who-are-ya-perfect: Who Are Ya end check flags the documented silhouette of a player with no f…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:97688a29bf3c cb:GM-who-are-ya-perfect; checker:ui run:20261208-0052"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-who-are-ya"
commit: "a9d7e5f92eaae401f682e0c7d856d4c878c61105"
model: "sonnet · medium"
createdAt: "2026-12-08T00:57:53.092Z"
updatedAt: "2026-12-09T01:58:10.101Z"
doneAt: "2026-12-09T01:58:10.101Z"
---
The UI check GM-who-are-ya-perfect is out of date with how the app now works (on purpose). Run 20261208-0052 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

The blur/sharp-at-end check of Who Are Ya is not performed for the run's phone-390 play, and the check fails at random whenever the 5-in-N random mystery has no photo, hiding real regressions behind noise.

## Current

photoEndProblem (scripts/ui-check/games/who-are-ya.mjs) accepts the silhouette at the end only when ctx.failedRequests holds a connection-level error on the mystery's headshot; otherwise it reports answer-hidden 'headshot is missing from the photo map'. Run 20261208-0052 phone-390: mystery Howard Komives (person_id 77297) is in the `none` list of public/photos/player-photos.json, so PlayerPhoto shows the orange silhouette from the first frame, no request is ever made, and the check fails. Desktop passed only because its random mystery had a photo.

## Expected

A mystery whose person_id is in player-photos.json `none` (or in neither nba nor commons) legitimately shows .waya-silhouette--none (src/utils/playerPhotos.ts header, /credits copy, `npm run check:photos`): accept the silhouette for it, skip the blur check, push the same note metric (reason: no free photo), and keep answer-hidden for a mystery that does have an nba/commons entry.

## Files

- scripts/ui-check/games/who-are-ya.mjs:45 — photoEndProblem only knows the runner-network excuse, not the documented no-photo silhouette
- src/utils/playerPhotos.ts:129 — photoSource returns null for ids in `none` or absent from the map: the silhouette is by design

## How to fix

- In who-are-ya.mjs read /photos/player-photos.json (fetch from the stack web port or the captured response) once into ctx and pass a `noPhoto` boolean (person_id in none, or not in nba and not in commons) to photoEndProblem.
- In photoEndProblem return null when silhouette && noPhoto, and make endReveal push a note metric 'who-are-ya mystery has no free photo (silhouette accepted, blur not checked)'.
- Add a ST-WAYA-PHOTO selftest case: silhouette + noPhoto passes, silhouette + photo in nba map still reports answer-hidden.

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-who-are-ya-perfect" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:97688a29bf3c = spec|waya-silhouette-none-list.
