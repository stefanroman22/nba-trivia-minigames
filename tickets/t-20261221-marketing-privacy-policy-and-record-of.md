---
id: "t-20261221-marketing-privacy-policy-and-record-of"
title: "[marketing] Privacy Policy and record of processing for first-party game events"
status: "Done"
priority: "P2"
category: "docs"
difficulty: "standard"
target: "dev"
source: "marketing fp:[mkt-events-privacy] run:20261221-1758-mkt"
needsOwner: false
paused: false
attempts: 0
branch: "team/marketing-privacy-policy-and"
commit: "b0deae66cba2143203dac8611518d8e0b967430c"
model: "sonnet · medium"
createdAt: "2026-12-21T17:59:28.900Z"
updatedAt: "2026-12-26T10:11:27.196Z"
doneAt: "2026-12-26T10:11:27.196Z"
---
## Goal
The Privacy Policy and the record of processing describe the first-party game events before a single event is collected, in the words the owner approved. The policy today promises that there are no analytics, so collecting events first and explaining later would break a promise made to every player.

## Context
- Privacy Policy: `src/app/privacy/page.tsx`. Today it says "There are no third-party analytics" (summary list) and "do not use Google Fonts or any analytics service" (third parties section); storage is listed as strictly necessary (section 11); a significant change is announced on the home page at least 14 days before it applies (changes section).
- Record of processing: `docs/legal/RECORD_OF_PROCESSING.md` (section 1 activities, section 2 recipients; the GitHub row lists the jobs that hold `DATABASE_URL`: add the weekly marketing run, which reads counts through a read-only role, `scripts/marketing/product_stats.py`).
- Facts about the operator and the governing law live only in `src/configurations/legal.ts` (today: Romania). Owner decision D1 says which law applies; D2 approves the processing, its wording and whether the 14-day notice applies.
- The processing to describe: the events listed in `docs/marketing/tickets/mkt-events-backend.md`; for guests no identifier at all (a random id kept in memory per browser tab, never stored); for signed-in players the account id server-side; country from the hosting provider's header; raw events kept 13 months, aggregates without limit; legitimate interest (improving the games) with a short balancing test like section 3b.

- Filed by the marketing team (run 20261221-1758-mkt) from `docs/marketing/tickets/mkt-events-privacy.md`. Expected effect: medium; measured by none (a prerequisite of the event table).

## Scope
- The policy text: replace the two "no analytics" sentences, add the events to what is collected and why, the retention, the legal basis, and confirm storage stays strictly necessary (no new cookie or storage key).
- The record of processing: a new activity row, the retention, the legitimate-interests assessment (new subsection), the DPIA screening line, the GitHub recipients row (the marketing run).
- The policy's "last updated" date and change note; the home-page notice if D2 says the change is significant.
- `docs/legal/OPEN_ITEMS.md`: note the change if it affects an open item.

## Constraints
- Use the wording the owner approved in D2 verbatim where he gave it; anything not covered is drafted in the policy's existing plain style and listed in the PR description for his review.
- Do not mention Vercel Web Analytics here (mkt-vercel-analytics, decision D3), nor ads.
- Legal text is an owner decision: stop and ask if D1 or D2 leaves a sentence undecided rather than choosing.

## Done when
- `grep -n "There are no third-party analytics" src/app/privacy/page.tsx` finds nothing, and the new events paragraph names the 13-month retention.
- `docs/legal/RECORD_OF_PROCESSING.md` has the new activity row and names the marketing run in the GitHub recipients row (`grep -n "marketing" docs/legal/RECORD_OF_PROCESSING.md`).
- `node scripts/ui-check/run.mjs --only "G-LAYOUT-01" --vp all --mode dev` passes (the privacy page still lays out).
