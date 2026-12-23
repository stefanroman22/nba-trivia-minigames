---
id: "t-20261208-footer-privacy-and-cookie-settings"
title: "Footer 'Privacy and cookie settings' works on every page when ads are on"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "team/footer-privacy-and-cookie"
commit: "cc014680e64224f77713dc09050f56a1b6328c91"
model: "opus · medium"
createdAt: "2026-12-08T08:08:30.554Z"
updatedAt: "2026-12-23T12:35:00.306Z"
doneAt: "2026-12-23T12:35:00.306Z"
---
## Goal
When ads are switched on, the footer's "Privacy and cookie settings" button opens Google's privacy message on every page, including pages that load no ad code (the legal pages, profile, leaderboard), so a visitor can change or withdraw ad consent anywhere, as the Privacy Policy promises ("at the bottom of every page").

## Context
The owner, in the report chat (2026-12-08), answering Marketing D7 (no ads launch date until the switch-on conditions hold) and D9 (the placement map):

```
I do not agree . We should start ads as soon as our website is working as expexted and we have all legal stuff done and website ready for it. Number of visitors should not be a criterion, we shall start working on preparing for ads since now so you can add tickets for it already
```

This replaces his D9 condition "don't build it until ads are switched on": the groundwork is built now; ads stay off (`NEXT_PUBLIC_ADS_ENABLED` unset) until he switches them on.

Today `src/components/SiteFooter.tsx` renders `src/components/PrivacySettingsButton.tsx` on every page when `ADS_ENABLED`, but the button only queues `window.googlefc.showRevocationMessage`, and the Google tag (`src/components/AdsLoader.tsx`) mounts only on `src/app/page.tsx` and `src/app/[game]/page.tsx`. On any other page the click does nothing. Listed as a switch-on condition in `docs/marketing/README.md` (Ads, item 3) and `docs/marketing/ads-readiness.md` ("Next step"). Promises: `src/app/privacy/page.tsx` sections 5, 11 and the rights list.

## Scope
In: make the button work on every page while ads are on (for example, load Google's privacy-message script on demand from the button when it is not on the page yet, then open the revocation message), `PrivacySettingsButton.tsx` / `AdsLoader.tsx` as needed; a test.
Out: the ad slots and their placements, the flags' defaults, the Privacy Policy text, the CMP configuration in AdSense (the owner's).

## Constraints
- Ads stay off in production: no flag default changes, no publisher id in code.
- Consent and the Google tag are legal surfaces: the change is held for the owner at review and reaches production only when he promotes.
- No ad request and no Google script on any page while the flag is off.

## Done when
- A test built with `NEXT_PUBLIC_ADS_ENABLED=true` and the dummy id `ca-pub-0000000000000000` (Google requests blocked in the test) shows that clicking "Privacy and cookie settings" on `/privacy` requests Google's privacy-message script and queues `showRevocationMessage`.
- With the flag off, `/privacy` and `/` make no request to any Google ads or funding-choices host (browser assertion on the network log).
