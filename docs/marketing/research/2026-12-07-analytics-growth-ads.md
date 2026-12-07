# Analytics, growth and ads readiness for Swish Quest (research, 2026-12-07)

Input for deciding what the marketing agents measure, how, and what they do first. Constraint: zero budget (free
tiers only; anything paid is an owner decision). Goal: users.

**Claim labels.** **[S]** sourced fact (link in the section), **[P]** common practice, **[I]** my inference or
judgement. **How the sources were read.** Everything was checked on 2026-12-07. Direct page fetches were blocked in
this session (vercel.com, posthog.com: see "Sources not reachable"), so vendor figures come from search-engine
extracts of the vendors' own pages. Treat every limit marked [S] as "the vendor page said so on 2026-12-07; open it
once before signing up".

---

## Recommendation

**Stack (three layers, all free, no new consent banner):**
1. **First-party game events in Django/Postgres.** A small `events` table next to the existing `GameSession` /
   `GameDailyStats`. It records game start, finish, abandon, share and the sign-up funnel, with an in-memory
   per-tab session id and no new cookie or storage. This is the source of truth for activation, games per session,
   share rate and abandonment. [I]
2. **Vercel Web Analytics (Hobby).** Page views, referrers, countries and devices for free. It is cookieless, and
   collection pauses at the cap instead of charging. Custom events are not available on Hobby, so it only answers
   "where do visitors come from and which pages do they land on". [S]/[I]
3. **Search Console.** Already wired in `scripts/seo/`. Turn the existing phase-2 query data into a weekly ticket
   routine with thresholds that suit a small site. [S]/[I]

**Do not install:** GA4, Microsoft Clarity, Hotjar-style replay, PostHog, or self-hosted Plausible/Umami. Reasons in §1.

**First five actions (in order):**
1. **Owner:** confirm which country's law applies. `src/configurations/legal.ts` names the operator in Romania,
   while the brief says the Netherlands. That decides whether any analytics exemption from consent exists (§1.2). [S: repo]
2. Add **spoiler-free share results** to the daily games (Wordle, Contexto) and then to every game's end screen,
   with a link back to the game. Today only the hidden SuperDraft has "Share result" (§4, repo). This is the
   growth lever with the best evidence behind it. [S]/[I]
3. Build the **first-party event table and endpoint** with the taxonomy in §2: ~20 events, first-party, no
   identifiers for guests, 13-month retention. The Privacy Policy and `docs/legal/RECORD_OF_PROCESSING.md` must be
   updated in the same change. [I]
4. **Owner:** enable **Vercel Web Analytics** for the frontend project (a dashboard click, Hobby, free), with the
   Privacy Policy line updated first. The policy currently says "There are no third-party analytics" and "We do not
   use … any analytics service". [S: repo]
5. Start the **weekly Search Console routine** (§3). Run phase 2 (`--areas indexing,onpage`) weekly, lower the
   OP-11 thresholds or widen the window to 90 days for a site this small, and add two missing flags:
   cannibalisation and "query without a page". [I]

**Postpone:** ads (until roughly 30–50k page views a month **and** the open legal items are done, §5), session
replay and heatmaps, Speed Insights (10k data points a month, and phase 2 already reads PageSpeed/CrUX),
programmatic team or player pages (§4), and Instagram automation beyond a manual Reels test (§6).

---

## 1. Product analytics on a zero budget

### 1.1 Options compared

