---
id: "t-20261208-weekly-social-analysis-instagram"
title: "Weekly social analysis: Instagram results, comments and site visits feed the next Reels"
status: "Backlog"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08 (Marketing D6, after the publisher)"
needsOwner: false
paused: true
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-08T08:18:22.559Z"
updatedAt: "2026-12-08T08:18:22.559Z"
doneAt: ""
---
## Goal
Every week the agents read how each Reel did (reach, plays, likes, comments, saves, shares, follows) and what it brought to the site (visits and sign-ups tagged `?s=ig`), read the comments, research what works for trivia and sports content and when the US and European audience is online, and turn it into concrete changes to the next batch of Reels and a short proposal list for the owner: a loop that improves itself.

## Context
The owner, in the report chat (2026-12-08), approving Marketing D6 (Instagram):

```
I already have Instagram account I want agent to fully generate the reels and me human Stefan review before post within a dajsbord or something and make from dashboard to post . The agents should also research best time to put a post given our target is also usa. I approve reel and then is agents job to schedule post, do it, then analyze comments, reach, then every week scans statistics , enagament, new user etc , analzyse all data, propose imporvment, brianstomr research continuă loop of self imporvment
```

His choices in the same chat: videos are made by code templates (no paid AI video service); Instagram first, TikTok and YouTube Shorts later. The system is four tickets, in this order: generator → dashboard → publisher → weekly analysis loop.

The weekly marketing run (`scripts/marketing/run.mjs`, `docs/marketing/README.md`) already gathers data, wakes agents only when there is something to judge, and files proposals; this extends it with a social division. Site-side numbers come from the first-party events (Marketing D2) and Vercel Web Analytics (D3). Post records and owner rejection notes come from the generator and dashboard tickets; posting from the publisher ticket.

## Scope
In: a weekly step that pulls the Instagram insights and comments for the account's posts (same token as the publisher), joins them with the site's `?s=ig` visits and sign-ups, and hands a private digest to a marketing agent; the agent writes what worked and what did not, updates the generator's guidance (topics, hooks, length, posting hours) in `docs/marketing/social.md`, researches online with sources and dates, and proposes changes to the owner through the existing proposals flow; one line in the twice-daily report per week.
Out: posting and rendering; paid promotion or boosting (a money decision, never proposed as done); TikTok and Shorts.

## Constraints
- The repository is public: per-post numbers and comment text stay in the run's private files; only conclusions and sources go into `docs/marketing/social.md`.
- Commenters' names and text are personal data: do not store them beyond the run, do not quote them in public files.
- Owner-only changes (spending, legal text, the account itself) are proposals, never actions.

## Done when
- `node --test scripts/marketing/` passes, including a test with fixture insights that produces a digest with no commenter name in it.
- A dry run of the weekly marketing run with fixture data writes the social section of the digest and a `docs/marketing/social.md` update with at least one sourced recommendation.
