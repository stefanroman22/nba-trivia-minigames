---
id: "t-20261222-automate-the-owner-s-recurring-steps"
title: "Automate the owner's recurring steps: data publish, SEO to-do, verification retries"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: true
paused: false
attempts: 0
branch: "review/automate-the-owner-s"
commit: ""
model: ""
createdAt: "2026-12-22T07:44:11.798Z"
updatedAt: "2026-12-23T16:19:58.759Z"
doneAt: ""
---
## Goal
The owner's to-do list shrinks to what only a person can do; the rest runs by itself.

## Context
Owner's words, 2026-12-22:
```
let's do all actions needed on my part so you can proceed also for each look for ways to automate them next them so maybe you can do it
```
Found the same day:
- Publishing `question-names` waited two weeks for him, although it only refreshes a derived index of questions that already exist.
- The November publish was reported as failed because `backend/scripts/verify_game_data.py` ran about 10 seconds after the deploy, before 5 new files answered. On 2026-12-22 a run aborted on one dropped connection while reading a published file.
- `docs/seo/owner-actions.md` asks him to verify Bing although each run already pings IndexNow, which reaches Bing.
- Two "revoke this credential" items were false positives.

## Scope
In:
- The publisher and `verify_game_data.py` retry a dropped connection or a 404 on a new file for up to two minutes before failing.
- The daily data check starts the publish itself when the only stale game is `question-names`; it opens an inbox item only when that publish fails or the build shows any other game changing.
- The SEO run asks for "Request indexing" at most once per page, in one item with links that open the page's inspection, and lists Bing once as optional.
- One list, `docs/team/OWNER_STEPS.md`: each step only he can do, why it cannot be automated, how often, with a link. Reports link to it.
Out: writing, retiring or publishing questions of any other game without his go-ahead.

## Constraints
- No unofficial use of Google's Indexing API: it covers only job postings and live streams.
- No new secret. The workflow token may start only this one publish.

## Done when
- A test server that returns 404 twice and then 200 passes verification; one that stays 404 fails after the limit.
- A test of the data check: only `question-names` stale starts one publish and opens no item; another stale game opens an item and starts nothing.
