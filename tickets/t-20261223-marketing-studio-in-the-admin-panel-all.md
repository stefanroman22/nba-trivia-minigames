---
id: "t-20261223-marketing-studio-in-the-admin-panel-all"
title: "Marketing Studio in the admin panel: all social pages, reviews, calendar, posts and statistics"
status: "Backlog"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-23T14:48:05.663Z"
updatedAt: "2026-12-23T14:48:05.663Z"
doneAt: ""
---
## Goal
One Marketing Studio in the admin panel, for admins only, where the owner sees the state of every Swish Quest social page, reviews and schedules drafts exactly as they will look, sees everything posted, and reads the statistics of all platforms together.

## Context
Built in a session with the owner ("Marketing Studio"), not by a scheduled run. It replaces the smaller ticket t-20261208-admin-social-tab-review-approve-or. The owner, 2026-12-23:
```
create in amdin panl a comepxl marketing studio for sqish quest qhere we can see curen sttau of all of ou pages, reel posted, statistic extened for all platform, and relsl to review , build the ui to be only for admins and when you are done let me know what shall we do to create conenctor for evry platform have accounst ready etc and able to preveiw all rells , posts etc
```
Admin page: `src/app/admin/page.tsx`, `src/views/Admin.tsx`, tabs in `src/components/admin/`; API in `backend/trivia/admin_api.py`, staff only on every view. Drafts: `SocialPost` on branch `review/instagram-reels-weekly-drafts` (held for the owner), which has a `platform` field with Instagram only so far. Later tickets: publisher (t-20261208-instagram-publisher-post-approved-reels) and weekly analysis (t-20261208-weekly-social-analysis-instagram).

## Scope
1. **Overview:** a card per platform (Instagram, TikTok, YouTube Shorts, Facebook, Threads, X; easy to extend): connected or not, needs attention, followers and change, last post, next scheduled post, last successful sync.
2. **Review:** the drafts, playable in a phone-size preview that shows how the post looks on the chosen platform with its caption and safe areas; edit caption, hashtags and time (owner's time and US Eastern); approve, reject with a note, schedule; the same video for several platforms with a caption each.
3. **Calendar:** what goes out when, across platforms.
4. **Posted:** every post with its link, preview and results, filterable by platform and date.
5. **Statistics:** per platform and compared: followers, reach, views, watch time where offered, likes, comments, shares, saves, best posts, best posting times, and what each platform brought to the site (visits, sign-ups, games) from the `?s=` tags.
6. **Connections:** per platform the state, what is missing, the steps for the owner, and when access expires. It never shows or accepts a token.
7. Data model and staff-only API behind it, platform-neutral, with one adapter interface per platform. No real platform call in this ticket.

## Constraints
- Admins only, on the server for every endpoint, not only hidden in the page. No draft, number or link reaches a public page or the public board.
- No invented numbers: a platform that is not connected says so. Sample data exists only in local development and is labelled as such.
- Nothing is posted. No token in code, database, page or chat.
- The site's own look, tokens and motion rules; works on a phone, since the owner reviews there.
- No paid service.

## Done when
- A non-staff user gets 403 on every new endpoint (tests), and the page shows them nothing.
- The owner has seen every section on phone and desktop, filled and empty, and said he is happy.
- Tests cover approve, reject with note, edit, schedule, and a post for several platforms.
