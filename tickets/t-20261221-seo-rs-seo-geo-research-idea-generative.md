---
id: "t-20261221-seo-rs-seo-geo-research-idea-generative"
title: "[seo] RS SEO/GEO research idea: generative-ai-scope-in-search-console-pull on 1 page(s)"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "seo-check fp:739c3900d317 run:20261221-1132-seo"
needsOwner: false
paused: false
attempts: 0
branch: "team/seo-rs-seo-geo-research-idea-genai"
commit: "8099a09b6f4a4d5d580f90c4f2d3b86d773c266b"
model: "sonnet · medium"
createdAt: "2026-12-21T11:40:25.882Z"
updatedAt: "2026-12-23T12:42:14.048Z"
doneAt: "2026-12-23T12:42:14.048Z"
---
SEO run 20261221-1132-seo (site https://swishquest.com) proposes an SEO/GEO research idea: generative-ai-scope-in-search-console-pull for 1 page(s), checked against the sources below. Finding SEO-20261221-1132-seo-003, severity minor. Target: dev.
## Current
the weekly Search Console pull (scripts/seo/lib/gsc-client.mjs analytics, scripts/seo/run.mjs step 3 on a phase 2 run) reads Search Analytics by page and by page × query only; whether any Swish Quest page is shown in AI Overviews or AI Mode is not measured, so the GEO work (the how-to-play card, the answer-first text) cannot be checked
- https://swishquest.com/
## Expected
on a phase 2 run the pull also reads Search Analytics with scope generativeAi by page, writes it to a private file in the run dir and tells onpage-summary.md only whether each page appears in generative AI features (yes/no, never a figure)
## Sources
- https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms (2026-12-09)
- https://developers.google.com/search/docs/appearance/ai-features (2026-12-21)
- Site evidence: ledger-summary.md and gsc-summary.md: 13 pages Submitted and indexed, none measured for AI features; docs/seo/research.md open thread of 2026-12-14 asks for exactly this check
## Files
- scripts/seo/lib/gsc-client.mjs (analytics: optional scope)
- scripts/seo/run.mjs (step 3: the phase 2 page × query pull)
- scripts/seo/lib/onpage-checks.mjs (onpage-summary.md: a yes/no column per page)
- scripts/seo/gsc.test.mjs
## How to fix
1. gsc-client.mjs analytics({ days, dimensions, scope }): when scope is given, add `scope` to the searchAnalytics/query body (Google's value is "generativeAi"; it returns clicks, impressions and CTR, no position and no query breakdown, so dimensions must be ['page'] only). 2. run.mjs step 3, phase 2 only: a second call analytics({ days: QUERY_DAYS, dimensions: ['page'], scope: 'generativeAi' }) written to <runDir>/gsc-analytics-genai.json next to gsc-analytics-pq.json (private: never uploaded, never in the log; add it to the artifact exclusions and to the hub skill's never-open list). 3. onpage-checks.mjs: in onpage-summary.md one line per page `AI features: shown | not shown` derived from whether the page has a row; no number anywhere. 4. A failed call is reported as `generative AI: failed (<first line>)` like the page × query pull. Tests: the request body carries scope and dimensions ['page'] only; the summary never contains a digit from that file.
## Acceptance
- node --test scripts/seo/gsc.test.mjs scripts/seo/onpage.test.mjs && node scripts/seo/run.mjs --dry-run --board dry --record off --agents off --areas indexing,onpage (log shows the generative AI line without a figure) passes (before shipping, run it with --site set to a dev preview or localhost)
- Fingerprint (Source key): 739c3900d317 = RS|generative-ai-scope-in-search-console-pull
## QA assertions
```json
[]
```
## Finding
```json
{
  "id": "SEO-20261221-1132-seo-003",
  "check": "RS",
  "severity": "minor",
  "topic": "generative-ai-scope-in-search-console-pull",
  "urls": [
    "https://swishquest.com/"
  ],
  "current": "the weekly Search Console pull (scripts/seo/lib/gsc-client.mjs analytics, scripts/seo/run.mjs step 3 on a phase 2 run) reads Search Analytics by page and by page × query only; whether any Swish Quest page is shown in AI Overviews or AI Mode is not measured, so the GEO work (the how-to-play card, the answer-first text) cannot be checked",
  "expected": "on a phase 2 run the pull also reads Search Analytics with scope generativeAi by page, writes it to a private file in the run dir and tells onpage-summary.md only whether each page appears in generative AI features (yes/no, never a figure)",
  "sources": [
    {
      "url": "https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms",
      "date": "2026-12-09"
    },
    {
      "url": "https://developers.google.com/search/docs/appearance/ai-features",
      "date": "2026-12-21"
    }
  ],
  "evidence": "ledger-summary.md and gsc-summary.md: 13 pages Submitted and indexed, none measured for AI features; docs/seo/research.md open thread of 2026-12-14 asks for exactly this check",
  "files": [
    "scripts/seo/lib/gsc-client.mjs (analytics: optional scope)",
    "scripts/seo/run.mjs (step 3: the phase 2 page × query pull)",
    "scripts/seo/lib/onpage-checks.mjs (onpage-summary.md: a yes/no column per page)",
    "scripts/seo/gsc.test.mjs"
  ],
  "howToFix": "1. gsc-client.mjs analytics({ days, dimensions, scope }): when scope is given, add `scope` to the searchAnalytics/query body (Google's value is \"generativeAi\"; it returns clicks, impressions and CTR, no position and no query breakdown, so dimensions must be ['page'] only). 2. run.mjs step 3, phase 2 only: a second call analytics({ days: QUERY_DAYS, dimensions: ['page'], scope: 'generativeAi' }) written to <runDir>/gsc-analytics-genai.json next to gsc-analytics-pq.json (private: never uploaded, never in the log; add it to the artifact exclusions and to the hub skill's never-open list). 3. onpage-checks.mjs: in onpage-summary.md one line per page `AI features: shown | not shown` derived from whether the page has a row; no number anywhere. 4. A failed call is reported as `generative AI: failed (<first line>)` like the page × query pull. Tests: the request body carries scope and dimensions ['page'] only; the summary never contains a digit from that file.",
  "acceptance": {
    "audit": "node --test scripts/seo/gsc.test.mjs scripts/seo/onpage.test.mjs && node scripts/seo/run.mjs --dry-run --board dry --record off --agents off --areas indexing,onpage (log shows the generative AI line without a figure)",
    "qa": []
  },
  "fingerprint": "RS|generative-ai-scope-in-search-console-pull",
  "decision": "card"
}
```
