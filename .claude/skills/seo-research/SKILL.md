---
name: seo-research
description: The weekly SEO and GEO research of the seo agent (swishquest.com), every run after the area skills. Five steps: opportunities in the run's data, 3-5 comparable sites from the marketing competitor list, current SEO/GEO guidance (Google Search Central first, with dates), brainstorm then check every idea, file the survivors as RS findings and the rest as "Considered, not now". Writes REPORT.md's Research section and docs/seo/research.md. Load after the seo hub and the area skills.
---

# SEO and GEO research (every weekly run)

The area skills judge what failed. This step looks for what would bring **more** visitors: from Google (SEO) and from
AI answers that cite pages (GEO: generative engine optimisation, e.g. Google AI Overviews, ChatGPT search, Perplexity).
It runs on **every** weekly run, last, after `seo-indexing` (and `seo-onpage` on a phase 2 run) wrote their output in
this session, even when nothing failed and no Search Console verdict needs judging: a "nothing to judge" gate never
skips it. You add `RS` findings to their `findings.json`, a `## Research` section to their `REPORT.md`, and rewrite
`docs/seo/research.md`. The hub `seo` holds the read budget and the privacy rules; this file adds to them.

## Budget (binding: the run kills the agent after `--agent-timeout-sec`, 1800 s)
- Start only once the area skills' `findings.json`, `REPORT.md` and `owner-actions.md` are written and validated: a
  research step cut short must never cost the judgement.
- At most about 15 page fetches (WebFetch) and 10 searches (WebSearch) per run, and about 15 minutes. At the cap, stop
  and file what has survived so far; what was not checked goes to `## Open threads` in `docs/seo/research.md`.
- Write the outputs (findings, `## Research`, `research.md`) as soon as step 4 is done, before any extra reading.

## Inputs
Read with the Read tool, per section, never whole unless said:
1. The run's measurements, already read by the area skills: `<runDir>/digest.md`, `<runDir>/ledger-summary.md`,
   `<runDir>/gsc-summary.md`; phase 2 also `<runDir>/onpage-summary.md` and `<runDir>/queries-summary.md` (PRIVATE:
   Read tool only, nothing from it is ever quoted, see "Privacy").
2. `docs/seo/research.md` (whole; it is short): what earlier runs already checked, with dates and verdicts. Build on it:
   never re-propose a topic it lists as `filed` or `rejected`, and re-check a `not now` topic only when its reason
   changed (say what changed).
