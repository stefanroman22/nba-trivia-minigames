---
id: "t-20261208-instagram-publisher-post-approved-reels"
title: "Instagram publisher: post approved Reels at their time"
status: "Backlog"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08 (Marketing D6, after the admin Social tab)"
needsOwner: true
paused: true
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-08T08:18:20.196Z"
updatedAt: "2026-12-08T08:18:20.196Z"
doneAt: ""
---
## Goal
An approved Reel is posted to the Swish Quest Instagram account at its chosen time without the owner doing anything, and its status and post link appear in the admin page; a failure is shown there and reported to the owner.

## Context
OWNER ACTION FIRST: posting needs a Meta app and an Instagram access token that only the owner can create (free): the Instagram account must be a professional (Business or Creator) account; create an app at developers.facebook.com with the Instagram API (Instagram Login) and the content-publishing permission, add the account as a tester, generate a long-lived token, and save it as a GitHub secret (and in `docs/CREDENTIALS.md`). The exact names of the permission and the steps must be checked against Meta's current docs when this is built.

The owner, in the report chat (2026-12-08), approving Marketing D6 (Instagram):

```
I already have Instagram account I want agent to fully generate the reels and me human Stefan review before post within a dajsbord or something and make from dashboard to post . The agents should also research best time to put a post given our target is also usa. I approve reel and then is agents job to schedule post, do it, then analyze comments, reach, then every week scans statistics , enagament, new user etc , analzyse all data, propose imporvment, brianstomr research continuă loop of self imporvment
```

His choices in the same chat: videos are made by code templates (no paid AI video service); Instagram first, TikTok and YouTube Shorts later. The system is four tickets, in this order: generator → dashboard → publisher → weekly analysis loop.

Instagram's content publishing API: create a Reel media container from a public video URL, wait until it is ready, then publish; it has no scheduling of its own, so a scheduled job publishes posts whose time has come. Long-lived tokens expire after about 60 days and must be refreshed. Records and dashboard: the generator and dashboard tickets.

## Scope
In: a scheduled GitHub Actions job (every 15 to 30 minutes, public repository, so free) that publishes due `approved` posts, records the external id and link or the error, and refreshes the token before it expires; a dry-run mode; the token row in `docs/CREDENTIALS.md`; an inbox item (`scripts/notify.mjs`) when a post fails or the token is about to expire.
Out: rendering, the dashboard, insights; TikTok and Shorts.

## Constraints
- Needs a secret the pipeline does not have: the owner creates it first (see above).
- Posts only records with status `approved`; never a draft or a rejected one; never twice (idempotent on the record id).
- CI and a new external posting integration are owner-only surfaces: held for the owner at review.

## Done when
- Unit tests for the job pass with the Graph API mocked: a due approved post is published once; a draft is never posted; an error marks the record `failed` and files one inbox item.
- After the owner promotes and saves the token: a dry-run of the job lists the due posts without posting; one real approved test Reel is posted and its link shows in the admin page.
