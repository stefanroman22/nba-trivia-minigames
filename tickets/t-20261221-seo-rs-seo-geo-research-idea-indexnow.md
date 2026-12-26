---
id: "t-20261221-seo-rs-seo-geo-research-idea-indexnow"
title: "[seo] RS SEO/GEO research idea: indexnow-first-full-ping on 1 page(s)"
status: "Done"
priority: "P2"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "seo-check fp:1891a951d78a run:20261221-1132-seo"
needsOwner: false
paused: false
attempts: 0
branch: "team/seo-rs-seo-geo-research-idea"
commit: "5a05bdcb32ae41a29daf4beb4ba7bd58546c738f"
model: "sonnet · medium"
createdAt: "2026-12-21T11:40:27.451Z"
updatedAt: "2026-12-26T10:11:24.104Z"
doneAt: "2026-12-26T10:11:24.104Z"
---
SEO run 20261221-1132-seo (site https://swishquest.com) proposes an SEO/GEO research idea: indexnow-first-full-ping for 1 page(s), checked against the sources below. Finding SEO-20261221-1132-seo-004, severity minor. Target: dev.
## Current
the IndexNow key file is live (https://swishquest.com/ff7e5de1b1e16a849df51391c2e9a50c.txt answers 200) and scripts/seo/indexnow.mjs runs every week, but it pings only the URLs whose audit result changed since the previous ledger; the ledger already existed when the step was added, so no URL ever counted as changed and the ledger says indexnow: never. Bing, Yandex, Naver and Seznam (and Copilot through Bing) have never been told the site's URLs
- https://swishquest.com/
## Expected
the first run whose ledger has no IndexNow data pings every sitemap URL once; later runs keep pinging only changed URLs
## Sources
- https://www.indexnow.org/documentation (2026-12-21)
- Site evidence: ledger-summary.md: `- indexnow: never` while `- audit:` and `- gsc:` are current; the run dir has no indexnow.json because 0 URLs changed
## Files
- scripts/seo/lib/indexnow.mjs (changedUrls)
- scripts/seo/indexnow.mjs
- scripts/seo/indexnow.test.mjs
## How to fix
In lib/indexnow.mjs add firstPing(ledger): true when ledger.dataAsOf?.indexnow is unset and no ledger.urls[*].indexnow exists. In indexnow.mjs: `const urls = firstPing(ledger) ? sitemapUrls(ledger) : changedUrls(ledger, previous)` where sitemapUrls returns every audited URL not on config.json expectedNoindex (IndexNow's documentation asks for added or updated URLs: URLs never submitted count as added; unchanged URLs are not re-sent afterwards). Log `indexnow: first ping, <n> url(s)` and record it in indexnow.json as today. Keep MAX_URLS and the key-file check. Test: a ledger without indexnow data and a previous ledger with the same audit results pings all sitemap URLs once; the next run with indexnow data pings none.
## Acceptance
- node --test scripts/seo/indexnow.test.mjs && node scripts/seo/indexnow.mjs --run <runId> --run-dir <runDir> --dry-run (prints the first-ping line with the sitemap URL count) passes (before shipping, run it with --site set to a dev preview or localhost)
- Fingerprint (Source key): 1891a951d78a = RS|indexnow-first-full-ping
## QA assertions
```json
[]
```
## Finding
```json
{
  "id": "SEO-20261221-1132-seo-004",
  "check": "RS",
  "severity": "minor",
  "topic": "indexnow-first-full-ping",
  "urls": [
    "https://swishquest.com/"
  ],
  "current": "the IndexNow key file is live (https://swishquest.com/ff7e5de1b1e16a849df51391c2e9a50c.txt answers 200) and scripts/seo/indexnow.mjs runs every week, but it pings only the URLs whose audit result changed since the previous ledger; the ledger already existed when the step was added, so no URL ever counted as changed and the ledger says indexnow: never. Bing, Yandex, Naver and Seznam (and Copilot through Bing) have never been told the site's URLs",
  "expected": "the first run whose ledger has no IndexNow data pings every sitemap URL once; later runs keep pinging only changed URLs",
  "sources": [
    {
      "url": "https://www.indexnow.org/documentation",
      "date": "2026-12-21"
    }
  ],
  "evidence": "ledger-summary.md: `- indexnow: never` while `- audit:` and `- gsc:` are current; the run dir has no indexnow.json because 0 URLs changed",
  "files": [
    "scripts/seo/lib/indexnow.mjs (changedUrls)",
    "scripts/seo/indexnow.mjs",
    "scripts/seo/indexnow.test.mjs"
  ],
  "howToFix": "In lib/indexnow.mjs add firstPing(ledger): true when ledger.dataAsOf?.indexnow is unset and no ledger.urls[*].indexnow exists. In indexnow.mjs: `const urls = firstPing(ledger) ? sitemapUrls(ledger) : changedUrls(ledger, previous)` where sitemapUrls returns every audited URL not on config.json expectedNoindex (IndexNow's documentation asks for added or updated URLs: URLs never submitted count as added; unchanged URLs are not re-sent afterwards). Log `indexnow: first ping, <n> url(s)` and record it in indexnow.json as today. Keep MAX_URLS and the key-file check. Test: a ledger without indexnow data and a previous ledger with the same audit results pings all sitemap URLs once; the next run with indexnow data pings none.",
  "acceptance": {
    "audit": "node --test scripts/seo/indexnow.test.mjs && node scripts/seo/indexnow.mjs --run <runId> --run-dir <runDir> --dry-run (prints the first-ping line with the sitemap URL count)",
    "qa": []
  },
  "fingerprint": "RS|indexnow-first-full-ping",
  "decision": "card"
}
```
