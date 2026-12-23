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
| 2026-12-23 | title-h1-primary-query-alignment | https://developers.google.com/search/docs/appearance/title-link (2026-12-23, read through search results) | filed | owner session: search titles for `/series-winner`, `/name-logo`, `/starting-five`, `/fan-favorites`, `/contexto` and `/who-would-win` now carry their primary phrase (`seoTitle`); visible names and H1s unchanged; `/tictactoe`, `/who-are-ya` and `/wordle` left alone on purpose |
| 2026-12-23 | third-party-lists-and-mentions | https://searchengineland.com/google-ai-cites-social-media-more-chatgpt-less-study-502787 (2026-12-23) | not now | vendor studies link AI visibility to mentions on other sites (correlation, and they disagree on the source mix); needs outreach by the owner, not code; Google warns against inauthentic mentions (https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) |
| 2026-12-21 | generative-ai-scope-in-search-console-pull | https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms (2026-12-09) | filed | SEO-20261221-1132-seo-003: on a phase 2 run read Search Analytics with scope generativeAi by page into a private run-dir file; onpage-summary.md says only shown / not shown per page. Closes the open thread of 2026-12-14 on the generative AI report |
| 2026-12-21 | indexnow-first-full-ping | https://www.indexnow.org/documentation (2026-12-21) | filed | SEO-20261221-1132-seo-004: the key file is live but the step pings only changed URLs and the ledger pre-dates it (indexnow: never); ping every sitemap URL once when the ledger has no IndexNow data. Closes the IndexNow thread of 2026-12-14 |
| 2026-12-21 | bing-webmaster-tools-import | https://blogs.bing.com/webmaster/september-2019/Import-sites-from-Search-Console-to-Bing-Webmaster-Tools (2025-06-01) | filed | SEO-20261221-1132-seo-005, owner action OA-20261221-1132-seo-2: carried forward, the 2026-12-14 action was not reported done; stays in owner-actions.md until the owner says so |
| 2026-12-21 | breadcrumb-structured-data | https://developers.google.com/search/docs/appearance/structured-data/breadcrumb (2026-12-21) | not now | one level deep (home › game): only replaces the path in the snippet, and the markup would need a visible breadcrumb row the game shell does not provide for |
| 2026-12-21 | organization-sameas-profiles | https://developers.google.com/search/docs/appearance/structured-data/organization (2026-12-21) | not now | optional "if applicable"; no public social profiles to point at; creating them is a marketing decision |
| 2026-12-21 | game-category-hub-pages | https://www.sporcle.com/games/subcategory/nba (2026-12-21) | not now | Sporcle needs category pages for tens of thousands of quizzes; with 11 games the home page is the hub; re-check past about 20 games |
| 2026-12-21 | share-result-feature | docs/marketing/competitors.md matrix (2026-12-21) | not now | word of mouth, not search: a product proposal for the marketing scout (not among P-01 to P-10), not an SEO idea |
| 2026-12-21 | ai-crawler-access-advantage | https://www.sporcle.com/robots.txt (2026-12-21) | not now | Sporcle blocks GPTBot, ClaudeBot, PerplexityBot and OAI-SearchBot; Swish Quest allows every crawler already; nothing to do |
| 2026-12-21 | december-2026-core-and-spam-updates | https://www.seroundtable.com/google-december-2026-core-update-preannounced-42615.html (2026-12-21) | not now | guidance unchanged (helpful, unique content); nothing to change; industry source |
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
- 2026-12-21: Poeltl (poeltl.nbpa.com) and HoopGrids (hoopgrids.com) still render with JavaScript: the fetch on 2026-12-21 returned the title, a one-line tagline and the puzzle number only (Contexto the same). Open them in a real browser (`npm run chrome:debug`) in a session to see rules text, structured data and internal links.
- 2026-12-21: `www.immaculategrid.com` now 301-redirects to `https://www.sports-reference.com/immaculate-grid/` (a baseball grid; basketball is one link away). The marketing scout's hosts list should name `www.sports-reference.com`.
- 2026-12-21: `/who-would-win` fell from "Discovered - currently not indexed" to "URL is unknown to Google" between 2026-12-14 and 2026-12-21 although it is in the sitemap and linked from every page. If it is still unknown after the owner's Request indexing, look at its server HTML (the page is a vote page: little plain text before the how-to-play card ships).
- 2026-12-14: Search Console's generative AI report: the card SEO-20261221-1132-seo-003 reads it through the API on a phase 2 run; once it ships, check on the first phase 2 run whether any game page is shown (counts stay in the run dir).

## Older
_none yet_