3. The competitor list, owned by the marketing scout: `docs/marketing/competitors.md` (the hosts list under "Hosts a
   future run needs allowed" and the `### <n>. <name>` section of each site you study) and `docs/marketing/proposals.md`
   (Grep `^## P-`: feature work already proposed there is not an SEO idea again). Never keep a second competitor list:
   name a competitor by its `competitors.md` name.
4. `scripts/seo/keyword-map.json` (the owner's public target keywords per page) and `docs/seo/onpage-guide.md` §6 for
   the area an idea touches.
5. The open web through WebSearch and WebFetch: public pages only (no sign-in, no paywall, no paid tool), see
   "Privacy" for what a request may contain.

## The five steps

### 1. Opportunities in the run's data
List the pages and gaps worth growing, from the run's files only:
- pages close to page one: `striking` flags in `queries-summary.md` (phase 2), or indexed pages with OP-05/OP-06 work
  open;
- searches the site is shown for that no page answers: a `mismatch` flag, or a game in `keyword-map.json` whose
  primary query no page title or H1 carries;
- pages an AI answer could cite: a page that states a clear fact or rule in plain text (how to play, scoring, what the
  game is) or could, and pages missing that text (IX-08, OP-05 in the digests);
- on a phase 1 run (no query data): the digest, the ledger summary (indexed / not indexed pages) and the live pages
  (WebFetch `<site>/sitemap.xml` and the pages it lists).
Write the opportunities down for yourself as page paths and flag names. A query string or a number never leaves this
step.

### 2. What 3-5 comparable sites do
Pick 3 to 5 sites from `competitors.md` closest to the opportunities (daily NBA puzzles first: Poeltl, Immaculate Grid,
HoopGrids, NBA Play; then the puzzle sites the matrix lists, e.g. NYT Games, Sporcle, Contexto). For each, on its
public pages only: what it does on the same topics (page titles and descriptions, a how-to-play or FAQ text, an
archive or per-day pages, structured data, internal links, `robots.txt` rules for AI crawlers, a sitemap). Note each
fact with the page URL and today's date. A host that does not open: use a search result about it and say "not opened".

### 3. Current SEO and GEO guidance
For every opportunity, find what the search engines say now, newest first:
1. Google Search Central (`developers.google.com/search/docs`, the Search Central blog, the Search Status Dashboard
   for updates): always first;
2. the other engines' own pages (Bing Webmaster guidelines, OpenAI's and Perplexity's crawler and publisher pages),
   `schema.org`;
3. reputable industry sources (named authors or publishers, with a date) only for what 1 and 2 do not cover.
Note every source as URL plus its date: the page's own published or updated date when it shows one, else today's date
(the date you read it). Guidance older than two years from a non-Google source is a hint, not a source. When Google
says a practice has no effect (for example a markup it does not use), that settles it.

### 4. Brainstorm, then check every idea
Write down every idea the three steps suggest, then check each one; drop it to "Considered, not now" (with the reason)
when:
- it has no source from step 3 and no site evidence from step 1 (**no source, not filed**);
- `docs/seo/research.md` already lists it as `filed` or `rejected`, or a finding of this run (an OP / IX card on the
  same pages and check) already covers it (an older ticket with the same topic is deduped by `board-push.mjs`: reuse
  the topic slug of `research.md` and do not work around it);
- it needs no code or content change in this repository and no owner step (nothing anyone can do);
- it costs money (a paid tool, a paid account, ads): that is an `owner` idea at most, see "Money";
- it goes against the project's rules: a renamed existing URL (OP-07), fake reviews or ratings (IX-09), text hidden
  from players, generated pages per player or per day without real content, anything in
  `docs/constraints/SEO_CONSTRAINTS.md`;
- a competitor does it but the guidance of step 3 says it does not help (or harms).
What survives is a change a player would also be glad of, backed by a source or by the site's own evidence.

### 5. File the survivors
Each surviving idea is one `RS` finding (see "Producing the output"): `card` when the change is in this repository
(the team pipeline builds it), `owner` when only the owner can do it (an account, a setting, a submission, anything
paid). At most 5 RS findings per run, the best first; the rest wait in "Considered, not now" with the reason "budget".
Everything you checked goes to `docs/seo/research.md` with its verdict.

## Privacy (binding)
- A web search or fetch never contains a Search Console query, a number of it or any private figure: search for the
  topic in general words ("how to play section game page", "AI Overviews eligibility"), never for a query from
  `queries-summary.md`.
- `docs/seo/research.md`, the `## Research` section of `REPORT.md`, every finding (its ticket is public) and your
  return carry topics, page paths, sources and dates only: no query, no click, impression, CTR or position figure, no
  "<n> impressions". `run.mjs` refuses to commit `research.md` when it holds one of the run's queries or a
  `<n> impressions|clicks` figure, and `board-push.mjs` refuses a ticket that holds a query.
- A topic slug and an idea's title are your own general words, never the query phrase they came from, hyphenated or
  not (`board-push.mjs` and `run.mjs` read `a-b-c` as `a b c` and refuse a slug that spells a run query).
- A proposed new page path or URL follows the same rule as the topic slug: `/nba-quiz` spells "nba quiz". Only the
  paths of pages the site already has are exempt. A source is never a search-results URL (`?q=…`, `+` and `%20`
  are read as spaces): cite the page you read, not the search that found it.
- Never write a digit before "click(s)" or "impression(s)", or after "position" or "CTR", even in general guidance:
  write "within two clicks of the home page", "position zero". The run refuses to commit `research.md` with one.

## Money (binding)
You file nothing that costs money. A paid tool, a paid account, an ad budget or a paid listing is an `owner` RS
finding (`owner.action` starts with "Decide:" and names the cost as the source states it) and a `## Do now` item in
`docs/seo/owner-actions.md`, never a `card`. A free tool that needs the owner's sign-in (a Search Console setting) is
an `owner` finding too. Bing Webmaster Tools is not: IndexNow already reaches Bing, and the owner-actions template
lists it once under `## Optional (once)`; never file it.

## Producing the output

### findings.json (additions; `seo-indexing` "Producing the run's output" holds the base contract)
Keep every finding in the file; add the RS findings after them, ids numbered after the highest `NNN`, skipping a
`fingerprint` already present. An RS finding is a phase-1 finding with these values:
- `check` `RS` · `severity` `minor` (or `major` when step 1 shows a page that loses visitors today) · `topic` a
  kebab-case slug, at most 60 characters, reusing the slug `research.md` gives the same idea · `fingerprint`
  `RS|<topic>` exactly (one ticket per idea, whatever pages it names) · `urls` the absolute URLs of the pages it
  changes (the home page for a site-wide idea).
- `current` what the site does today (site evidence, no query, no number) · `expected` what it should do, in one
  sentence.
- `sources` `[{ "url": "<absolute URL>", "date": "YYYY-MM-DD" }, …]` from steps 2-3, and/or `evidence` (the run file
  and what it shows, e.g. `onpage-summary.md: OP-05 fails on 6 game pages`). The validator refuses an RS finding with
  neither.
- `card`: `files`, `howToFix` (exact copy or the exact change, written from the real game rules, the copy rules of
  `seo-onpage` `references/copy-examples.md`), `acceptance` `{ "audit": "<the onpage.mjs / audit.mjs command, or the
  check a reviewer runs>", "qa": [ … ] }` (`qa` may be `[]`).
- `owner`: `owner` `{ "action": "<what to do>", "clickPath": "<where>" }`.
- Never `wait` or `none` for an RS finding (the validator refuses both): an idea that is not filed goes to
  "Considered, not now" instead.

### REPORT.md (the file the area skills wrote: add, never change their sections)
Write the whole file again with its text plus yours, the way `seo-indexing` wrote it (Write tool, or its Bash heredoc
where a guard refuses a file named REPORT). Each RS finding gets a line in `## Decisions` (card ref
`card: [seo] RS SEO/GEO research idea: <topic> on <n> page(s)`; owner ref its `OA` id). Then, before
`## Coverage gaps`:
```
## Research
Sites studied: <3-5 competitors.md names> · guidance read: <n> sources (newest <YYYY-MM-DD>)

1. <idea in one line> (<topic>) · <card | owner> · <finding id>
   - why: <the opportunity or site evidence, no query, no number>
   - source: <URL> (<YYYY-MM-DD>)
2. …

### Considered, not now
- <idea> (<topic>): <reason in one line> (source <URL> (<date>) when there was one)
```
At least three ideas, each with a source URL and a date (an idea that rests on site evidence alone also names the
Google Search Central page its fix follows). When fewer than three survive step 4, write instead of the missing ones:
`Fewer than 3 ideas survived checking this week:` and list under "Considered, not now" what was dropped and why.
"Considered, not now" is never empty on a run that studied anything. `## Summary`: one line on the research.

### docs/seo/research.md (rewrite it, keep its history)
- Keep the header and every row of `## Checked`; add one row per topic you checked this run (filed, not now or
  rejected), newest first: `| <YYYY-MM-DD> | <topic> | <URL> (<source date>) | filed / not now / rejected | <one line:
  the finding id, or the reason> |`. A topic checked again gets a new row; the old row stays.
- `## Open threads`: questions to pick up next week (a source to re-read after an announced change, a competitor page
  that did not open), each with the date it was opened; remove a thread once a row closes it.
- No query, no Search Console number, no private figure, no player count. Keep the file under about 200 lines: fold
  rows older than six months into one line per topic under `## Older` (topic, last verdict, last date).

### owner-actions.md
Add each RS `owner` finding under `## Do now` of the file the area skills wrote, numbered `OA-<runId>-<n>` after the
last one, with the cost or sign-in it needs; leave every other line as it is.

### Validate and return
Run `node scripts/seo/board-push.mjs --run <runId> --validate-only` again after adding the RS findings
(`findings: valid (<n>)`). The return adds one line: `research: <n> ideas proposed · <m> considered` (counts only).

## Quality bar
A surviving idea names one change, the pages it touches, why it would bring visitors (the opportunity), and where that
is written down (the source and its date). It is small enough for one ticket, honest (no invented rules, features or
numbers) and good for players, not only for crawlers.

Worked example (the source is a placeholder: use the page you actually read, with its real date):
```json
{
  "id": "SEO-20261214-0600-seo-007", "check": "RS", "severity": "minor", "topic": "rules-text-answer-first",
  "urls": ["https://swishquest.com/wordle"],
  "current": "the page opens with the game; its how-to-play text comes after the board and starts with the menu",
  "expected": "the first visible paragraph says in two sentences what the game is and how a round works",
  "sources": [{ "url": "https://developers.google.com/search/docs/<the page you read>", "date": "2026-12-01" }],
  "evidence": "onpage-summary.md: OP-05 passes on /wordle, the how-to-play H2 is the 4th heading",
  "files": ["src/views/Trivia/MiniGame.tsx (game intro)"],
  "howToFix": "Add an intro paragraph under the H1: \"<two sentences from the game's real rules>\".",
  "acceptance": { "audit": "node scripts/seo/onpage.mjs --site https://swishquest.com", "qa": [] },
  "fingerprint": "RS|rules-text-answer-first", "decision": "card"
}
```
Its `REPORT.md` line: `1. Answer-first intro on the Wordle page (rules-text-answer-first) · card · SEO-…-007`, with
the why and the source below it; its `research.md` row: `| 2026-12-14 | rules-text-answer-first |
https://developers.google.com/search/docs/<page> (2026-12-01) | filed | SEO-…-007 |`.
