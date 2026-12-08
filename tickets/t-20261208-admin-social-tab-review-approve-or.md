---
id: "t-20261208-admin-social-tab-review-approve-or"
title: "Admin Social tab: review, approve or reject and schedule Reel drafts"
status: "Backlog"
priority: "P2"
category: "fullstack"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08 (Marketing D6, after the Reels generator)"
needsOwner: false
paused: true
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-08T08:18:17.875Z"
updatedAt: "2026-12-08T08:18:17.875Z"
doneAt: ""
---
## Goal
The owner reviews every Reel draft in the admin page: he watches it, edits the caption or the time if he wants, and approves or rejects it with a note; an approved Reel is queued for posting at its time. He also sees what is scheduled, what was posted, and each post's results.

## Context
The owner, in the report chat (2026-12-08), approving Marketing D6 (Instagram):

```
I already have Instagram account I want agent to fully generate the reels and me human Stefan review before post within a dajsbord or something and make from dashboard to post . The agents should also research best time to put a post given our target is also usa. I approve reel and then is agents job to schedule post, do it, then analyze comments, reach, then every week scans statistics , enagament, new user etc , analzyse all data, propose imporvment, brianstomr research continuă loop of self imporvment
```

His choices in the same chat: videos are made by code templates (no paid AI video service); Instagram first, TikTok and YouTube Shorts later. The system is four tickets, in this order: generator → dashboard → publisher → weekly analysis loop.

The admin page: `src/app/admin/page.tsx` → `src/views/Admin` (tabs such as Divisions); its API in `backend/trivia/admin_api.py` requires `is_staff` (`IsAdminUser`) on every view. The draft record comes from the generator ticket ("Instagram Reels: weekly drafts rendered from code templates").

## Scope
In: a "Social" tab in the admin page: a list of drafts with the video playable inline, caption and hashtags editable, the suggested time with the chosen time editable (shown in the owner's time zone and US Eastern), Approve / Reject (with a note) buttons, a Scheduled list, a Posted list with the post link and its latest stats; the admin API endpoints behind it, staff only.
Out: rendering, posting and insights (their own tickets); any public page.

## Constraints
- Staff only, like every admin endpoint; no draft or video is reachable from a public page.
- A rejection note is kept on the record: the weekly analysis reads it to learn what the owner rejects.

## Done when
- `cd backend && python manage.py test` passes, including: a non-staff user gets 403 on every new endpoint; approving sets status `approved` with the chosen time; rejecting keeps the note.
- Browser assertion: as staff, route `/admin` → the Social tab shows a `video` element for a draft, and clicking Approve changes its status label to "Approved".
