---
id: "t-20261222-competitor-finder-full-search-of-the"
title: "Competitor finder: full search of the web and both app stores"
status: "Done"
priority: "P2"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: "team/competitor-finder-full-search"
commit: "780dd36bb209d3abe0af25100908ba3482d14edb"
model: "sonnet · medium"
createdAt: "2026-12-22T07:39:21.380Z"
updatedAt: "2026-12-26T10:11:33.324Z"
doneAt: "2026-12-26T10:11:33.324Z"
---
## Goal
The marketing team knows every real competitor, on the web and in the app stores, and what each does better.

## Context
Owner's words, 2026-12-22:
```
Run a competitor finder agent that searches online + mobile apps for out competitors
```
The scout (`.claude/agents/marketing-scout.md`) keeps `docs/marketing/competitors.md` and `.json`: 19 entries from search results, capped at 20 entries and five searches for new entrants, with no app store pass.

## Scope
In:
- One full discovery run now: NBA and basketball trivia, daily guess and grid games, and general sports trivia, on the web, Google Play and the App Store. For an app record: rating, number of ratings, last update, price model, main modes.
- Make it part of the scout: an app-store pass every run, the cap raised to 40 with a tier (direct, adjacent, reference), and a full discovery run once a quarter.
- Rank the ten closest competitors with one line each: what they do that Swish Quest does not, and whether it is worth copying as a mechanic.
- Hand the best ideas to the owner agent through `docs/marketing/proposals.md` as today.
Out: building any idea; paid market-data tools.

## Constraints
- Public pages only. A fact without a source seen in the run is left out. A host the environment blocks is listed as "not opened", not guessed.
- Copy mechanics, never names, art, wording or puzzles.

## Done when
- `competitors.json` parses, holds at least 8 mobile apps with a store URL and a `seen` date, and agrees with `competitors.md`.
- The report to the owner is the top ten list, not the whole file.
