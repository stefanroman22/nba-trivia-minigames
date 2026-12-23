# SEO indexing check catalogue

The IX checks of `scripts/seo/audit.mjs`: deterministic, no browser, GET/HEAD only, with a Googlebot-like mobile user
agent, over `/robots.txt`, `/sitemap.xml`, every sitemap URL, the home page and the expected-noindex pages (`/admin`,
`/profile`, `/credits`, `/coming-soon`). Design: `docs/superpowers/specs/2026-10-25-seo-agent-design.md` §4. `step` is
the step of `docs/seo/indexing-guide.md` §4 the check proves; `files` is where the signal is set.

| id | what | pass rule | step | files |
|---|---|---|---|---|
| IX-01 | robots.txt | 200, parses, `User-agent: *` allows every sitemap URL, disallows `/admin`, names the sitemap URL; no `noindex`/`crawl-delay` lines | 1 | `src/app/robots.ts` |
| IX-02 | status | every sitemap URL answers 200 over HTTPS; `http://` and `https://www.` variants redirect to it in one hop (301/308); an unknown slug returns 404, not 200 | 3 | `src/app/[game]/page.tsx` (`dynamicParams = false`); the redirects are the Vercel domain settings |
| IX-03 | noindex | no sitemap URL carries `<meta name="robots" content="…noindex…">` or an `X-Robots-Tag: noindex`; every URL of the expected-noindex list (`/admin`, `/profile`, `/credits`, `/coming-soon`, `/label/series`: a dev-only tool, 404 in production) does, and is absent from the sitemap | 2 | `src/app/admin/page.tsx`, `src/app/profile/page.tsx`, `src/app/credits/page.tsx`, `src/app/coming-soon/page.tsx`, `src/app/sitemap.ts` |
| IX-04 | canonical | exactly one `<link rel="canonical">`, absolute, equal to the sitemap URL; `?ref=x` variants keep it | 4 | `src/app/[game]/page.tsx`, `src/app/page.tsx`, `src/app/layout.tsx` (`metadataBase`, no canonical) |
| IX-05 | title | present, unique across the site, 10–70 characters, not the bare site name | 6 | `src/app/layout.tsx` (title template), `src/app/[game]/page.tsx`, `src/app/page.tsx` |
| IX-06 | description | present, unique, 50–160 characters | 6 | `src/app/layout.tsx`, `src/app/[game]/page.tsx`, `src/app/page.tsx` |
| IX-07 | heading | one visible `<h1>` in the server HTML | 5 | `src/app/[game]/page.tsx`, `src/app/page.tsx` |
| IX-08 | content in HTML | the server HTML (no JavaScript run) holds ≥ 300 characters of text outside `<nav>`/`<footer>`/`<script>` and ≥ 1 internal `<a href>` | 5 | `src/app/[game]/page.tsx`, `src/app/page.tsx` |
| IX-09 | structured data | every `application/ld+json` block parses, has `@context` and `@type`, and its `url` equals the canonical; the game markup has no `aggregateRating`/`review` | 7 | `src/app/[game]/page.tsx`, `src/app/page.tsx` |
| IX-10 | sitemap | XML parses, absolute URLs, every URL canonical and 200, no `priority`/`changefreq`, `lastmod` (where present) is ISO and not in the future and not equal on every URL | 8 | `src/app/sitemap.ts` |
| IX-11 | internal links | every sitemap URL is linked (`<a href>`) from the home page or from another sitemap URL (orphan check) | 9 | `src/app/page.tsx`, `src/app/layout.tsx` (footer) |
| IX-12 | share and icons | `og:title`, `og:description`, `og:image` present; the `og:image` URL answers 200 with an image type; `/favicon.ico` and the manifest answer 200 | 6 | `src/app/opengraph-image.tsx`, `src/app/[game]/opengraph-image.tsx`, `src/app/layout.tsx`, `src/app/manifest.ts` |

## On-page (phase 2)

The OP checks of `scripts/seo/onpage.mjs` (`lib/onpage-checks.mjs`): deterministic, GET only, over the home page and
every sitemap URL, with the keyword map `scripts/seo/keyword-map.json`. Game pages = sitemap URLs except `/`,
`/privacy`, `/terms`; home = `/`. OP-07 applies to every sitemap URL, the others to the home page and the game pages
("game pages:" rules to the game pages only). "Shared" text and links are those present on every game page (the game
menu, the header and footer); a link is its target plus its anchor text. Run:
`node scripts/seo/onpage.mjs [--site <url>] [--run-dir <dir>] [--analytics <gsc-analytics-pq.json>] [--genai <gsc-analytics-genai.json>] [--psi]`. With `--genai` (the phase 2 pull with scope generativeAi by page, private) `onpage-summary.md` gets `## AI features`: per page `AI features: shown | not shown` (a row for the page = shown), never a figure.

