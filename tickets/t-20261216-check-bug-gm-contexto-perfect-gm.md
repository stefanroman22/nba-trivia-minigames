---
id: "t-20261216-check-bug-gm-contexto-perfect-gm"
title: "[check-bug] GM-contexto-perfect, GM-contexto-partial, GM-contexto-giveup, GM-contexto-daily-lock, GM-who-are-…"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:22ad6000e98e cb:GM-contexto-perfect; cb:GM-contexto-partial; cb:GM-contexto-giveup; cb:GM-contexto-daily-lock; cb:GM-who-are-ya-perfect; cb:GM-who-are-ya-partial; checker:ui run:20261216-0518"
needsOwner: false
paused: false
attempts: 0
branch: "team/check-bug-gm-contexto-perfect"
commit: "642379822219e7b8a5e1089ebf51268698952b0e"
model: "sonnet · medium"
createdAt: "2026-12-16T05:23:05.782Z"
updatedAt: "2026-12-23T12:35:06.681Z"
doneAt: "2026-12-23T12:35:06.681Z"
---
The UI check GM-contexto-perfect, GM-contexto-partial, GM-contexto-giveup, GM-contexto-daily-lock, GM-who-are-ya-perfect, GM-who-are-ya-partial is out of date with how the app now works (on purpose). Run 20261216-0518 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

Contexto perfect/partial/giveup/daily-lock outcomes on the days the secret shares a name with another player (the game's end screen, score, feedback and replay checks) were not verified at phone-390 and desktop-1366; Who Are Ya has the same latent failure when its mystery is a duplicate name.

## Current

contexto.mjs, who-are-ya.mjs (and tictactoe.mjs) lookupOf() keeps the FIRST player that claims a normalised name, so the secret 'Eddie Johnson' (the second of two Eddie Johnsons in the names list) never resolves to the secret's person_id and the adapter throws 'no text resolves to the secret (Eddie Johnson)'. GM-contexto-perfect failed on phone-390 and desktop-1366 in run 20261216-0518 (daily secret).

## Expected

The adapter mirrors src/utils/questions.ts: collect every id a name means (exact full name or alias wins, else the suffix-less match), then prefer the round's target via pickGuessId(ids, targetId). The secret/mystery is typed whenever the target is among the ids; a miss is picked only from names whose ids list is [that id] or whose pickGuessId (without target) is that id.

## Files

- scripts/ui-check/games/contexto.mjs:32 — lookupOf() is first-claim-wins and line 116 requires toId(c) === secret.person_id
- scripts/ui-check/games/who-are-ya.mjs:72 — same lookupOf(); line 145 throws the same error for a duplicate-name mystery
- scripts/ui-check/games/tictactoe.mjs:26 — same lookupOf() (valid-player matching can lose a duplicate-name player)
- src/utils/questions.ts:239 — resolveIds + pickGuessId(ids, targetId): the app deliberately resolves a duplicate name to the target (commit a96c28fa, 'accept every correct answer')

## How to fix

- In games/helpers.mjs add lookupIds(names) mirroring buildNameLookup.resolveIds (exact map, then loose map without suffix) and pickGuessId(ids, targetId, accept).
- contexto.mjs / who-are-ya.mjs: type secret.full_name (or an alias) when pickGuessId(resolveIds(text), secret.person_id) === secret.person_id; for misses keep requiring resolveIds(name) to contain only that id.
- tictactoe.mjs: use the same helper for the cell matching.
- Re-run GM-contexto-* with --vp phone-390,desktop-1366 on a day whose secret is a duplicate name, or probe with a stubbed names list.

## Acceptance

- `node scripts/ui-check/run.mjs --only "GM-contexto-perfect,GM-contexto-partial,GM-contexto-giveup,GM-contexto-daily-lock,GM-who-are-ya-perfect,GM-who-are-ya-partial" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:22ad6000e98e = spec|games-adapter-name-lookup-first-claim.
