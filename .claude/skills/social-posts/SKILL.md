---
name: social-posts
description: Make, check and queue one week of Swish Quest social posts (TikTok, Instagram Reels, LinkedIn), or write the text that goes with one post. Use when Stefan asks for social posts, videos, captions, post text or "this week's posts", when the weekly social run starts, when he approves or changes a week, or when he asks how the posts are doing.
---

# Social posts

**Read first:** `docs/marketing/social/POSTING_GUIDE.md` (length, times and rules per platform) and, for the
text next to a post, `docs/marketing/social/POST_TEXT.md`. A separate agent checks every fact
in a post before Stefan sees it (owner, 2026-12-28).

**Videos (owner, 2026-12-28).** Every video follows `docs/marketing/brand/VIDEO_STYLE.md` and its steps: the owner approves a
still of every frame before anything is animated. The quick quiz clips of `scripts/marketing/social/` are on hold until the
launch video is approved: do not make a week of them.

One week = 4 quiz videos (the same file on TikTok and Instagram) and 1 LinkedIn text post. Stefan approves every
week before anything is published. The repository is public: no player numbers, account metrics, tokens or drafts in it.

## Write the text for a post (owner, 2026-12-29)
Also a task on its own: "write the text for this post".
1. Look at the finished video or image, and read its storyboard. Know which platforms it goes to.
2. Write one text per platform by `POST_TEXT.md`: TikTok up to 40 characters, Instagram 50 to 100, a Shorts title of 21 to 40, LinkedIn
   300 to 600, Facebook up to 80, X 71 to 100, Reddit a title and a short text. Write three versions of each first line for yourself and keep the plainest one.
3. Save them as `texts.json` in the post's shared folder and run `python3 scripts/marketing/social/check_text.py <file>`. Fix every FAIL.
   A note needs a reason to stay.
4. A separate agent checks every claim in the code or on the live site. Something that is not live yet is named, with what must happen first.
5. Show Stefan the texts ready to copy, one block per platform, and name the LinkedIn sentences only he can confirm.
6. The post belongs in the admin panel: `/admin`, Social, New post, with the video and this `texts.json`. Stefan plans it, marks it as
   posted and adds the numbers there. Never plan or mark a post yourself without his word.

## Make the week
1. Work in the project's shared folder: `/mnt/project-files/marketing/social/<iso-week>/`. The list of quiz items
   already used is `/mnt/project-files/marketing/social/ledger.json`.
2. Run `python3 scripts/marketing/social/make.py --week <iso-week> --count 4 --out <folder> --ledger <ledger>`.
   It writes the MP4s, the covers and `videos.json` (caption, hashtags, answer, posting time).
3. Look at each video: its cover and one frame at the reveal. Reject one with cut-off text, an obscure question, or two
   defensible answers. To replace it, leave the rejected item in the ledger and make a new week folder with `--count 1`.
4. Replace the template caption: write each video's text with the task above. Never give away the answer.
5. Write one LinkedIn post (below).
6. Put everything in `posts.md` in the same folder, in posting order, and show it to Stefan with the videos.

## Facts and rights
- Every fact comes from the site's data files or a source you opened. Never invent a stat, a quote, a player count or
  a result. Do not say a player is "retired" or "active": the data can lag.
- Team names as text only. No player photos, no NBA or team logos, no game footage, no music you did not make: the
  script's sound is synthesised for this reason. The profile says "Fan project, not affiliated with the NBA".
- No AI-generated players or faces.

## Voice
- TikTok and Instagram: a fan talking to fans, as short as `POST_TEXT.md` says.
- LinkedIn: Stefan's own profile, first person, about building the product alone with AI agents: one concrete thing
  that happened and what it taught. NBA fans are not looking for quizzes there; people who build software are. It is
  Stefan's voice, so mark any sentence only Stefan can confirm.

## Publish, after Stefan's yes
- A yes covers the posts Stefan was shown, on the accounts named, at the times shown. Changed text needs a new yes.
- **TikTok and Instagram:** the vidIQ connector (free for both). Check the accounts with `vidiq_social_account_list`
  (`canPublish` true), upload each video, make one draft per video with both destinations, publish with its posting time.
  TikTok's privacy, comments and music confirmation are Stefan's answers: ask once, never fill them in yourself.
- **LinkedIn:** vidIQ cannot post there. Stefan pastes the text and uses LinkedIn's own scheduler.
- **First comment:** give Stefan the "Play now" line of each platform with the post (`POST_TEXT.md`, First comment). Stefan
  types and pins it right after the post is online.
- If an account is not connected, stop at the drafts and say which one is missing. Never create an account, never type a
  password.
- Nothing here may cost money or paid credits without Stefan's yes with the amount.

## Learn
- Two weeks after a post, read views, average watch time and comments per video. Compare formats, not single posts.
- Keep the format that holds viewers longest, drop the weakest, change one thing at a time. The results go in the
  shared folder, never in the repository.
- The test is players, not views: finished guest games and new accounts in the weeks with posts against the weeks before.