| Option | Free limits (checked 2026-12-07) | Consent banner in the EU? | What it can answer | Effort in Next.js 16 | Surprise-cost risk |
|---|---|---|---|---|---|
| **Vercel Web Analytics, Hobby** | 50,000 events/month shared across all projects; reporting window 1 month; Hobby cannot buy more, so collection **pauses** (resumes next cycle / after 7 days) [S] | No cookies; visitors identified by "a hash created from the incoming request" [S]. Not a cookie, but the beacon is still sent by script (see 1.2) [I] | Page views, referrers, UTM, country, device, OS, top pages. **No custom events on Hobby** (Pro/Enterprise only) [S], so no funnels, retention or clicks | `@vercel/analytics` `<Analytics />` in `src/app/layout.tsx` plus the dashboard toggle; ~15 min [P] | None on Hobby: it pauses rather than bills [S]. Upgrading to Pro is a money decision |
| **Vercel Speed Insights, Hobby** | 10,000 data points/month; the reporting window varies between doc versions (24 h vs 7 days) [S] | Same reasoning as Web Analytics [I] | Real-user Core Web Vitals per route | `<SpeedInsights />` [P] | Pauses at the cap [S]. Low value here: SEO phase 2 already reads PSI/CrUX [S: repo] |
| **PostHog Cloud (EU)** | 1M analytics events, 5k session replays, 1M feature-flag requests, 1,500 survey responses a month; 1 project; 1-year retention; **free plan is capped at the limits** and needs no card [S] | With cookies, yes. `cookieless_mode: "always"` stores nothing on the device, but PostHog itself says a banner may still be needed, and its hash uses the IP and user agent [S]. Replay needs consent [P] | Everything: funnels, retention, paths, replay, flags, surveys | `posthog-js` provider plus a consent hook; a few hours [P] | Low while on the free plan. Adding a card for pay-as-you-go removes the cap [S]. Adds a new processor (US company, EU region) [I] |
| **Google Analytics 4** | Free standard property; user-level retention 2 or 14 months [S]. Thresholding and sampling on small properties [P] | **Yes.** Google requires consent signals for EEA users (consent mode v2) [S]. In the EU, GA without consent is the textbook case regulators act on [P] | Funnels and retention (exploration reports), events, Search Console link | gtag or GTM, a consent-mode v2 default, and a CMP [P] | No money, but the CMP, legal text and data transfer to Google make it heavy for this site [I] |
| **Microsoft Clarity** | Free forever, "no traffic limits", no site limit; recordings kept 30 days, heatmaps 13 months [S] | **Yes.** Since 2025-10-31 Clarity enforces consent signals for EEA/UK/CH visitors, with Consent Mode on by default there [S], so it collects little EEA data without a banner [I] | Heatmaps, session replay, rage/dead clicks, scroll depth | One script plus the Consent API [S] | None in money. Recording a young audience's sessions is a DPIA-grade risk [I] |
| **Umami, self-hosted or Cloud** | Cloud "Hobby" is free with 6-month retention per Umami's FAQ; the volume (~100k events) comes from a third party only [S] | Cookieless by design [P]; the same script caveat as Vercel [I] | Page views, custom events, simple funnels and retention (recent versions) [P] | Self-host = one more service (it could run on Vercel + the existing Postgres) [I] | Self-hosting has a time and maintenance cost; Cloud plan terms were not confirmed [S] |
| **Plausible CE, self-hosted** | Free software, but it needs Postgres + **ClickHouse** (~2 GB RAM, SSE 4.2) [S] | Cookieless [P] | Page views, goals, simple funnels [P] | A VPS is needed, which **costs money** [I] | **Yes**: there is no free host for ClickHouse [I]. Plausible Cloud is paid [P] |
| **First-party event table (Django + Supabase Postgres)** | Inside the existing Supabase and Vercel free tiers. ~20 events × a few thousand plays/month is a few MB [I] | No third party and no new cookie. If the client generates no identifier, nothing is stored on the device [I]. The policy and record of processing still need a row [S: repo] | Exactly what the taxonomy asks: activation, abandon index, share rate, games per session, sign-up funnel, retention of signed-in players [I] | One model, one throttled endpoint (`log_session` is the template), one `track()` helper, one nightly rollup (`rollup.py` is the template) [S: repo] | None. Watch Supabase's free database size [I] |

