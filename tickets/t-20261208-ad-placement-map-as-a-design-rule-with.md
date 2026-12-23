---
id: "t-20261208-ad-placement-map-as-a-design-rule-with"
title: "Ad placement map as a design rule, with slots mounted behind the flag"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08 (marketing mkt-ads-placement-map)"
needsOwner: false
paused: false
attempts: 0
branch: "team/ad-placement-map-as-a-design"
commit: "cc61b301f5f904a33bf21a89ac5403ef4cc5dbc4"
model: "sonnet · medium"
createdAt: "2026-12-08T08:08:28.484Z"
updatedAt: "2026-12-23T12:34:58.884Z"
doneAt: "2026-12-23T12:34:58.884Z"
---
## Goal
Where an ad may and may not appear is written down as a rule every game follows, and the approved slots are mounted behind the ads flag, so switching ads on later changes no layout and breaks no AdSense placement policy. Games are where accidental clicks happen; a site whose ads sit near game controls gets rejected or limited.

## Context
The owner, in the report chat (2026-12-08), answering Marketing D7 (no ads launch date until the switch-on conditions hold) and D9 (the placement map):

```
I do not agree . We should start ads as soon as our website is working as expexted and we have all legal stuff done and website ready for it. Number of visitors should not be a criterion, we shall start working on preparing for ads since now so you can add tickets for it already
```

This replaces his D9 condition "don't build it until ads are switched on": the groundwork is built now; ads stay off (`NEXT_PUBLIC_ADS_ENABLED` unset) until he switches them on.

- The approved map (owner decision D9): the home page between sections; game pages only below the end-of-game panel and below the how-to-play text; at least 150 px from any game control, navigation or drop-down; never inside the game shell; nothing shown before a game can be played (no pre-roll).
- The component: `src/components/ads/AdSlot.tsx`, which renders nothing while `NEXT_PUBLIC_ADS_ENABLED` is off; its placements are `AD_PLACEMENTS` in `src/configurations/ads.ts`. Two are already mounted as a proposal: `landing` (`src/views/Landpage.tsx`, between `#games-grid` and `#leaderboard`) and `game` (`src/views/Trivia/MiniGame.tsx`, after `.game-grid`).
- The shared game shell and its rules: `docs/GAME_DESIGN_CONSTRAINTS.md` (mandatory reading); pages: `src/views/Landpage.tsx`, game routes in `src/app/`.
- AdSense placement policy and games guidance: research section 5 (`docs/marketing/research/2026-12-07-analytics-growth-ads.md`).

## Scope
- A new numbered rule in `docs/GAME_DESIGN_CONSTRAINTS.md` with the map, a ❌/✅ example and a DevTools acceptance test (the 150 px distance), in that document's existing style.
- Move or remove the two mounted `<AdSlot>` placements so they match the approved map, and mount no other. With the flag off nothing renders, so the visible site does not change.

## Constraints
- No slot inside `.app-shell` game areas, the result panel, modals, the nav or the footer link rows.
- No change to `AdsLoader`, consent or the flags' defaults; no publisher id anywhere in code.
- Stop and ask if a page has no place that satisfies the map: do not bend the rule.

## Done when
- `docs/GAME_DESIGN_CONSTRAINTS.md` has the new rule (`grep -n "150 px" docs/GAME_DESIGN_CONSTRAINTS.md`).
- `node scripts/ui-check/run.mjs --only "G-LAYOUT-01,G-LAYOUT-02,GM-SHELL-01" --vp all --mode dev` passes with the flag off (no visible change).
