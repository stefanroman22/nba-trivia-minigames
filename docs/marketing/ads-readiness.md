# Ads readiness

Rewritten by the ads planner (`.claude/agents/marketing-ads-planner.md`) on 2026-12-15 (previous review 2026-12-09). It is rewritten
whole when its inputs change. No traffic figures here: the repo is public.

## Verdict
Not ready, and not worth it yet. Ads stay off (`NEXT_PUBLIC_ADS_ENABLED` unset) until every condition below is met.

## Switch-on conditions (docs/marketing/README.md, Ads)
1. Traffic at the threshold two months in a row: not met. Search visits keep growing week on week, but traffic is not
   yet at the threshold, and at this level ads would earn very little while adding a consent message for every EEA visitor.
   Games per session at the target: unknown (the first-party event table is not live; its tickets are queued).
2. Legal items of `docs/legal/OPEN_ITEMS.md` A2 done: not met, none of the rows is done (list below).
3. Groundwork shipped: not met. The slot component is built; the placement map ticket and the layout-shift check have
   not shipped; the two ad unit ids do not exist; the footer button gap is open (below).
4. AdSense account approved for swishquest.com: not met, not started (the owner's; free, needs payee and tax details).
5. Decision D7 approved with a date: not met, D7 is still open (it only confirms no date until 1-4 hold).

Met: none. Not met: 4 (1 partly unknown). Unknown: the games-per-session half of condition 1.

## Already in the code
The build-time flag and publisher id (`src/configurations/ads.ts`), `src/components/AdsLoader.tsx` (non-personalised
ads only), `src/components/ads/AdSlot.tsx` (renders nothing while ads are off; home and game placements mounted, the
reserved height is a placeholder), the Google privacy-message revocation button, the conditional `/ads.txt` route, the
Privacy Policy's "not live yet" ads text, `docs/legal/DPIA-ADS.md` (draft, unsigned).

## Open legal items (docs/legal/OPEN_ITEMS.md A2, all open, all the owner's)
- Ads launch date (at least 14 days after the Terms and Privacy text is live).
- AdSense: block sensitive categories, record the list in DPIA-ADS.md.
- Lawyer review L1-L7 (costs money).
- Terms lawyer review (a)-(f) (costs money).
- Operator registration before ad income (accountant).
- DPIA owner sign-off.
- Google CMP configuration (free).
- Cookie table check against the live stack (consent tests T2-T6).
- CSP allowing Google's ad domains (engineering).
- Flags on, policy wording reworded the same day; ui-check G-NAV-02 update; quarterly consent re-test (after launch).
- A dedicated privacy mailbox is recommended once ads are on.

## Groundwork tickets
- `mkt-ads-placement-map`: owner decision D9 is approved, so it is released; it is still not on the board because
  growth and tracking tickets rank ahead of it under the weekly cap (two new, three open).
- `mkt-ads-cls-check`: waits for the placement map to be Done; the pipeline builds it after that.
- `mkt-ads-consent-button`: still waiting for D10 (open). The footer button needs Google's tag on the page it is clicked on, and
  the tag loads only on the home and game pages. Gate owner; D10 is the choice (hide the button elsewhere, or
  load the privacy message everywhere with a policy wording change).
- Ad unit ids (`NEXT_PUBLIC_ADSENSE_SLOT_LANDING`, `NEXT_PUBLIC_ADSENSE_SLOT_GAME`): need the AdSense account; owner.
- Measuring: Vercel Web Analytics (D3) was declined on 2026-12-28 and the event tickets are withdrawn, so condition 1 is read from Search Console and finished games only.

## Next step
Answer D10 (the owner's one free action on ads), and let `mkt-ads-placement-map` ship, then `mkt-ads-cls-check`. No change in the legal rows this week. Nothing else on ads until traffic is
near the threshold: the lawyer, registration and AdSense account (the paid and account items) should not start before then.
