---
id: "t-20261222-show-images-of-the-screen-or-flow-with"
title: "Show images of the screen or flow with every visual item in the report"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: true
paused: false
attempts: 0
branch: "review/show-images-of-the-screen-or"
commit: ""
model: "opus · medium"
createdAt: "2026-12-22T07:39:16.754Z"
updatedAt: "2026-12-23T14:41:02.132Z"
doneAt: ""
---
## Goal
When an item asks the owner to judge something visible, he sees it: an image of the screen or flow comes with the item.

## Context
Owner's words, 2026-12-22, on the online Tic-Tac-Toe card:
```
Shoe me images from now on of the flow / UI segment rwffered by ticket/ point so I can see how it looks so my feedback is actually good
```
QA already saves screenshots in `.team/qa/<slug>/`, but `scripts/team/hold.mjs` sends only text and a compare link. The board can hold files: `node scripts/board.mjs attach <id> <file>` stores them under `tickets/<id>.files/` on `team-state`. The report is printed by `scripts/notify.mjs report`; he reads it on his phone in a chat that can send image files.

## Scope
In:
- A hold or question about anything under `src/` attaches 1 to 4 images: the changed segment at 390x844, before and after when both exist, and one image per step for a flow. Each has a short caption.
- A proposal with nothing built yet attaches the current screen it would change.
- `notify.mjs report` marks items that have images and prints their local paths after fetching them; the `team-report` skill sends them to him with the item number as caption, new items only.
- `hold.mjs` refuses a UI hold without an image unless it states why none could be made; the report shows that reason.
Out: videos; items that are not visual.

## Constraints
- The board is public: only test accounts and test data in an image, no admin page, no Search Console figures.
- Keep each image under 300 KB, and delete a ticket's images when it is done.

## Done when
- A test hold with two screenshots gives a report entry that lists two images; the files exist on the store.
- A UI hold without images exits non-zero with a message naming what is missing.
