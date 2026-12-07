# Ads readiness

First written by hand on 2026-12-07 from the research (`docs/marketing/research/2026-12-07-analytics-growth-ads.md`,
section 5). From the first weekly run on, the ads planner (`.claude/agents/marketing-ads-planner.md`) rewrites this
file when its inputs change. No traffic figures here: the repo is public.

## Verdict
Not ready, and not worth it yet. Ads stay off (`NEXT_PUBLIC_ADS_ENABLED` unset) until every condition below is met.

## Switch-on conditions (docs/marketing/README.md, Ads)
- Traffic at the threshold for two months in a row: not met.
- Games per session at the target, measured by the first-party events: unknown (the event table is not live).
- Legal pre-launch items of `docs/legal/OPEN_ITEMS.md` A2 done: not met (all open; the lawyer review L1-L7 and the
  operator registration cost money and are the owner's).
- Groundwork shipped (slot component, placement map, layout-shift check): not met.
- AdSense account approved for swishquest.com: not started (the owner's; free, needs payee and tax details).
- Owner decision D7 approved with a date: open.

## Already in the code
The build-time flag and publisher id (`src/configurations/ads.ts`), `src/components/AdsLoader.tsx` (non-personalised
ads only), the Google CMP revocation button, the conditional `/ads.txt` route, the Privacy Policy's "not live yet"
ads text, `docs/legal/DPIA-ADS.md`.

## Groundwork tickets
- Slot component: built (`src/components/ads/AdSlot.tsx`, 2026-12-07 site review). Renders nothing while ads are
  off; two placements mounted (home page between the games grid and the leaderboard; game page below the game area).
  The reserved 280 px height is a placeholder until the ad units exist.
- `mkt-ads-placement-map`: waits for owner decision D9 (it confirms or moves the two mounted placements).
- `mkt-ads-cls-check`: pipeline can build once the placement map has shipped.

## Next step
Nothing until D9. Before any switch-on: the footer's privacy-settings button must work on pages where the Google tag
is not loaded (the tag now loads only on `/` and game pages).
