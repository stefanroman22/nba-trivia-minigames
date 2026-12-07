---
id: mkt-vercel-analytics
title: Vercel Web Analytics (cookieless page views) with the policy line first
rank: 8
gate: owner
decision: D1, D3
kind: tracking
effect: low
category: frontend
priority: P2
difficulty: trivial
measure: the analyst confirms page views appear in the Vercel dashboard (owner check) and the policy line is live
---
## Goal
The owner can see where visitors come from and which pages they land on (referrers, countries, devices, page views), with no cookie and no consent banner, at no cost. Search Console only sees Google search; this covers every other source, including shares.

## Context
- Vercel Web Analytics on the Hobby plan: cookieless, pauses collection at the plan's monthly cap instead of charging (owner decision D3; moving to a paid plan is a money decision and out of scope). Custom events are not available on Hobby; the first-party event table covers events.
- The Privacy Policy (`src/app/privacy/page.tsx`) says "There are no third-party analytics" and "do not use … any analytics service"; mkt-events-privacy may already have changed those sentences. Vercel is already a processor (hosting) in `docs/legal/RECORD_OF_PROCESSING.md` section 2.
- The root layout is `src/app/layout.tsx` (it already mounts `AdsLoader`).

## Scope
- Add `@vercel/analytics` and mount its `<Analytics />` in `src/app/layout.tsx`, rendered only when `NEXT_PUBLIC_VERCEL_ANALYTICS` is `"1"` (documented in `docs/DEPLOYMENT.md`), so the code can ship before the owner enables the dashboard.
- Privacy Policy: one plain sentence that Vercel counts page views for us without cookies or identifiers, where analytics are described; the record of processing's Vercel row gains the purpose.
- `docs/marketing/README.md` owner setup: the dashboard click (project, Analytics, Enable) and the env var.

## Constraints
- Policy text is an owner decision (D1 for the governing law, D3 for this service): use the approved wording; stop and ask if it is missing.
- No Speed Insights, no other Vercel add-on, nothing that can incur a charge.
- The component must not load when the env var is off (check the built HTML has no `/_vercel/insights` script).

## Done when
- With the env var unset, `curl -s http://localhost:5173/ | grep -c "_vercel/insights"` prints 0; with it set to 1, the script tag is present.
- `node scripts/ui-check/run.mjs --only "G-LAYOUT-01,G-NAV-02" --vp all --mode dev` passes.
- `grep -n "Vercel" src/app/privacy/page.tsx` shows the new sentence.
