# Social: Instagram Reels drafts

The weekly job (`manage.py social_drafts`, package `backend/trivia/social/`) proposes 3 to 5 Reel drafts a week. Every
draft waits for the owner's approval; nothing here posts. This page holds what the job assumes and why. No account
handle, token or account metric belongs on it: the repository is public.

## Audience hours

**Status: from the time-zone overlap, sources not read (2026-12-15, tried again 2026-12-23).** The build ran in a cloud
sandbox whose network blocks the hosts of the sources below (on 2026-12-23 Buffer and Sprout Social were tried and still
blocked), so no source page was opened. The slots are the design's time-zone reasoning,
not a measured result. The weekly analysis ticket (ticket 4 of the Instagram plan) replaces them with the account's
own follower-activity data, which is the only measure of this audience.

### The slots

Wall-clock times in US Eastern (`America/New_York`), so they move with the US daylight-saving change. The draft
stores them in UTC (`SocialPost.suggested_time`); code: `backend/trivia/social/schedule.py` (`POSTING_SLOTS`).
A batch of `n` drafts takes the first `n` slots in this order.

| Order | Day | US Eastern | US Pacific | UK | Central Europe | UTC (winter / summer) |
|---|---|---|---|---|---|---|
| 1 | Tuesday | 12:30 | 09:30 | 17:30 | 18:30 | 17:30 / 16:30 |
| 2 | Wednesday | 13:00 | 10:00 | 18:00 | 19:00 | 18:00 / 17:00 |
| 3 | Thursday | 12:30 | 09:30 | 17:30 | 18:30 | 17:30 / 16:30 |
| 4 | Friday | 13:00 | 10:00 | 18:00 | 19:00 | 18:00 / 17:00 |
| 5 | Sunday | 13:00 | 10:00 | 18:00 | 19:00 | 18:00 / 17:00 |

### Why these hours

- The audience is the US and Europe. One post a day has to fall inside waking hours on both sides of the Atlantic:
  US Eastern is 6 hours behind Central Europe and US Pacific is 9 hours behind.
- Midday in US Eastern is the only window that is daytime on both US coasts and early evening (after work or school)
  in the UK and Central Europe. Two hours earlier, it is 07:00 on the US West Coast; two hours later, Central Europe is past 21:00.
- Weekdays first, one weekend slot last: the default batch of 4 uses Tuesday to Friday, a batch of 5 adds Sunday.
  Monday and Saturday are left out only to keep a day between some drafts, not because of a measurement.
- Daylight saving: the US and the EU change their clocks on different dates (US: second Sunday of March and first
  Sunday of November; EU: last Sundays of March and October). In those three weeks of spring and one week of autumn
  the slots land one hour earlier in Europe (17:30 / 18:00 Central Europe). That is accepted: still early evening.

### Sources to read when the network allows it

