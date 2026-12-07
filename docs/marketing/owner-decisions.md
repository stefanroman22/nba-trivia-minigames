# Marketing: what the owner decides

Rewritten by the marketing run (first written by hand, 2026-12-07); do not edit here. Answer in `docs/marketing/decisions.json`
(`status`: `approved` or `declined`, `answeredOn`, an optional `note`) or tell a Claude session "approve D5" / "decline D5".
A ticket that names an open decision is never filed; it is filed the first week after every decision it names is approved.

## Open decisions

### D1. Which country's law applies to the site: Romania (as src/configurations/legal.ts and the legal docs say) or the Netherlands (as the marketing brief says)?

- Why it matters: It decides whether any analytics exemption from consent exists, whose regulator matters, and what the Privacy Policy and record of processing must say before any tracking ships. Every tracking ticket waits on it.
- Cost: none (answer only; if the operator moves country, legal.ts and the legal docs follow in their own change)
- Waiting on it: `mkt-events-privacy`, `mkt-vercel-analytics`
- Proposed: 2026-12-07 by research 2026-12-07

### D2. Approve the first-party event table as a new processing purpose: the event list in docs/marketing/tickets/mkt-events-backend.md, no identifier for guests (an in-memory per-tab id only), raw events kept 13 months, and the Privacy Policy and record-of-processing wording in mkt-events-privacy.md. Is it a significant change that needs the 14-day home-page notice (Privacy Policy, changes section)?

- Why it matters: Activation, games per session, share rate and the sign-up funnel cannot be measured without it; the policy today promises no analytics, so the wording must change first.
- Cost: none
- Waiting on it: `mkt-events-privacy`, `mkt-events-backend`, `mkt-events-client`
- Proposed: 2026-12-07 by research 2026-12-07

### D3. Enable Vercel Web Analytics on the Hobby plan for the frontend project (dashboard: project, Analytics, Enable), after the Privacy Policy line in mkt-vercel-analytics.md is live.

- Why it matters: Page views, referrers, countries and devices with no cookie. Hobby pauses collection at its monthly cap instead of charging; moving to Pro would be a money decision and is not asked here.
- Cost: free on Hobby; the dashboard click is the owner's
- Waiting on it: `mkt-vercel-analytics`
- Proposed: 2026-12-07 by research 2026-12-07

### D4. Run the SEO agent's phase 2 (on-page checks and the Search Console query view) in the weekly schedule (--areas indexing,onpage), with the 90-day window and the lower thresholds of mkt-seo-onpage-flags.

- Why it matters: The query data that tells which page to improve is only pulled in phase 2, which today runs only on demand.
- Cost: none (PageSpeed stays optional: PSI_API_KEY is free)
- Waiting on it: `mkt-seo-weekly-phase2`
- Proposed: 2026-12-07 by research 2026-12-07

### D5. Approve the share format: a spoiler-free result text (emoji grid or score line, no answer), the game name and a link carrying ?s=<game> (the canonical URL stays clean), shared through the phone's share sheet or the clipboard.

- Why it matters: Share cards are the growth lever with the best evidence for daily games (the Wordle story); the exact text is what people paste into group chats.
- Cost: none
- Waiting on it: `mkt-share-daily`, `mkt-share-all-games`
- Proposed: 2026-12-07 by research 2026-12-07

### D6. Instagram: create or convert a professional account for Swish Quest, and start a manual four-week Reels test before anything is automated.

- Why it matters: Reels are the surface that reaches non-followers; automation (a Meta developer app and its credentials) only pays off once a manual test shows interest.
- Cost: free (an account; app credentials as secrets only if automation follows)
- Waiting on it: no ticket yet
- Proposed: 2026-12-07 by research 2026-12-07

### D7. Ads: confirm that no launch date is set until the switch-on conditions in docs/marketing/README.md (Ads) are met, and that the open pre-launch items stay with the owner (AdSense account with payee and tax details, lawyer review L1-L7 and Terms (a)-(f), operator registration).

- Why it matters: Ads earn very little at this traffic and add a consent message for every EEA visitor; the legal items are prerequisites, and two of them cost money.
- Cost: lawyer review and operator registration cost money; the AdSense account is free
- Waiting on it: no ticket yet
- Proposed: 2026-12-07 by research 2026-12-07

### D8. Confirm the do-not-install list: GA4, Microsoft Clarity, Hotjar-style session replay, PostHog, self-hosted Plausible or Umami.

- Why it matters: So no agent proposes them again: each needs consent, a new processor or a paid server for what the event table answers at this size.
- Cost: none
- Waiting on it: no ticket yet
- Proposed: 2026-12-07 by research 2026-12-07

### D9. Approve the ad placement map in mkt-ads-placement-map.md: home between sections, game pages only below the end-of-game panel and the how-to-play text, at least 150 px from any game control, never inside the game shell, nothing before a game can be played.

- Why it matters: AdSense rejects or limits sites whose ads sit near game controls, and the layout must be fixed before any slot is mounted.
- Cost: none
- Waiting on it: `mkt-ads-placement-map`
- Proposed: 2026-12-07 by research 2026-12-07

## Setup the run is missing

- not known yet: the first weekly run lists any secret it is missing here

## Answered

- none yet
