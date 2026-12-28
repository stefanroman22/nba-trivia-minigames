---
name: social-posts
description: Make, check and queue one week of Swish Quest social posts (TikTok, Instagram Reels, LinkedIn). Use when Stefan asks for social posts, videos, captions or "this week's posts", when the weekly social run starts, when he approves or changes a week, or when he asks how the posts are doing.
---

# Social posts

**Read first:** `docs/marketing/social/POSTING_GUIDE.md` (length, text, times and rules per platform). A separate agent checks every fact
in a post before Stefan sees it (owner, 2026-12-28).

**Videos (owner, 2026-12-28).** Every video follows `docs/marketing/brand/VIDEO_STYLE.md` and its steps: the owner approves a
still of every frame before anything is animated. The quick quiz clips of `scripts/marketing/social/` are on hold until the
launch video is approved: do not make a week of them.

One week = 4 quiz videos (the same file on TikTok and Instagram) and 1 LinkedIn text post. Stefan approves every
week before anything is published. The repository is public: no player numbers, account metrics, tokens or drafts in it.

## Make the week
1. Work in the project's shared folder: `/mnt/project-files/marketing/social/<iso-week>/`. The list of quiz items
   already used is `/mnt/project-files/marketing/social/ledger.json`.
2. Run `python3 scripts/marketing/social/make.py --week <iso-week> --count 4 --out <folder> --ledger <ledger>`.
   It writes the MP4s, the covers and `videos.json` (caption, hashtags, answer, posting time).
3. Look at each video: its cover and one frame at the reveal. Reject one with cut-off text, an obscure question, or two
   defensible answers. To replace it, leave the rejected item in the ledger and make a new week folder with `--count 1`.
4. Rewrite a caption when you can do better than the template. Keep the question and the site address, never the answer.
5. Write one LinkedIn post (below).
6. Put everything in `posts.md` in the same folder, in posting order, and show it to Stefan with the videos.

## Facts and rights
- Every fact comes from the site's data files or a source you opened. Never invent a stat, a quote, a player count or
  a result. Do not say a player is "retired" or "active": the data can lag.
- Team names as text only. No player photos, no NBA or team logos, no game footage, no music you did not make: the
  script's sound is synthesised for this reason. The profile says "Fan project, not affiliated with the NBA".
- No AI-generated players or faces.

## Voice
- TikTok and Instagram: a fan talking to fans. Short, a question, one line where to play. No "Hey guys", no "Let's
  dive in", no strings of emoji, at most 5 hashtags.
- LinkedIn: Stefan's own profile, first person, about building the product alone with AI agents: one concrete thing
  that happened and what it taught. NBA fans are not looking for quizzes there; people who build software are. It is
  Stefan's voice, so mark any sentence only Stefan can confirm.

## Publish, after Stefan's yes
- A yes covers the posts Stefan was shown, on the accounts named, at the times shown. Changed text needs a new yes.
- **TikTok and Instagram:** the vidIQ connector (free for both). Check the accounts with `vidiq_social_account_list`
  (`canPublish` true), upload each video, make one draft per video with both destinations, publish with its posting time.
  TikTok's privacy, comments and music confirmation are Stefan's answers: ask once, never fill them in yourself.
- **LinkedIn:** vidIQ cannot post there. Stefan pastes the text and uses LinkedIn's own scheduler.
- If an account is not connected, stop at the drafts and say which one is missing. Never create an account, never type a
  password.
- Nothing here may cost money or paid credits without Stefan's yes with the amount.

## Learn
- Two weeks after a post, read views, average watch time and comments per video. Compare formats, not single posts.
- Keep the format that holds viewers longest, drop the weakest, change one thing at a time. The results go in the
  shared folder, never in the repository.
- The test is players, not views: finished guest games and new accounts in the weeks with posts against the weeks before.
