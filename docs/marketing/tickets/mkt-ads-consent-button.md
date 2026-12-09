---
id: mkt-ads-consent-button
title: The privacy and cookie settings button works on every page when ads are on
rank: 11
gate: owner
decision: D10
kind: ads
effect: low
category: frontend
priority: P2
difficulty: standard
measure: none (ads readiness groundwork)
---
## Goal
A visitor can always reopen Google's privacy message from the footer, on every page, once ads are switched on. Today the footer button is shown on every page but Google's tag loads only on the home page and the game pages, so on the legal pages and the rest the button would do nothing. That is a consent failure for EEA visitors and must be closed before any switch-on.

## Context
- The button: `src/components/PrivacySettingsButton.tsx`, rendered by `src/components/SiteFooter.tsx` only when `ADS_ENABLED` is true. It queues Google's revocation message on `window.googlefc.callbackQueue`.
- The tag: `src/components/AdsLoader.tsx`, mounted only on `/` and the game pages, so the queue is never read elsewhere.
- Legal background: `docs/legal/OPEN_ITEMS.md` A2 (Google CMP configuration, consent test plan T2-T6) and `docs/legal/DPIA-ADS.md`.
- Two ways to close it, the owner picks in D10: (a) the button is shown only on pages where the tag loads; (b) the tag, or only Google's privacy message, also loads on the other pages, which changes what the Privacy Policy says about where Google loads.

## Scope
- Implement the option the owner approved in D10, behind the existing ads flag. With the flag off nothing changes and no Google request exists.
- Update the ui-check guest page map and `G-NAV-02` wording only if the footer's item set changes with the flag on.

## Constraints
- Never set `NEXT_PUBLIC_ADS_ENABLED` or a publisher id. Do not edit the Privacy Policy or Terms text: if option (b) needs wording, stop and hand it to the owner.
- Ads stay off by default; the default builds must not load anything from Google.

## Done when
- `node scripts/ui-check/run.mjs --only "G-NAV-02" --vp all --mode dev` passes with the flag off.
- `grep -rn "PrivacySettingsButton" src` shows the button rendered only where the privacy message can open.
