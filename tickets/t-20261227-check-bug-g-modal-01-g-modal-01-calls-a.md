---
id: "t-20261227-check-bug-g-modal-01-g-modal-01-calls-a"
title: "[check-bug] G-MODAL-01: G-MODAL-01 calls a real modal fade a snap when the runner draws too few frames"
status: "To Do"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:13e6bb458d76 cb:G-MODAL-01; checker:ui run:20261227-0700"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-27T09:01:24.414Z"
updatedAt: "2026-12-27T09:01:24.414Z"
doneAt: ""
---
The UI check G-MODAL-01 is broken by its environment (the check stack, its data or the runner), not by the app. Run 20261227-0700 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

Whether the modal entrances and exits that failed (on / and /series-winner) animate at desktop-1920. The other parts of the overlay contract ran in the same test and reported nothing.

## Current

The check needs one frame with panel opacity between 0.03 and 0.97. The runner has no GPU, so the full-screen backdrop blur at desktop-1920 leaves gaps of 91-147 ms between frames. The fade (0.28 s, fast start) then passes between two frames: 4 of the 20 open/close steps failed in this run. Twelve open/close cycles repeated alone all passed, most with only 1-2 such frames; with backdrop-filter off, 4 cycles gave 5-7.

## Expected

The check tells an animated modal from an instant one even when frames drop, and still fails on an instant mount or unmount.

## Files

- scripts/ui-check/specs/guest/modals.spec.mjs:36 — entrance: fails when intermediate < 1
- scripts/ui-check/specs/guest/modals.spec.mjs:66 — exit: fails when intermediate < 1
- scripts/ui-check/lib/guest.mjs:138 — fadeSummary counts only opacity 0.03-0.97
- src/components/ui/Modal.tsx:69 — the panel does have an enter and exit fade (initial / animate / exit, 0.28 s)
- src/styles/Modal.css:12 — backdrop-filter: blur(3px) over the whole viewport is what slows the frames

## How to fix

- In modals.spec.mjs turn backdrop-filter off with an injected style after each audit.goto, so frames are frequent enough to sample the fade (measured: 5-7 part-way frames instead of 1-3)
- Keep the intermediate < 1 rule, so an instant mount or unmount still fails
- Run G-MODAL-01 on desktop-1920 several times with 4 workers to confirm it holds

## Acceptance

- `node scripts/ui-check/run.mjs --only "G-MODAL-01" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:13e6bb458d76 = env|modal-fade-software-render.
