# Post text, per platform

The text next to a post, not the text inside the video or image. Researched 2026-12-29. The owner wants it short, with a little more
on LinkedIn (2026-12-29). Every number below is a correlation: it shows what goes together, not what causes it.

## The short version
| | TikTok | Instagram | YouTube Shorts (title) | LinkedIn |
|---|---|---|---|---|
| Aim for (characters, no hashtags) | up to 40 | 50 to 100 | 21 to 40 | 300 to 600 with a video or image, 600 to 900 for text alone |
| Never over | 150 | 150 | 100 (YouTube's limit) | 900 |
| Shape | one line, a statement | one or two lines | one line | 3 to 5 short blocks with an empty line between |
| First line | the whole message | the whole message | the whole message | up to 40 characters, starts a true story |
| Hashtags | 3 to 5 | 3 to 5 | 0 to 2 | 0 to 3 |
| Address | in the text | in the text, plus "link in bio" because an address is not clickable | at the end of the title | plain address near the end |
| Voice | a fan | a fan | a fan | Stefan, "I" |

Write a new text for each platform, unless the owner wants one text everywhere, as for the launch video (2026-12-30).

The other three, added 2026-12-29. Facebook and X rest on old engagement figures, Reddit on nothing measured:
| | Facebook | X | Reddit |
|---|---|---|---|
| Aim for (characters, no hashtags) | up to 80 | 71 to 100 | title of 20 to 80, text up to 300 |
| Never over | 150 | 280, hashtags included (the app's limit) | text 600, title 300 (the app's limit) |
| Hashtags | 0 to 2 | 0 to 2 | none |
| Address | plain address in the text | in the text | in the text, and say the site is yours |
| Voice | a fan | a fan | Stefan, "I", asking for criticism |

Reddit is posted by hand, one community at a time, after reading its rules on self-promotion: r/Basketball forbids links to your own site.

## What the research says
- **TikTok: shorter wins, two studies point the same way.** Against similar videos, texts of 1 to 40 characters got 1.61 times the views, 41 to 100
  got 1.10, longer ones 0.68 or less (Virlo, 38,872 videos). Engagement also falls from 4.9% under 30 words to 3.9% over 90
  (Socialinsider). Texts that ask a question got 0.74 times the views, so state something.
- **Instagram: short, but not tiny.** Up to 40 characters got 1.31 times the views and 41 to 100 got 1.11 (Virlo, 31,915 Reels), but
  brands got 11% less engagement under 50 characters than on their own other posts (Vista Social). We take the middle. A question
  brings 37% more comments (Metricool): use one when comments are the goal. Instagram shows two lines before "more" and
  uses the text for search, so say "NBA trivia" in plain words.
- **LinkedIn: here longer does better, but little is lost.** Against the same author's posts of 600 to 900 characters: under 150 is 31%
  worse, 150 to 300 is 18% worse, 300 to 600 only 4% worse, over 2,400 is 24% better (LigoSocial, 134,522 posts). With a video the length hardly
  matters (Socialinsider: 4.2% to 4.5%). So 300 to 600 fits a video. The top of 900 is the owner's choice for short text, not the
  length with the best numbers. A first line under 40 characters does 7% better, a story opening 31%
  better than a bold claim, a question opening 6% worse.
- **LinkedIn shows less of generic text that sounds like AI** and has no view of its own (LinkedIn, June 2026). One real thing that
  happened, or no post.
- **Shorts:** titles of 21 to 40 characters had the most views, but within one channel the difference disappears. Weak evidence.
- **Plain words win.** In about 30,000 headline tests, simpler headlines were clicked more (Science Advances, 2024).
- **Emoji make no measurable difference.** We use none.

## How to write
1. Say in one sentence what the reader gets. That is the first line.
2. Use words a fan of 15 knows. One idea, no second message.
3. Do not repeat what the video already says word for word, except the name.
4. At most one request: play, answer, or tell me. Not two.
5. Cut every word that can go. Then read it aloud once.

What every text about the site says (owner, 2026-12-30): challenge a friend, play online, and that there are several games,
with swishquest.com in the text on every platform.
Never that you can play alone, and never how many games there are.

Never: "Thrilled to", "tag a friend", "elevate", "unleash", "seamless", "Excited to announce", "Hey guys", "Let's dive in", "game changer", "Did you know", "Not just X, but Y", "comment YES", "play alone", rows of emoji, long dashes,
the number of games, player counts, a real opponent promised, or anything that sounds as if the NBA is behind it.

## First comment, on every post (owner, 2027-01-01)
Right after a post is online, our own account writes the first comment and pins it where the app allows that. Same line every time:
- **TikTok, Instagram, YouTube Shorts:** `Play now, free: swishquest.com. Challenge a friend!` An address in a comment can't be
  clicked there, so keep it short enough to remember. On Instagram, `(link in bio)` may follow the address.
- **Facebook, X (as a reply), LinkedIn:** `Play now, free: https://swishquest.com` This one can be clicked.
- **Reddit:** only when someone asks for the link.

YouTube lets a channel pin a comment only after it unlocked advanced features. Until then the comment stands unpinned.

Typed by hand: Buffer adds first comments only on its paid plans. Every post handed to the owner comes with this line, ready to paste.

## Check
`python3 scripts/marketing/social/check_text.py <folder>/texts.json` checks length, hashtags and banned words; the
rest is read by eye. The rules live in `backend/social/text_rules.py`; the admin panel (`/admin`, Social) checks with the same ones. A separate agent then checks
every claim against the code or the live site. The format is in the script's first lines.

## Learn
Text changes little, so it gets no test of its own for now (`POSTING_GUIDE.md`, How we learn). Our own numbers beat this page.

## Sources
[Virlo](https://virlo.ai/data/tiktok-captions) (Oct to Nov 2026, same follower size and age),
[Socialinsider](https://www.socialinsider.io/blog/social-media-caption-length-best-practices/) (Jan to Sep 2026, brands, not corrected per account),
[Vista Social](https://vistasocial.com/research/social-media-content-performance/) (1.2 million posts, each brand against itself),
[Metricool, through eMarketer](https://www.emarketer.com/content/carousels-questions-drive-instagram-engagement),
[Instagram's advice](https://socialmediatoday.com/news/instagram-stresses-the-importance-of-captions/828554/),
[LigoSocial](https://ligosocial.com/research/linkedin-post-length), [MagicPost](https://magicpost.in/blog/how-long-should-a-linkedin-post-be) (longer gets more likes too),
[LinkedIn on AI text](https://news.linkedin.com/2026/keeping-conversations-real-on-linkedin),
[Shorts titles](https://www.overseeros.com/blog/best-youtube-shorts-title-length),
[Facebook and X lengths](https://posteverywhere.ai/blog/social-media-benchmark-report) (quotes Hootsuite, method not shown),
[simple headlines](https://news.osu.edu/simple-headlines-attract-more-online-news-readers/)
