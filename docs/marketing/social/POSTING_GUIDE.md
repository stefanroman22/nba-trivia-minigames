# Posting guide for the social team

What to post, how long, how much text and when, per platform. Researched 2026-12-28 for a new account with no followers.
How sure we are: **rule** = the platform says so. **study** = measured on many accounts. **our choice** = no good data, we test it.
How to write the text next to a post: `docs/marketing/social/POST_TEXT.md`.
Review it every three months, or when a platform changes a rule.

## The short version
| | TikTok | Instagram | YouTube Shorts | LinkedIn |
|---|---|---|---|---|
| Use it for | Reach | Reach and saves | Reach | The founder's story, not players |
| Main post | Video | Reel, then carousel | Video | Text with an image, or a document |
| Video length to start | 15 to 30 s | 20 to 45 s | 15 to 35 s | 30 to 60 s, only as proof |
| Posts a week | 3 | 3, the same videos | 3, the same videos | 2 to 3 |
| When (New York) | Tue, Thu, Sat 12:00 | the same | the same | Tue to Thu 11:00 and 16:00 |
| Hashtags | 3 to 5, the maximum is 5 | up to 5, the maximum is 5 | 0 to 2 | 0 to 3 |
| Post text (`POST_TEXT.md`) | up to 40 characters | 50 to 100 characters | title of 21 to 40 characters | 300 to 600 characters with a video or image |
| Link | profile, if the app allows it | profile | profile | plain address in the text, own image |

One video can go on TikTok, Instagram and Shorts. Upload the clean file each time, never a download from another app.

Facebook, X and Reddit, first times to test (New York): Facebook Tue to Thu 09:00, X Tue to Thu 10:00, Reddit Tue and Wed 08:00.
All times are also in `backend/social/text_rules.py`, which offers them in the admin panel. Change both.

## Best time to post
**All posting times are New York time (owner, 2026-12-29): the players we want are in the US.** The panel and the accounts in Buffer use it too.
New York is 6 hours behind Amsterdam, and 5 hours from 14 to 28 March 2027 and from 31 October to 7 November 2027.

