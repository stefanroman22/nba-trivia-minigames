---
id: "t-20261208-instagram-reels-weekly-drafts-rendered"
title: "Instagram Reels: weekly drafts rendered from code templates"
status: "In progress"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08 (Marketing D6)"
needsOwner: false
paused: false
attempts: 0
branch: "review/instagram-reels-weekly-drafts"
commit: ""
model: "opus · medium"
createdAt: "2026-12-08T08:18:15.369Z"
updatedAt: "2026-12-23T12:54:32.163Z"
doneAt: ""
---
## Goal
Each week the agents produce a batch of ready-to-review Instagram Reels for Swish Quest: a quiz built from the live game data, a script, a rendered 9:16 video in the site's look, a caption with hashtags and a link tagged `?s=ig`, and a suggested posting time for a US and European audience. Every draft waits for the owner's approval; nothing is posted by this ticket.

## Context
The owner, in the report chat (2026-12-08), approving Marketing D6 (Instagram):

```
I already have Instagram account I want agent to fully generate the reels and me human Stefan review before post within a dajsbord or something and make from dashboard to post . The agents should also research best time to put a post given our target is also usa. I approve reel and then is agents job to schedule post, do it, then analyze comments, reach, then every week scans statistics , enagament, new user etc , analzyse all data, propose imporvment, brianstomr research continuă loop of self imporvment
```

His choices in the same chat: videos are made by code templates (no paid AI video service); Instagram first, TikTok and YouTube Shorts later. The system is four tickets, in this order: generator → dashboard → publisher → weekly analysis loop.

The game data and question ids: `docs/DATA_PIPELINE.md`, `docs/CODE_MAP.md`. Theme tokens and fonts: the site's Tailwind theme and `docs/GAME_DESIGN_CONSTRAINTS.md`. Share-link tagging (`?s=<source>`) comes from Marketing D5. NBA team logos and player photos are being removed from the site for takedown risk (board ticket "Replace every remaining real NBA team logo"): the videos use names, abbreviations and team-colour badges only.

## Scope
In: a draft-post record in the backend (a new model, e.g. `SocialPost`: platform, status draft/approved/rejected/scheduled/posted/failed, video URL, caption, hashtags, suggested and chosen time, owner note, external post id, timestamps) with its migration; a code-template renderer (Remotion or ffmpeg, whichever fits the repo; 1080x1920, at most 30 s, the site's colours and fonts, a countdown and an answer reveal) run by a scheduled GitHub Actions job; storage of the MP4 at a public URL (Instagram's API fetches the video by URL); the agent step that picks quiz items, writes the script and caption, and suggests the time from researched audience hours (the research and its sources noted in `docs/marketing/social.md`); a batch of 3-5 drafts per week.
Out: the review dashboard, posting, insights (their own tickets); TikTok and Shorts; any paid video, voice or image service.

## Constraints
- A new model is a migration, an owner-only surface: held for the owner at review.
- Storage must be free: Supabase Storage or another free option inside its free tier; stop and ask if it would cost anything.
- No NBA logo, player photo or league trademark artwork in any frame. Questions come only from published game data; never invent a fact.
- The repository is public: no account handle, token or private metric in the repo, the board or a log.

## Done when
- `cd backend && python manage.py test` passes, including tests for the draft record and the batch step.
- A workflow_dispatch run of the new job produces at least 3 draft records whose video URLs return HTTP 200 with `content-type: video/mp4`, each 1080x1920 and at most 30 s (checked with `ffprobe` in the job log).
