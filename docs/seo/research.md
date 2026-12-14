# SEO and GEO research notes

What the weekly SEO run's research step (skill `seo-research`, `docs/seo/README.md`) already checked, with dates, so
the next run builds on it instead of repeating it. The seo agent rewrites this file on every weekly run and the run
commits it to `dev` with `docs/seo/owner-actions.md`.

**Public file: no query, number or private figure.** The repository is public: topics, page paths, sources and dates
only; never a Search Console query, a click, impression, CTR or position figure, or a player count. The run refuses to
commit this file when it holds one of the run's queries or a `<n> impressions|clicks` figure.

Rewrite rule: keep the header and every row; add one row per topic checked, newest first (a topic checked again gets a
new row, the old one stays); verdict `filed` (a ticket or an owner action, the finding id in the note), `not now` (the
reason) or `rejected` (why it does not help or is not allowed). Rows older than six months fold into `## Older`, one
line per topic. Under about 200 lines.

## Checked
| date | topic | source (URL, source date) | verdict | note |
|---|---|---|---|---|
| 2026-12-14 | how-to-play-section-on-game-pages | https://developers.google.com/search/blog/2025/05/succeeding-in-ai-search (2025-05-21) | filed | SEO-20261214-2027-seo-003: render each game's existing intro, rules and scoring as a visible "How to play" section below the shell on all 11 game pages; the same gap OP-05 measures when phase 2 runs (its card dedupes on this topic) |
| 2026-12-14 | bing-webmaster-tools-import | https://blogs.bing.com/webmaster/september-2019/Import-sites-from-Search-Console-to-Bing-Webmaster-Tools (2025-06-01) | filed | SEO-20261214-2027-seo-004, owner action OA-20261214-2027-seo-2: import the Search Console property into Bing Webmaster Tools (free, sign-in); the IndexNow key file is already served |
| 2026-12-14 | faq-rich-results-markup | https://developers.google.com/search/docs/appearance/structured-data/faqpage (2026-06-15) | rejected | Google removed FAQ rich results; the AI features page says no special markup is needed |
| 2026-12-14 | software-app-rich-result-rating | https://developers.google.com/search/docs/appearance/structured-data/software-app (2026-12-14) | rejected | the rich result needs aggregateRating or review; invented ratings are forbidden (IX-09), so the VideoGame/WebApplication markup stays as it is |
| 2026-12-14 | llms-txt-and-ai-markup | https://developers.google.com/search/docs/appearance/ai-features (2026-12-14) | rejected | Google does not use llms.txt or AI-specific markup |
| 2026-12-14 | sitemap-lastmod-on-game-pages | https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap (2026-12-14) | not now | no verifiable per-page change date; Google uses lastmod only when consistently accurate; re-check if game pages get a real content date |
| 2026-12-14 | daily-archive-pages | https://www.sports-reference.com/immaculate-grid/basketball (2026-12-14) | not now | already proposed as P-07 (docs/marketing/proposals.md); per-day pages without real content are against docs/constraints/SEO_CONSTRAINTS.md |
| 2026-12-14 | title-h1-primary-query-alignment | docs/seo/onpage-guide.md Area 2 and Area 4 (2026-10-25) | not now | OP-02's domain: becomes an OP card when phase 2 (--areas indexing,onpage) runs; not a research idea |
| 2026-12-14 | ai-crawlers-in-robots | https://developers.google.com/search/docs/appearance/ai-features (2026-12-14) | not now | nothing to do: src/app/robots.ts already allows every crawler in production and names the sitemap |
| 2026-10-25 | onpage-baseline | https://developers.google.com/search/docs/fundamentals/creating-helpful-content (read 2026-10-25) | filed | the 11 on-page areas of `docs/seo/onpage-guide.md` (audit of 25 October 2026) are the OP checks of `scripts/seo/CHECKS.md`; their failures become OP cards, never a research idea again |

## Open threads
- 2026-12-14: Poeltl (poeltl.nbpa.com) and HoopGrids (hoopgrids.com) render their pages with JavaScript; the fetch returned a title and a one-line tagline only. Open them in a real browser next time to see their rules text, structured data and internal links.
- 2026-12-14: Search Console's generative AI report (named on Google's AI features page): check on a phase 2 run whether the property shows it and whether any game page is cited; counts stay in the run dir.
- 2026-12-14: IndexNow: the ledger says the run never pinged although the key file is served. Check on the next run whether `scripts/seo/indexnow.mjs` ran (it pings only URLs whose audit changed) and record the first ping.

## Older
_none yet_