The large studies disagree with each other, and none looks at accounts without followers. They count in the viewer's own time, so New York
hours fit the US East Coast; on the West Coast it is 3 hours earlier. For TikTok, Buffer (7.1 million posts) puts Saturday first while Sprout
Social says to avoid weekends and favours Tuesday to Thursday afternoon. For Instagram the best hour runs from 03:00 to 19:00; 12:00 and 18:00
are Buffer's Wednesday hours. For Shorts, Buffer finds Friday 16:00 and 18:00. For Facebook, Buffer (14 million posts) finds 08:00 to 10:00 best,
Sprout Social 12:00 to 20:00. For X, Buffer (8.7 million) finds 09:00 to 11:00, Sprout 12:00 to 18:00. Reddit's comes from 6,600 top posts in 22
communities, none of them about sport.
Against the same account's other videos, the hour changes little: in 32,657 TikTok videos every block of 3 hours was within 4% of normal
([SocialFetch](https://www.socialfetch.dev/blog/best-time-to-post-on-tiktok), no accounts under 1,000 followers), and YouTube says the time is not known to
matter in the long run. So we do not test the hour (2027-01-01). **One slot for all three apps: Tuesday, Thursday and Saturday 12:00 New York, 18:00 in
Amsterdam.** Everyone in the US is awake, and the owner can upload the Short and answer comments the same evening. (our choice)

## Every video
- The question is on screen in the first frame. No logo first. (our choice; TikTok's ad advice says the point within 3 s)
- Text on screen: at most 3 words a second, plus one second. Netflix allows adults 20 characters a second. (rule for subtitles)
- One idea a screen, lines of 3 to 6 words. Headline 80 to 120 px, other text 55 to 70 px, never under 40 px. (our choice)
- Contrast at least 4.5 to 1, 3 to 1 for large text. (rule, WCAG)
- It must make sense without sound. Do not quote "85% watch without sound": that is a Facebook number from 2016.
- 1080 by 1920, MP4 H.264, 30 or 60 frames a second.
- One request at the end: "comment your answer" for reach, or the address for visits. Never both.

### What the apps cover
| | Top | Bottom | Left | Right | Source |
|---|---|---|---|---|---|
| TikTok | 130 | 484 | 44 | 140 | others' reading of TikTok's template |
| Instagram | 269 | 672 | 65 | 65 | Meta's advice for ads |
| Shorts | 288 | 672 | 48 | 192 | others' reading of Google's ad template |

The box that is safe everywhere is x 65 to 888, y 288 to 1248. It comes from ads, which carry more buttons than normal posts, so our own layout
(`docs/marketing/brand/VIDEO_STYLE.md`) is a little looser. Before a layout is used the first time, look at it in a private draft
in each app on a phone.

## Images
- Instagram: 1080 by 1440 or 1080 by 1350. LinkedIn: 1080 by 1350 or 1080 by 1080.
- One idea, a headline of up to 7 words, about 20 words in total. (our choice, nobody has measured it)
- Carousel: 5 to 10 slides, one question a slide, the answer late. (weak study)
- Reach: Reels first. Carousels get more saves than single images; the studies contradict each other on their reach.

## Rules that can cost us the post
- **TikTok:** a post about our own site must have the content disclosure switch on. It gets the label "Promotional content", and TikTok says this does
  not lower reach. No QR code in the video. Music only from the Commercial Music Library, or our own.
- **Instagram:** no watermark, no borders, no blurry video, at most 3 minutes. An account that mostly reposts others' work is not recommended.
- **Shorts:** at most 3 minutes. Over 1 minute with claimed music is blocked everywhere. Links in the description do not work.
- **LinkedIn:** no "comment yes if you agree", no groups that like each other's posts. A link costs some reach (11% to 28% in two studies).
- **AI:** realistic AI pictures, video or voices must be labelled on TikTok and Instagram. Our animated screens are not that.
- **Music:** business accounts get fewer songs. Meta's own text could not be read: check it by hand before the first Reel with music.
- **NBA:** team and player names in a factual question carry the least risk. Logos, player photos, jerseys and game video carry a lot. Never suggest that
  the league or a player supports us. This is a description of the risk, not legal advice.
- **Money:** clickable links in Instagram posts are part of a paid plan (from $49.99 a month). That is the owner's decision; we use the profile link.

## Every fact is checked before posting
A separate agent looks at every frame and caption, lists each claim, demo questions included, and checks it against an outside source. Claims about the app are checked in
the code. A wrong or doubtful claim is corrected before the owner sees the final version.

## How we learn
- One test at a time, never the hour. Every test post is marked A or B in the admin panel (Social, open the post). 10 posts of each, decided
  by the middle number of views at day 7, per app. 2 times as many or more: "probably". 1.5 to 2 times: "leaning". Less: no difference
  seen. Even with no real difference, a gap of 2 times shows up 1 time in 7.
- **Running from January 2027: A, one question in about 20 seconds, against B, three questions in about 40 seconds.** Same look, same slot, by turns.
- Each app shows its own first number: Instagram who left in the first 3 seconds, YouTube who stayed to watch and how much was viewed, TikTok
  how many watched in full. Only the apps show these. The owner types them in the panel about a week after a post.
- The panel saves the other numbers every day and holds each post against the middle one of the ten before it. Under 5 posts there is no normal.
- Every Friday evening a team of agents goes over all posts and reports to the owner (2027-01-01): better, worse or too early to say, and at most three
  changes. What the owner accepts is written here. What the owner refuses does not come back without new numbers.
- Normal at the start: a few hundred views. The median TikTok in Buffer's study gets about 500; a new channel's first Short about 1,400.
- Answer every comment, also a day later.

## Dates in the 2026-27 season (nba.com)
Trade deadline 11 February, All-Star 19 to 21 February, end of the regular season 11 April, play-in 13 to 16 April, playoffs from 17 April. Have
posts ready a week before.

## Main sources
- TikTok: [disclosure](https://support.tiktok.com/en/business-and-creator/creator-and-business-accounts/promoting-a-brand-product-or-service), [music](https://ads.tiktok.com/help/article/commercial-music-library?lang=en), [times, Buffer](https://buffer.com/resources/best-time-to-post-on-tiktok/), [times, Sprout](https://sproutsocial.com/insights/best-times-to-post-on-tiktok/), [how often](https://buffer.com/resources/how-often-should-you-post-on-tiktok/), [length](https://www.socialinsider.io/blog/how-long-are-tiktok-videos/)
- Instagram: [who gets recommended](https://creators.instagram.com/blog/instagram-recommendations-eligibility-tips-creators), [covered areas](https://www.facebook.com/business/ads-guide/update/image/instagram-reels), [hashtags](https://www.socialmediatoday.com/news/instagram-implements-new-limits-on-hashtag-use/808309/), [times, Buffer](https://buffer.com/library/best-time-to-post-on-instagram), [times, Later](https://later.com/blog/best-time-to-post-on-instagram), [how often](https://buffer.com/library/how-often-to-post-on-instagram/)
- Shorts: [length and music](https://support.google.com/youtube/answer/15424877?hl=en), [links](https://support.google.com/youtube/answer/13748639?hl=en), [times](https://buffer.com/library/best-time-to-post-on-youtube/), [first videos](https://vidiq.com/research/youtube-first-10-videos-study/)
- LinkedIn: [profile or page](https://metricool.com/press-release-linkedin-study-2026/), [times](https://buffer.com/resources/best-time-to-post-on-linkedin/), [links](https://buffer.com/resources/data-linkedin-links/), [formats](https://www.socialinsider.io/social-media-benchmarks/linkedin)
- Facebook: [Buffer](https://www.buffer.com/library/best-time-to-post-on-facebook/), [Sprout](https://sproutsocial.com/insights/best-times-to-post-on-facebook/). X: [Buffer](https://buffer.com/resources/best-time-to-post-on-twitter/), [Sprout](https://sproutsocial.com/insights/best-times-to-post-on-twitter/). Reddit: [top posts](https://www.redditapis.com/blogs/best-time-to-post-on-reddit-2026)
- [Reading speed](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977-English-USA-Timed-Text-Style-Guide), [contrast](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum), [NBA dates](https://www.nba.com/news/key-dates)
