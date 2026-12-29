# Marketing: what the owner decides

Rewritten by the marketing run (`20261209-2330-mkt`, 2026-12-09); do not edit here. Answer in `docs/marketing/decisions.json`
(`status`: `approved` or `declined`, `answeredOn`, an optional `note`) or tell a Claude session "approve D5" / "decline D5".
A ticket that names an open decision is never filed; it is filed the first week after every decision it names is approved.

## Open decisions

### D7. Ads: confirm that no launch date is set until the switch-on conditions in docs/marketing/README.md (Ads) are met, and that the open pre-launch items stay with the owner (AdSense account with payee and tax details, lawyer review L1-L7 and Terms (a)-(f), operator registration).

- Why it matters: Ads earn very little at this traffic and add a consent message for every EEA visitor; the legal items are prerequisites, and two of them cost money.
- Cost: lawyer review and operator registration cost money; the AdSense account is free
- Waiting on it: no ticket yet
- Proposed: 2026-12-07 by research 2026-12-07

### D10. The footer's Privacy and cookie settings button needs Google's tag on the page it is clicked on. Choose: (a) show the button only on the home page and game pages where the tag loads, or (b) load Google's privacy message on every page (the Privacy Policy wording on where Google loads then changes).

- Why it matters: Without one of them, the button does nothing on the legal pages once ads are on, which fails the consent-withdrawal promise; ticket mkt-ads-consent-button waits for the choice.
- Cost: No cost; option (b) needs a policy wording change and possibly the 14-day notice.
- Waiting on it: `mkt-ads-consent-button`
- Proposed: 2026-12-09 by ads planner

## Setup the run is missing

- none: every source answered this run

## Answered

- D1 approved 2026-12-08: Which country's law applies to the site: Romania (as src/configurations/legal.ts and the legal docs say) or the Netherlands (as the marketing brief says)? (Legal text is right)
- D2 approved 2026-12-08: Approve the first-party event table as a new processing purpose: the event list in docs/marketing/tickets/mkt-events-backend.md, no identifier for guests (an in-memory per-tab id only), raw events kept 13 months, and the Privacy Policy and record-of-processing wording in mkt-events-privacy.md. Is it a significant change that needs the 14-day home-page notice (Privacy Policy, changes section)? (Yes, with the 14-day notice)
- D3 declined 2026-12-28: Enable Vercel Web Analytics on the Hobby plan for the frontend project (dashboard: project, Analytics, Enable), after the Privacy Policy line in mkt-vercel-analytics.md is live. (Declined by the owner on 2026-12-28 (approved 2026-12-08): finished games are enough for now. Do not propose it again; only "approve D3" brings it back.)
- D4 approved 2026-12-08: Run the SEO agent's phase 2 (on-page checks and the Search Console query view) in the weekly schedule (--areas indexing,onpage), with the 90-day window and the lower thresholds of mkt-seo-onpage-flags. (Yes use all.data needed then the agent analyseize, brainstorm, checks documentjoms what other are doing researched indpeneldy how to increase traffic one he comes with solution he should research it as well online maybe finding new stuff agent also does constant SEO and geo research to check improvements he can do new stuff)
- D5 approved 2026-12-08: Approve the share format: a spoiler-free result text (emoji grid or score line, no answer), the game name and a link carrying ?s=<game> (the canonical URL stays clean), shared through the phone's share sheet or the clipboard. (Yes but design with with specifi design skills platform with fable to match nicely out theme and fit any social and size)
- D6 approved 2026-12-08: Instagram: create or convert a professional account for Swish Quest, and start a manual four-week Reels test before anything is automated. (I already have Instagram account I want agent to fully generate the reels and me human Stefan review before post within a dajsbord or something and make from dashboard to post . The agents should also research best time to put a post given our target is also usa. I approve reel and then is agents job to schedule post, do it, then analyze comments, reach, then every week scans statistics , enagamen)
- D8 approved 2026-12-08: Confirm the do-not-install list: GA4, Microsoft Clarity, Hotjar-style session replay, PostHog, self-hosted Plausible or Umami.
- D9 approved 2026-12-08: Approve the ad placement map in mkt-ads-placement-map.md: home between sections, game pages only below the end-of-game panel and the how-to-play text, at least 150 px from any game control, never inside the game shell, nothing before a game can be played. (Yes but don't build it until ads are switched on)