A web search on 2026-12-15 turned up the pages below. None was opened (the sandbox blocks their hosts), so **not read**:
no figure, claim or sample size from them is quoted here and nothing in the slots rests on them. A later reader should
open each and check what it measures (a measured sample, or a vendor's claim) and whose local time its hours are in.

- Instagram, "Instagram Ranking Explained": about.instagram.com/blog/announcements/instagram-ranking-explained (Meta's own). Not read.
- Buffer, "Best time to post on Instagram": buffer.com/resources/when-is-the-best-time-to-post-on-instagram (vendor study). Not read.
- Sprout Social, "Best times to post on Instagram": sproutsocial.com/insights/best-times-to-post-on-instagram (vendor study). Not read.
- Adobe Express, "Best times to post Instagram Reels": adobe.com/express/learn/blog/best-times-to-post-instagram-reels (vendor study). Not read.
- Hootsuite, "Best time to post on Instagram": blog.hootsuite.com/best-time-to-post-on-instagram (vendor study). Not read.

Research gap (disclosed): the card asks for researched audience hours; the slots above are the time-zone overlap only.
Reading these sources, and then the account's own follower-activity data, is the follow-up.


## How the weekly job runs

- **Command**: `cd backend && python manage.py social_drafts [--count 3..5] [--week 2026-W52] [--out DIR] [--dry-run]`.
  Default count 4, default week the ISO week after today. It tops the week up: it creates `count` minus the drafts
  the week already has, so a second run in the same week creates nothing, and a top-up takes the first posting
  slots of the week that no active draft holds yet (so a slot left empty by a failed draft is filled first) and quiz items not
  proposed before.
- **What a draft is**: one quiz item from the rows the live site serves (the Guess the MVP data and the playoff series
  data; the database first, the bundled pool file second), a script, a caption without hashtags, 5 to 8 hashtags, the
  link `https://swishquest.com/<game>?s=ig`, a suggested time, and a 14 s MP4 (1080x1920, H.264, silent AAC track) in the
  site's colours and fonts with a 5 to 1 countdown and an answer reveal. Script and caption are code templates: no
  model is called and nothing is invented; team badges show names and abbreviations, never a logo or photo.
- **Which quiz items**: MVP seasons, and playoff series from 1970-71 on only. Before that season the NBA had no
  conferences, but the data calls those rounds "Conference ...", and its 1953-54 rows contain round-robin games. A player
  is the answer at most once a week. With the default 4 drafts (2 MVP, 2 series) the 71 MVP seasons last about 36 weeks;
  after that every draft is a series, of which there are 768.
- **What the viewer sees first**: frame 0 shows the header and the full question, because it is the likely default cover;
  only the option cards move in. Everything at rest stays out of the top 14 %, the bottom 35 % and 6 % of each side
  (`SAFE_BOX` in `render.py`), the area guidance for 9:16 ads asks to keep free. Those figures come from third-party
  pages about Meta's guidance; Meta's own page was blocked and **not read**.
- **Rejected or failed drafts** do not count towards the week: a new run replaces them, takes over their posting slot and
  does not propose the same quiz item again.
- **Checks before a row exists**: the file must probe as 1080x1920, h264, yuv420p, at most 30 s and at most 8 MB; it is
  uploaded; its public URL must answer 200 with `content-type: video/mp4`. A draft that fails any check gets no row
  (an uploaded file that failed the URL check is left in the bucket and named in the log).
- **Log**: one line per draft, `DRAFT id=<id> kind=<kind> 1080x1920 14.0s video/mp4 200 key=<key>`; the
  workflow then runs `ffprobe` on each rendered file and on each public URL and appends the result to the log. The log is
  uploaded as an artifact of a public repository, so it names storage keys, never the storage host. The
  command exits 1 when the week ends with fewer than 3 drafts, or when the storage budget stops it.
- **Dry run**: `--dry-run` renders and probes into `--out` and prints the same lines with `id=-` and `dry-run`; it makes no
  storage call and writes no row, and needs no storage settings. It also works against a database without the table.
- **Workflow**: `.github/workflows/social-drafts.yml`, Fridays 06:00 UTC (the following ISO week, so the weekend is
  review time) and a manual run with `count` and `dry_run` inputs. It reuses the secrets `maintain-questions.yml` already
  has (see `docs/DEPLOYMENT.md`); no new secret. The job never runs `migrate`: deploy the backend first so migration
  `0023_socialpost` exists, otherwise the command exits 1 with "SocialPost table missing". Any other database error is
  named by its class only, because its text can contain the database host and user.
- **The schedule starts only after the promote.** A scheduled workflow runs from the default branch only, so nothing
  fires until the owner promotes dev to main, and the manual run (`workflow_dispatch`) is only offered once the workflow file is on
  the default branch too, so the first run, scheduled or manual, comes after the promote.
- **If the upload is refused or the URL check fails**: in the Supabase dashboard (Storage, the public bucket) check that
  the bucket is public, that `video/mp4` is allowed if the bucket restricts types, and that its file size limit is at
  least 8 MB. The bucket's settings are not visible from the repository.
- **Not in this job**: the review dashboard, posting to Instagram, insights, TikTok and Shorts (their own tickets); deleting
  old videos (the publisher ticket knows what was posted).

## Storage budget

The videos go to the existing public Supabase Storage bucket under `social/reels/<iso-week>/` (a `batch.json` manifest
per week). Three limits in `backend/trivia/social/batch.py` keep the feature free:

| Limit | Value | What happens past it |
|---|---|---|
| `MAX_VIDEO_BYTES` | 8 MB per file | the draft is dropped before upload, no row |
| `STORAGE_BUDGET_BYTES` | 300 MB under `social/` | before any upload the job sums the objects under `social/` plus the new files; over the limit it uploads nothing and exits 1 with `storage budget reached ... ask the owner` |
| `BUCKET_LIMIT_BYTES` | 800 MB in the whole bucket | the same check and the same stop, counting every object in the bucket (question snapshots and data included) |

Size: flat graphics at CRF 23 render to about 0.7 MB for a 14 s draft (measured on 2026-12-23), so the default week of 4 is
about 3 MB and 300 MB is about 100 weeks. Nothing is deleted by this job.

Supabase figures, read on 2026-12-23 in Supabase's documentation (through its documentation search):

- Free plan: 1 GB of storage per organization, all projects and buckets together
  ([storage size](https://supabase.com/docs/guides/platform/manage-your-usage/storage-size)), and 10 GB of bandwidth, 5 GB
  cached plus 5 GB uncached ([bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth)).
- The Free plan is not charged ([cost control](https://supabase.com/docs/guides/platform/cost-control)). Past a quota there
  is a notice and a grace period, then restrictions that can include a read-only database and a 402 answer to every API
  request ([fair use](https://supabase.com/docs/guides/platform/billing-faq#fair-use-policy)). So the risk of a full bucket is the
  live site, not a bill, which is why the job also counts the whole bucket.
- On the Pro plan with the spend cap off, use past the quota is billed (same pages).

**To confirm by the owner**: that the organization is on the Free plan. The job cannot see that, nor other buckets or projects
of the same organization; the organization's usage page shows the total. Instagram fetches each video once when posting,
so egress is small.
