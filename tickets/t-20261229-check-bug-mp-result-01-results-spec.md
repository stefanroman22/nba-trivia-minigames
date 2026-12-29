---
id: "t-20261229-check-bug-mp-result-01-results-spec"
title: "[check-bug] MP-RESULT-01: results spec from dev expects \"Play a series\", main still shows \"Change game\" and t…"
status: "To Do"
priority: "P1"
category: "pipeline"
difficulty: "standard"
target: "dev"
source: "check-bug fp:07b6e2e74eec cb:MP-RESULT-01; checker:ui run:20261229-1109"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-29T11:42:56.521Z"
updatedAt: "2026-12-29T11:42:56.521Z"
doneAt: ""
---
The UI check MP-RESULT-01 is out of date with how the app now works (on purpose). Run 20261229-1109 dropped its failure as not an app defect, so until this is fixed the check fails every week and its failures are thrown away: a real regression in this area would not be reported.

## What went unverified

On pair A, after the results screen: the second 1v1 action and Exit game assertions, the "+N pts" toast verdict on the host, and the answer review opening and closing on both players. The headline, scores, names, ids and times were checked before the failure and recorded no violation. Not run here but with the same dependency: MP-PROP-02 (proposals.spec.mjs:127-128 clicks Play a series, then Choose a game).

## Current

The run tests main (843345ef) with the specs of the dev checkout (93de4b94). results.spec.mjs:42 waits 10 s for multiplayer.resultsSeries ("Play a series" in .om-pills), a button that exists only on dev (c859c4df, not on main), so the check fails on every run of main. On main the 1v1 results show Play again, Change game, See answers and Exit game, as main's own version of this spec expects. A second mismatch waits behind the first: ce3eaacc (dev only) replaced the "Rank up!" window with a line in the result and removed closeRankUpBoth from lib/mp.mjs, but main still opens that window over the host's results 1.2 s after the end (shot mp@pairA-host-results.jpg), so See answers would be covered.

## Expected

While main and dev differ, the check passes on both: it expects the second result action that the app under test has (Change game without the series feature, Play a series with it), and closes the Rank up! window when the app under test has one. Same idea as games/series-winner.mjs, which already reads the points from the app under test. Once dev is promoted to main the mismatch ends by itself; if that happens first, re-run the check and close this card.

## Files

- scripts/ui-check/specs/multiplayer/results.spec.mjs:42 — asserts multiplayer.resultsSeries whatever app is under test
- scripts/ui-check/pagemap/multiplayer.json:67 — resultsSeries replaced resultsChangeGame; the locator for main's button is gone
- scripts/ui-check/lib/mp.mjs:568 — checkResults no longer closes the Rank up! window that main still opens
- scripts/ui-check/specs/multiplayer/proposals.spec.mjs:127 — MP-PROP-02 opens the picker through Play a series only
- src/components/MultiPlayer/OnlineMatch.tsx:176 — dev: Play a series is a pill on the results, added on purpose in c859c4df; on main (843345ef) the same file has Change game at line 491 and no series

## How to fix

- Add resultsChangeGame back to pagemap/multiplayer.json: .stage-inner .om-stage--results .om-result-actions button:has-text('Change game').
- Detect from the source of the app under test (as games/series-winner.mjs does with appUtil and existsSync) whether OnlineMatch.tsx has Play a series, and in results.spec.mjs:42 expect resultsSeries when it does, resultsChangeGame when it does not. Do not accept either button on any app: a missing series button on dev must still fail.
- In proposals.spec.mjs open the picker through Change game when the app under test has no series.
- Restore closeRankUp / closeRankUpBoth and the common.rankUpKeepPlaying locator (removed in ce3eaacc) and call it in checkResults only when the app under test has src/components/modals/RankUpModal.tsx.
- Prove it on both: node scripts/ui-check/run.mjs --only "MP-RESULT-01,MP-PROP-02" --ref main, then the same with --ref dev.

## Acceptance

- `node scripts/ui-check/run.mjs --only "MP-RESULT-01" --vp all --ref main` passes on today's main.
- The check still guards what it was written for: it must still FAIL when that behaviour breaks (tighten it to the new rule, never loosen or skip it).
- Update the check's row in scripts/ui-check/CHECKS.md when its expectation changes.

## Pipeline

- A tooling card: the checker code lives on dev (scripts/ui-check/, scripts/check-core/). Target dev, ship like any other card.
- Dedupe: Source fp:07b6e2e74eec = spec|mp-results-spec-ahead-of-main.