Sources: [Vercel WA pricing](https://vercel.com/docs/analytics/limits-and-pricing) ·
[Vercel custom events](https://vercel.com/docs/analytics/custom-events) ·
[Vercel WA privacy](https://vercel.com/docs/analytics/privacy-policy) ·
[Vercel Hobby plan](https://vercel.com/docs/plans/hobby) ·
[Speed Insights limits](https://vercel.com/docs/speed-insights/limits-and-pricing) ·
[PostHog pricing](https://posthog.com/pricing) · [PostHog FAQ](https://posthog.com/faq) ·
[PostHog cookieless tracking](https://posthog.com/docs/privacy/cookieless-tracking) ·
[GA4 data retention / 360 limits](https://support.google.com/analytics/answer/11202874) ·
[Google EEA consent resources](https://support.google.com/google-ads/answer/14625550) ·
[Clarity consent mode](https://learn.microsoft.com/en-gb/clarity/consent-mode) ·
[Clarity FAQ](https://learn.microsoft.com/en/clarity/faq) ·
[Clarity data retention](https://learn.microsoft.com/zh-tw/clarity/data-retention) ·
[Umami Cloud FAQ](https://umami.is/docs/cloud/faq) ·
[Plausible vs Umami self-hosting (third party)](https://dev.to/selfhostingsh/plausible-vs-umami-which-analytics-tool-3595).

### 1.2 Consent: what actually decides it

- **The rule.** Article 5(3) of the ePrivacy Directive requires consent to store or read information on the user's
  device unless it is strictly necessary for the service the user asked for. EDPB Guidelines 2/2023 (final v2.0,
  adopted 2024-10-07) widened what counts as "gaining access": pixels, local storage and script-triggered sends,
  not only cookies. [S: [EDPB 2/2023 v2](https://edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf);
  the PDF itself was not opened, so the detail on pixels and scripts is from my knowledge of the text: [I]]
- **National exemptions differ.** The Netherlands (Telecommunicatiewet art. 11.7a(3)(b)) exempts analytics cookies
  with "little or no" privacy impact. The GDPR still applies, and the AP decides case by case.
  [S: [Kamerstuk 32549-39](https://zoek.officielebekendmakingen.nl/kst-32549-39.html),
  [ICTRecht factsheet](https://www.ictrecht.nl/hubfs/Kennisdocumenten/Factsheets/Factsheet%20-%20Cookies.pdf)]
  France's CNIL exempts audience measurement only on the publisher's behalf, under conditions; most big analytics
  products fall outside it (guidance updated 2025-07-04). [S: [CNIL](https://www.cnil.fr/fr/solutions-pour-la-mesure-daudience)]
  Romania's Law 506/2004 is the law the repo's legal docs work under (`docs/legal/OPEN_ITEMS.md` item L1). To my
  knowledge it has no analytics exemption. [I, not verified]
- **What follows for this site.** [I]
  - A **first-party server log of actions the user already takes** (a finished game is already POSTed to
    `/trivia/log-session/`) is the safest ground. It stores nothing on the device and involves no third party.
  - A **cookieless beacon** (Vercel WA, Umami, Plausible) is how most EU sites run without a banner today [P]. Under
    EDPB 2/2023 it is defensible but not airtight. It is the residual risk the owner accepts by enabling Vercel WA.
  - Anything that **stores an identifier** (GA4, Clarity, PostHog with persistence, or a guest id in localStorage
    for analytics) needs consent. The existing `nba-mg:wordle-device-id` is justified in the Privacy Policy as
    strictly necessary for the daily limit, so it **must not be reused** for analytics (purpose limitation). [S: repo]/[I]
- **Consequence for retention.** Guest D1/D7 retention cannot be measured per person without consent. Two ways
  around it [I]:
  1. Measure D1/D7 on **signed-in players**. `DailyActivity` and `GameSession.user` already hold this.
  2. For guests, send the **local streak count** (a feature value the player sees, kept for the streak feature) as
     an event property. "Share of guest game starts with `local_streak ≥ 2`" is a retention proxy with no identifier.
     This holds only if the guest streak is a real, visible feature: today streaks are account-only
     (`src/store/award.ts`).

### 1.3 Recommended stack and what not to install

- **Install:** the first-party event table, Vercel Web Analytics (Hobby), and the existing Search Console pipeline. [I]
- **Optional later:** Speed Insights, but only when a performance question appears that PSI/CrUX cannot answer. [I]
- **Not now:** GA4 (needs a CMP and consent; small properties get thresholding; it adds Google as an analytics
  controller to a policy that promises none). Clarity (consent enforced in the EEA since 2025-10-31, and replays of a
  young audience). PostHog (a good tool, but a new processor and a banner for what an SQL table answers at this
  volume; reconsider above ~10k weekly players). Plausible CE (ClickHouse needs a paid server). [S]/[I]
- **Reading the data from agents:** this session's Vercel MCP exposes `count_pageviews` / `aggregate_pageviews`, so a
  scheduled agent could read Web Analytics without a new key once it is enabled. Django events can be read through
  an admin-only endpoint, the same pattern as `admin_users_api.py`. [S: tool list]/[I]

---

## 2. Event taxonomy and the metrics that matter

**Conventions** [P]/[I]: `object_action` in snake_case. Every event carries `game`, `mode` (`single|match|friend`),
`surface` (`home|game|profile|room`), `is_guest`, `sid` (a random id kept **in memory** per tab, not stored),
`ts` (server time), `country` (from `x-vercel-ip-country`, as `users.activity` already does), `ref_class`
(`search|direct|social|share|internal`, worked out from `document.referrer` and a `?s=` share parameter, with no raw
URL stored). The user id is attached server-side only for signed-in players. No free text, no answers (answers
already go to `GuessLog`).

| # | Event | Key properties | Why it matters |
|---|---|---|---|
| 1 | `page_landed` | `path`, `ref_class`, `is_first_page_of_sid` | Sessions and their sources (Vercel WA covers this too; keep it for joins) |
| 2 | `game_opened` | `game`, `entry` (`card|direct|share_link|related_link`) | Which games pull, and which entry points |
| 3 | `game_started` | `game`, `difficulty`, `daily` (bool) | Start rate = started / opened |
| 4 | `question_answered` | `game`, `q_index`, `correct` (bool), `ms_to_answer` | Difficulty curve; sample it or send only `q_index` milestones if volume grows |
| 5 | `game_finished` | `game`, `score`, `max_score`, `duration_ms`, `q_count` | Completion; can piggyback on `log-session` |
| 6 | `game_abandoned` | `game`, `q_index`, `duration_ms`, `reason` (`navigate|tab_hidden_60s|restart`) | Where players quit (sent with `navigator.sendBeacon` on `pagehide`) |
| 7 | `game_replayed` | `game`, `prev_score` | Depth of engagement |
| 8 | `next_game_clicked` | `from_game`, `to_game`, `slot` | Cross-game discovery (internal links also help SEO) |
| 9 | `daily_completed` | `game` (`wordle|contexto`), `solved`, `guesses` | The daily habit |
| 10 | `daily_locked_seen` | `game` | Demand after the daily is used up: a signal for an archive or practice mode |
| 11 | `share_clicked` | `game`, `channel` (`native|clipboard|x|whatsapp`), `score_band` | Share rate |
| 12 | `share_landed` | `game` (from `?s=` on arrival) | Closes the viral loop: K-factor ≈ share_landed / players |
| 13 | `signup_prompt_seen` | `trigger` (`after_game|leaderboard|streak|guest_points`), `game` | Top of the sign-up funnel |
| 14 | `signup_started` | `method` (`email|google`), `trigger` | |
| 15 | `signup_completed` | `method`, `trigger`, `guest_points_carried` | Activation into an account |
| 16 | `login_completed` | `method` | Returning signed-in players |
| 17 | `streak_extended` | `days`, `freeze_used` | Habit strength (accounts; guests via `local_streak`) |
| 18 | `room_created` | `game`, `kind` (`friend|match`) | Multiplayer as a viral loop |
| 19 | `room_invite_shared` | `game`, `channel` | Invites are the multiplayer share |
| 20 | `room_joined` | `game`, `via` (`link|code|queue`), `is_guest` | Invite conversion |
| 21 | `room_match_finished` | `game`, `players`, `duration_ms` | Multiplayer completion |
| 22 | `leaderboard_viewed` | `scope` (`weekly|all|friends`) | Competition as a retention hook |
| 23 | `feedback_sent` / `question_reported` | `game` | Already stored (`Feedback`, `QuestionReport`); just count them |

**Metrics that predict growth for a casual daily-game site** (definitions [I]; that these are the right levers is [P]):

| Metric | Definition | Why | First target [I] |
|---|---|---|---|
| **Activation rate** | sessions with ≥1 `game_finished` / sessions with `page_landed` | A landing that never plays is wasted SEO | >40% on game pages |
| **Games per session** | `game_finished` / sessions with ≥1 finish | Depth; feeds ad inventory later | ≥2 |
| **D1 / D7 retention** | signed-in players active on day N after first play; guests via the `local_streak` proxy | The habit; a daily game lives or dies here | D1 ≥25%, D7 ≥10% (a casual web benchmark, [P]) |
| **Daily-completion share** | `daily_completed` / unique sids that opened a daily | Strength of the Wordle/Contexto loop | rising week on week |
| **Share rate** | sessions with `share_clicked` / sessions with a finish | The Wordle mechanism | 5–10% of finishing sessions |
| **Viral return** | `share_landed` per `share_clicked` | Share-card quality | >0.3 |
| **Sign-up conversion** | `signup_completed` / `signup_prompt_seen` | Accounts give retention data and friends | 3–8% |
| **Abandon index** | the median `q_index` of `game_abandoned`, per game | Finds a broken or too-hard question set | |
| **Organic search click share** | GSC clicks / sessions with `ref_class=search` cross-checked against Vercel WA referrers | Health of the main acquisition channel | trend, not a target |

---

## 3. Search Console as a growth loop

### 3.1 What the API exposes [S]
- **Search Analytics** (`searchanalytics.query`): dimensions `query`, `page`, `country`, `device`,
  `searchAppearance`, `date`, and since April 2025 `hour` (with `dataState: HOURLY_ALL`, up to 10 days back).
  `rowLimit` 1–25,000, paging with `startRow`. A cap of about **50,000 rows per day per site per search type**. The
  API returns "top rows", not every row.
- **Freshness:** `dataState: final` (the default; what `gsc-client.mjs` uses) or `all` (fresh, partial; a metadata
  field marks the first incomplete date). Final data lags 2–3 days [S: repo README]. History is 16 months [P].
- **Anonymised queries:** queries issued by fewer than "a few dozen users" over 2–3 months are hidden. Across
  Ahrefs' dataset they make up ~46–47% of clicks (2022 and April 2025 studies), so **query-level analysis never
  sums to page totals**. On a small site the hidden share is likely higher. [S]/[I]
- **Quotas:** URL Inspection 2,000/day and 600/min per site (the repo already budgets 200 a run). Search Analytics
  is limited by load quotas (10-minute and daily). Page × query over long ranges is the most expensive request.
- **Sitemaps** list and submit (already used).

Sources: [query reference](https://developers.google.com/webmaster-tools/v1/searchanalytics/query) ·
[usage limits](https://developers.google.com/webmaster-tools/limits) ·
[hourly data](https://developers.google.com/search/blog/2025/04/san-hourly-data) ·
[data deep dive](https://developers.google.com/search/blog/2022/10/performance-data-deep-dive) ·
[all your data](https://developers.google.com/webmaster-tools/v1/how-tos/all-your-data) ·
[Ahrefs anonymised queries](https://ahrefs.com/blog/gsc-anonymized-queries/).

### 3.2 What already exists (do not duplicate) [S: repo]
`scripts/seo/lib/gsc-client.mjs` `analytics()` pulls 28 days, `dataState: final`, `rowLimit: 25000`, with the
credentials `GOOGLE_SEO_CLIENT_ID` / `GOOGLE_SEO_CLIENT_SECRET` / `GOOGLE_SEO_REFRESH_TOKEN` (OAuth, scope
`webmasters`, property `sc-domain:swishquest.com`). Phase 2 (`run.mjs --areas indexing,onpage`, opt-in; the
schedule runs phase 1 only) writes page × query to the private `gsc-analytics-pq.json`. OP-11 flags pages as
`low-ctr` (≥100 impressions, CTR <2%), `striking` (position 8–20, ≥50 impressions) and `mismatch` (the top query
shares no word with the primary keyword in `keyword-map.json`). The `seo` agent turns these into Notion cards.
**Privacy rule:** queries and numbers never reach the public repo, logs, Slack or artifacts, only Notion card
bodies. A marketing agent must follow the same rule.

### 3.3 Weekly routine (Mondays, after the SEO run) [I]
1. **Pull** 90 days instead of 28 (`--days 90`; the thresholds above are too high for ~13 indexed pages), with
   dimensions `page,query`, plus a `query,country` pull for language and market questions.
2. **Striking distance:** position 8–20 and ≥10 impressions over 90 days → a content card for the matching page
   (a how-to-play section, FAQ text answering the query, internal links from the home page and related games).
3. **Low CTR:** ≥30 impressions, position ≤10, CTR below half the median for that position band → a title and
   description rewrite card (the OP-02/OP-03 path already exists).
4. **Query without a page:** a query with ≥10 impressions whose words match no `keyword-map.json` entry (e.g. an
   unknown game name or a team-quiz phrasing) → an "idea" card for the owner, never an automatic page. Each one
   is a product decision (§4, scaled content).
5. **Cannibalisation:** one query with impressions on ≥2 URLs, where neither has >80% of them → a card to pick one
   page and point the other at it with internal links and copy (never a rename: OP-07).
6. **Track:** per card, the page's clicks, impressions and average position 28 days after the ship date (Notion
   body only).
7. **Budget:** at most 3 marketing SEO cards a week, on top of the seo agent's 5-card budget, deduplicated by
   fingerprint against open `OP-*` cards.

Items 4 and 5 are new flags. They belong in `onpage-checks.mjs` next to OP-11, not in a second script.

---

## 4. Growth channels: evidence vs opinion

**Evidence** [S]:
- **Wordle.** Players typed out emoji grids by hand. Wardle then built a spoiler-free "copy result" button, and the
  game took off in December 2021. Secondary sources cite ~90 players in November 2021 and 300,000+ in early January
  2022. One shared puzzle a day was chosen on purpose: "a sense of scarcity", and "you all played the same word on
  the same day". No app, no registration, no ads at launch.
  ([Game Developer, GDC 2022](https://www.gamedeveloper.com/marketing/josh-wardle-reflects-on-the-the-unconventional-road-to-wordle-s-success),
  [Wikipedia](https://en.wikipedia.org/wiki/Wordle),
  [Sprout Social](https://sproutsocial.com/insights/?p=157355),
  [Axios](https://www.axios.com/2022/03/25/wordle-wordlist-josh-wardle-gdc))
- **Immaculate Grid (sports trivia).** A side project launched in April 2023. A friend posted it on Reddit, then a
  baseball Twitter account with 150k+ followers picked it up. Sports Reference bought it in July 2023 and added
  basketball and other sports grids, and many copycats followed.
  ([SI](https://www.si.com/mlb/2023/07/11/immaculate-grid-origin-story),
  [Sports Reference](https://www.sports-reference.com/blog/2023/07/sports-reference-acquires-immaculate-grid),
  [Wikipedia](https://en.wikipedia.org/wiki/Immaculate_Grid))
- **Google policies.** Since March 2024, "scaled content abuse" covers many pages made mainly to rank, "whether
  generative AI, manual means or a mix". There was a broad spam update from 2025-08-26 to 2025-09-22.
  ([Google, March 2024](https://developers.google.com/search/blog/2024/03/core-update-spam-policies),
  [spam policies](https://developers.google.com/search/docs/advanced/guidelines/malicious-behavior),
  [SEL on the August 2025 spam update](https://searchengineland.com/google-august-2025-spam-update-done-rolling-out-461560))
- **Reddit.** The site rules forbid "repeated, unwanted or unsolicited" self-promotion, and each subreddit's own rules
  are stricter. The 10% rule is a community norm, not a coded limit.
  ([Redship guide (third party)](https://redship.io/blog/reddit-self-promotion-rules-2026))

**Common practice / opinion** [P]: daily games grow through group chats (WhatsApp, Discord, iMessage), where the share
grid is the ad. Sports trivia rides news moments (trade deadline, All-Star, playoffs). Team subreddits and fan
Discords tolerate a new game posted once by a real participant, but r/nba's rules on self-promotion must be read
before posting (not checked here).

**What I expect for a site this size** [I]:
- **Will work:**
  1. **Share cards** on Wordle and Contexto first, then on every end screen, with a link carrying `?s=<game>`. This
     is the single biggest gap: the repo has share text only in the hidden SuperDraft.
  2. **The daily habit.** Two daily games already exist. Make the "come back tomorrow" state explicit (a countdown
     and a visible guest streak) and add a third daily, e.g. a daily Career Path or Who Are Ya.
  3. **SEO on game-intent queries** already in the keyword map ("nba wordle", "guess the nba player", "nba
     tic tac toe"). These queries are owned by a handful of small sites, which a 13-page site can compete with.
  4. **Hand-posting** in 3–5 communities (team subreddits, NBA Discords, r/WebGames-style subreddits) once the share
     card exists, so people who try the game have something to pass on.
- **Will not work, or is risky:**
  - Mass team or player pages ("Lakers trivia", "LeBron quiz") generated from templates with no unique playable
    content. That is the scaled-content pattern, and on a young domain it risks the whole site.
  - **Per-team pages are fine only if each is a real game**, e.g. a daily grid restricted to one franchise, with its
    own questions written through the question writer, and added a few at a time.
  - Instagram follower growth with static posts (§6), and any paid acquisition (excluded by the budget).

---

## 5. Ads readiness

**Eligibility and approval** [S]: you must be 18+, control the site, have original content that you own, and follow
the program policies. "Low value content" (thin, copied or lightly edited AI text) is the usual rejection reason.
Google states no minimum domain age or page count; forum reports of new sites being rejected are anecdotal.
([eligibility](https://support.google.com/adsense/answer/9724),
[low value content](https://support.google.com/adsense/answer/10015918)) [I]: a games site whose pages are mostly an
interactive widget looks thin to a reviewer unless each game page has real text (how to play, scoring, tips). Phase 2's
OP-05/OP-06 already push for this.

**EEA consent** [S]: since 2024-01-16 (EEA/UK) and 2024-07-31 (CH), personalised ads need a **Google-certified CMP
integrated with IAB TCF**. Without one, only non-personalised or limited ads serve. Google's own CMP (Privacy &
messaging, CMP ID 300) is certified, and the repo records it as free (`docs/legal/OPEN_ITEMS.md` A2). Other free
certified options: Cookiebot free (≤50 subpages, one domain, limited customisation) and Cookie Information free (up
to 25,000 page views). Whether their free tiers include TCF varies, so check before choosing.
([requirements](https://support.google.com/adsense/answer/13554116),
[certified CMPs](https://support.google.com/adsense/answer/13554020),
[Google CMP](https://support.google.com/adsense/answer/16918505),
[Cookiebot](https://www.cookiebot.com/us/tcf),
[Cookie Information](https://www.exchangewire.com/blog/2024/11/26/cookie-information-releases-the-best-free-plan-on-the-market/))
[I]: keep Google's CMP. It is already wired (`googlefc`, `PrivacySettingsButton.tsx`).

**ads.txt** [S: repo]: `src/app/ads.txt/route.ts` serves `google.com, pub-…, DIRECT, f08c47fec0942fa0` once
`NEXT_PUBLIC_ADSENSE_PUB_ID` is set, and returns 404 until then. Done.

**Placement policy for games** [S]: no ads near play or navigation buttons, game windows or drop-downs. Older Google
guidance says ads should be ≥150 px from a game, or gameplay pages should have none. No ad may be shown for a set time
before the game can be played (pre-roll). Accidental-click layouts are violations even when unintended. Full-screen
and rewarded ads in web games are only allowed through the **H5 Games Ads** beta (Ad Placement API, `adBreak()` at
natural pauses).
([placement policies](https://support.google.com/adsense/answer/1346295),
[games guidance](https://support.google.com/adsense/answer/2768340),
[Ad Placement API](https://developers.google.com/ad-placement/apis),
[H5 Games Ads](https://adsense.google.com/start/h5-games-ads/))

**Layout shift** [S]: reserve the slot in **CSS** (`min-height`/`min-width`), not JS. Reserving the largest size
removes CLS at the cost of blank space, and the most common size is the usual compromise. Do not shrink the slot to the
creative, collapse empty slots only with care, and keep fluid slots below the fold.
([GPT: minimise layout shift](https://developers.google.com/publisher-tag/guides/minimize-layout-shift),
[web.dev CLS](https://web.dev/optimize-cls/))

**Revenue, honestly:**
- The repo's choice of non-personalised ads for everyone (`AdsLoader.tsx`, a deliberate decision for a young
  audience) costs a lot. Google's own 2019 experiment measured −52% average programmatic revenue without cookies.
  [S: [Google study](https://services.google.com/fh/files/misc/disabling_third-party_cookies_publisher_revenue.pdf)]
- No credible public RPM figure exists for "casual games, EU". [S: none found]
- [I] My working assumption is **€0.5–2 per 1,000 page views** for non-personalised display ads on a casual games
  audience with an EU/US mix. At today's traffic (likely hundreds to low thousands of sessions a month) that is
  **under €5 a month**, while the legal items already open (lawyer review L1–L7 and operator registration, both
  money decisions in `OPEN_ITEMS.md`) and the UX cost (a consent message for every EEA visitor, ad space on mobile
  game screens) start on day one.
- [I] **Ads become worth it at about 30–50k page views a month** with ≥2 games per session. Below 10k sessions a
  month they cost more in growth than they earn.

**Alternatives** [S]: Mediavine **Journey** now starts at 1,000 sessions a month (from 2026-01-15; check whether it
still requires WordPress, which it historically did [I]). Raptive needs 25,000 page views a month, and at
25k–100k ≥50% of traffic must come from the US/CA/UK/AU/NZ. **Ezoic** requires 250k for sites added after
2026-02-19. ([Mediavine](https://www.mediavine.com/?p=19304), [Raptive](https://help.raptive.com/hc/en-us/articles/360032840891-How-do-I-apply-to-Raptive),
[Ezoic](https://support.ezoic.com/kb/article/getting-started-ezoics-requirements))
Direct affiliate links (tickets, jerseys, NBA League Pass) [P] are a poor fit for an audience of 13+ with
non-personalised ads, and each programme needs its own account and tax data [I].

**What "ads ready" should mean in code today, without a publisher id** [I]:
- Already done [S: repo]: the build-time flag `NEXT_PUBLIC_ADS_ENABLED`, `AdsLoader` with `requestNonPersonalizedAds = 1`
  set before the tag, the `googlefc` revocation button, the conditional `ads.txt`, and Privacy Policy text marked
  "not live yet". The DPIA lives in `docs/legal/DPIA-ADS.md`.
- Still missing:
  1. An `<AdSlot name size>` component that renders **nothing** with the flag off and a CSS-reserved box with it on.
  2. A placement map: home between sections, and game pages below the end-of-game panel and how-to-play text only,
     ≥150 px from any game control, never inside the game shell. Add it as a rule in
     `docs/GAME_DESIGN_CONSTRAINTS.md`.
  3. A ui-check that turns the flag on with a dummy id and asserts CLS = 0 and the slot distance on all 7 viewports.
  4. An `adBreak()`-ready hook point between games, which does nothing until H5 Games Ads approval.

---

## 6. Instagram, briefly

- **Reach to non-followers** [S]: Reels are the recommended surface. **Trial reels** are shown to non-followers first,
  and the creator decides later whether followers see them (since December 2024; secondary sources say public
  accounts with 1,000+ followers from July 2025). Instagram said recommendations favour original content over
  aggregators and no longer favour large accounts. Secondary sources attribute watch time, likes per reach and
  **sends per reach** (DM shares) as top signals to Mosseri.
  ([Instagram trial reels](https://creators.instagram.com/blog/instagram-trial-reels),
  [Meta newsroom](https://about.fb.com/news/2024/12/trial-reels-try-content-non-followers/),
  [Engadget on originality](https://www.engadget.com/instagrams-algorithm-overhaul-will-reward-original-content-and-penalize-aggregators-130018977.html))
- **Formats for a trivia brand** [P]/[I]: 15–30 s Reels where the hook is the question ("Name the player from his
  career path" with a pause), the answer at the end, and the site in the caption and on screen. Carousels where the
  last slide is the answer (people save and send them). Stories with polls for followers.
- **Automation for free** [S]: the Content Publishing API (Instagram API with Instagram Login or Facebook Login)
  publishes images, videos, Reels and carousels to a **professional** account. Meta's docs give 100 posts per
  rolling 24 h in one place and 50 in another, plus 400 containers a day. Media must be at a public URL. Insights
  are readable through the same API.
  ([content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/),
  [publishing limit](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit))
- [I]: automate the **rendering** (a question card or Reel from existing game data) and the **publishing**, but have
  the owner approve each post. Questions only come from the question writer (CLAUDE.md "Game data"), so an agent
  may reuse live questions but never invent new ones. Do a manual 4-week Reels test before building anything.

---

## What exists in the repo today

| Area | What exists | Where |
|---|---|---|
| SEO agent | Weekly indexing run (Mondays), post-deploy audit, ledger, IndexNow, Notion cards, `owner-actions.md` (no open owner actions on the 2026-11-30 run) | `docs/seo/README.md`, `.claude/agents/seo.md`, `.claude/skills/seo/SKILL.md`, `scripts/seo/` |
| Search Console | OAuth refresh token, `GOOGLE_SEO_CLIENT_ID/_SECRET/_REFRESH_TOKEN`, property `sc-domain:swishquest.com`, inspections (budget 200), Search Analytics 28 days `final`; phase 2 OP-11 flags (opt-in) | `scripts/seo/lib/gsc-client.mjs`, `scripts/seo/config.json`, `scripts/seo/CHECKS.md` |
| Keyword map | 12 pages with a primary query and related queries | `scripts/seo/keyword-map.json` |
| Optional key | `PSI_API_KEY` for PageSpeed in phase 2 | `docs/seo/README.md` |
| First-party play data | `GameSession` (every finished play, guests as `user=None`, kept 730 days) → nightly `GameDailyStats` (plays and players per game, day and mode) | `backend/trivia/models.py`, `views.py` `log_session`, `questions/rollup.py` |
| Answer data | `GuessLog` (30 days), `QuestionStats`, `WrongAnswerStats` | same |
| Time on site | `DailyActivity` (signed-in only: seconds and country per day, 365 days) via `useActivityTracker` → `POST /api/activity/`; admin Users tab | `backend/users/activity.py`, `src/hooks/useActivityTracker.ts`, `admin_users_api.py` |
| Third-party analytics | **None.** No gtag, PostHog, Plausible, Umami, Clarity or `@vercel/analytics` in `src/` or `package.json`. The Privacy Policy says so explicitly | `src/app/privacy/page.tsx` §1, §5, §11 |
| Consent | No cookie banner. Sign-up Terms consent only (`users/consent.py`). Storage listed as strictly necessary in Privacy §11 | |
| Ads | Off by default: `ads.ts` flag, `AdsLoader.tsx` (NPA for all), `PrivacySettingsButton.tsx` (Google CMP revocation), `/ads.txt` route; legal pre-launch list A2 open | `src/configurations/ads.ts`, `src/components/`, `src/app/ads.txt/route.ts`, `docs/legal/OPEN_ITEMS.md`, `docs/legal/DPIA-ADS.md` |
| Share | "Share result" only in SuperDraft (hidden). None in Wordle, Contexto or any visible game | `src/Game Renderers/SuperDraft.tsx` |
| Streaks | Account streak with freezes and bonus; none for guests | `src/store/award.ts`, `backend/trivia/awarding.py` |
| Daily games | Wordle and Contexto (one play per Paris day, server-gated) | `src/utils/wordleDaily.ts`, `GameUtils.tsx` |
| Sitemap | Home + 11 visible games + `/privacy` + `/terms` | `src/app/sitemap.ts` |
| CSP | None yet (`next.config.ts` comment), so third-party scripts are not blocked today | `next.config.ts` |
| Law | Operator address and governing law: **Romania** | `src/configurations/legal.ts` |

---

## Owner decisions needed

| # | Decision | Needs | Cost |
|---|---|---|---|
| 1 | **Which law applies**: `legal.ts` says Romania, the brief says the Netherlands. This decides whether any analytics exemption exists and whose regulator matters | the owner's answer; `legal.ts` follows | none |
| 2 | Approve the **first-party event table**: a new processing purpose, so a Privacy Policy row, a record-of-processing row and a retention period (proposed 13 months raw, aggregates kept). Check whether it counts as a "significant change" under the 14-day notice promise (Privacy §15) | approval of the wording | none |
| 3 | **Enable Vercel Web Analytics** (dashboard → project → Analytics → Enable) after the policy says "Vercel counts page views for us without cookies". Hobby pauses at 50k events; upgrading to Pro would be a money decision | a dashboard click | free on Hobby |
| 4 | Turn on **phase 2 in the weekly SEO schedule** (`--areas indexing,onpage`) and accept 90-day windows and lower OP-11 thresholds | approval | none |
| 5 | **Share cards**: approve the share text format and the `?s=` parameter (canonical stays clean) | approval | none |
| 6 | **Instagram**: create or convert a professional account; a Meta developer app only if publishing is to be automated | an account; app credentials as secrets | free |
| 7 | **Ads**: no launch date until the traffic threshold in §5. Still open from before: AdSense account (18+, payee and tax details), lawyer review L1–L7 and Terms (a)–(f), operator registration | accounts and payment profile | lawyer and registration **cost money** |
| 8 | **Not to install**: GA4, Clarity, PostHog, self-hosted Plausible. Confirm, so the agents do not propose them again | confirmation | none (Plausible would need a paid server) |

---

## Sources not reachable

- **WebFetch was blocked** for `vercel.com` and `posthog.com` (DNS refused by this session's network policy, so they
  are not on its allow-list). I did not try other vendor hosts directly. Every vendor figure above comes from
  search-engine extracts of the vendors' own pages on 2026-12-07, not from the rendered page. Re-check before relying on them:
  - Vercel Web Analytics: the 50k Hobby figure (an older changelog said 2,500) and the pause and resume rule.
  - Speed Insights: the Hobby reporting window (24 h vs 7 days).
  - PostHog: free-plan caps and cookieless mode.
  - Umami Cloud Hobby: event volume (only a third party gives one).
  - Instagram: the publishing cap (50 vs 100).
  - Mediavine Journey: the platform requirement.
- **Not found:** a published RPM benchmark for casual games sites in the EU, r/nba's current self-promotion rule, the
  AP's current analytics-cookie page, the CNIL conditions list (only the July 2025 announcement), and the EDPB
  2/2023 v2 text on pixels and script-triggered sends (the PDF was located but not opened).
- **Not checked:** whether Google's CMP is still free (taken from the repo's own record), CookieYes' free-tier TCF
  support, and GA4's current standard-property event and dimension limits.