| id | area | pass rule |
|---|---|---|
| OP-01 | keyword map | the page has an entry in `scripts/seo/keyword-map.json`, and every word of its primary query (lowercased, ignoring "the", "a") appears in the title and in the H1 |
| OP-02 | title | 30–60 characters; the primary query's words start within the first 40 characters; ends with ` \| Swish Quest` (home: starts with `Swish Quest`) |
| OP-03 | description | 110–160 characters; unique; contains at least one non-stopword of the primary query |
| OP-04 | headings | exactly one H1; game pages: ≥ 2 H2 |
| OP-05 | content | game pages: ≥ 150 unique visible words (text of `<main>` minus every sentence that occurs on all game pages, i.e. the shared menu) and an H2 matching /how to play/i |
| OP-06 | internal links | game pages: ≥ 2 links to other game pages that are not in the shared link set (links present on every page), each anchor ≥ 3 words and not generic ("click here", "play", "more") |
| OP-07 | URL | lowercase, hyphen-separated, no underscores, no query string. Informational: existing URLs are never renamed (decision `none`) |
| OP-08 | images | every `<img>` has non-empty alt; game pages have ≥ 1 `<img>` besides the logo (the game artwork) |
| OP-09 | structured data | game pages: a BreadcrumbList with ≥ 2 ListItems and a VideoGame node; no `aggregateRating`/`review` |
| OP-10 | page experience | HTML ≤ 250 KB; with PageSpeed data (`--psi`, env `PSI_API_KEY`): mobile lab LCP ≤ 2500 ms, TBT ≤ 200 ms, CLS ≤ 0.1, field p75 LCP/INP/CLS when present (INP ≤ 200 ms). No PSI data → a Coverage gaps line, not a failure |
| OP-11 | measurement | from `gsc-analytics-pq.json` (page × query, 90-day window, `QUERY_DAYS`) when present: per page, flags in this order `low-ctr` (top-10 average position, ≥ 30 impressions, CTR below half the median CTR of the site's pages in the same position band 1–3 / 4–6 / 7–10 by the floor of the position; the page itself counts in the median; a band with fewer than 2 pages never flags), `striking` (position 8–20, ≥ 10 impressions), `cannibal` (one query with impressions on ≥ 2 paths, no path above 80 % of them; on each path involved; no impressions floor), `mismatch` (top query by impressions shares no non-stopword with the primary query); and the site-level `orphans` list (queries with ≥ 10 impressions summed over their paths that no `keyword-map.json` primary or related phrase targets; words = lowercase letters/digits minus the STOPWORDS of `lib/onpage-checks.mjs`, a trailing "s" folded away for words longer than 3 characters (games → game, logos → logo, mvps → mvp); MAPWORDS = the words of every primary and related phrase; a phrase's topic words = its words minus `ORPHAN_IGNORED` ("nba" and the map's generic words game, quiz, trivia, play, online, free, player, guess, today, year, unlimited, multiplayer), possibly none; a query is targeted iff (i) every one of its words is in MAPWORDS ("nba trivia online", "guess the nba player", "nba logos"), or (ii) some phrase has topic words and the query holds all of them ("nba wordle answers" via "nba wordle", "nba immaculate grid" via "nba grid"); otherwise it is an orphan: "nba draft trivia" (draft is no map word, no phrase's topic words), "nba career stats" (career without path); a new keyword-map phrase with a new generic word needs `ORPHAN_IGNORED` updated). Never a card itself; the flags, the orphan queries and the numbers go to the private `queries-summary.md` only |

## RS: research ideas

Not an audit check: no script measures it and no audit result carries it. `RS` is the check id of the ideas the
weekly research files (skill `.claude/skills/seo-research/SKILL.md`), in `findings.json` only. Required fields
(`scripts/seo/lib/findings.mjs` validates them): `topic` (kebab-case slug, at most 60 characters), `fingerprint`
`RS|<topic>` (one ticket per idea), and `sources` (a non-empty list of `{ url, date }`: absolute http(s) URL, ISO date)
or `evidence` (the run file and what it shows), or both; an idea with neither is invalid and never filed. Decisions
`card` (P2 ticket, the card fields of an IX finding) or `owner` (an owner action: anything paid or behind the owner's
sign-in) only: `wait` and `none` are invalid for RS. An RS idea whose ticket is Done and on `main` is skipped (`done`),
never a Regression ticket. Ideas are not per-URL verdicts: the run keeps them out of the ledger's decisions.
