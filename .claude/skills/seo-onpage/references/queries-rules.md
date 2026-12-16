# Search Console query data (OP-11)

What to do with `<runDir>/queries-summary.md`, the page × query view of the last 90 days (the guide's area 11). It
exists only on a run with `--areas indexing,onpage` and Search Console access; without it there is no OP-11 work and
the run's Coverage gaps say so.

## Privacy (binding)
- `queries-summary.md` is PRIVATE (its first line says so). Read it with the Read tool only; never `cat`, `grep` or
  echo it through Bash, never quote it in a command line.
- Query strings and Search Analytics numbers (impressions, clicks, CTR, position) never leave the run dir. A card
  becomes a ticket on the public board: `scripts/seo/board-push.mjs` refuses a ticket whose text holds one of the run's
  queries (a phrase of `gsc-analytics-pq.json` that no `keyword-map.json` entry already contains), and that card is not
  filed. So never in any finding (`current`, `howToFix`, `expected`, `files`, `acceptance`, a fingerprint),
  `REPORT.md`, `docs/seo/owner-actions.md`, your return text or a log line.
- What the data gives a card: which page to work on, the flag name, and copy written from the page's keyword-map
  queries and the game's real rules. The proposed copy never repeats a Search Console query verbatim. The flag names (`low-ctr`, `striking`, `mismatch`) and page paths are not
  values, but `REPORT.md` still carries only counts of them.
- `gsc-analytics-pq.json` (the raw rows) is never opened: `queries-summary.md` is its summary.

## The file
Per path: `## <path>`, `- primary query: …`, `- flags: low-ctr, striking, cannibal, mismatch | none`, `- page:
<impressions> · <clicks> · CTR · position`, then the top 5 queries by impressions with their numbers. Last, `## Orphan
queries (no keyword-map phrase)`: one line per orphan query with its impressions, or `- none`. The flags, in that order
(thresholds in `scripts/seo/CHECKS.md` OP-11, sized for a site of about a dozen pages):
- `low-ctr`: top-10 average position, ≥ 30 impressions and a CTR below half the median CTR of the site's pages in the
  same position band (1-3, 4-6, 7-10); a band with one page never flags (people see the result and skip it, more than
  for the pages ranked like it).
- `striking`: average position 8-20 with ≥ 10 impressions (page one's bottom or page two: close to traffic).
- `cannibal`: one of the page's queries has impressions on 2 or more pages and no page holds more than 80 % of them
  (Google cannot tell which page answers it; every page involved carries the flag).
- `mismatch`: the top query by impressions shares no non-stopword with the page's primary query (Google ranks the page
  for something else).
- Orphan queries (site-level, not a flag): ≥ 10 impressions and no `keyword-map.json` primary or related phrase
  targets them. Words are lowercase letters/digits minus stopwords, a trailing "s" folded away when longer than 3
  characters (games → game). A query is targeted iff (i) every one of its words is a word of some phrase ("nba trivia
  online", "nba logos"), or (ii) it holds all topic words of one phrase, topic words being a phrase's words minus "nba"
  and the map's generic words (quiz, game, trivia, play, ...) ("nba wordle answers" via "nba wordle"). Anything else is
  an orphan ("nba draft trivia", "nba career stats": career without path). Full rule in `scripts/seo/CHECKS.md` OP-11.
  Searches no page targets.

## Flag → action
Decision rule 3. "The run's card" = the `decision: "card"` finding of that OP id in this run's `findings.json`. Query
flags never change a card's `urls` or `fingerprint`: the flagged page and its proposed rewrite go only into the card's
`current`/`howToFix`, and only when the page is already in its `urls` (it fails that check). A flagged page that passes
the check (not in that card's `urls`) gets the OP-11 `none` finding instead (last row). A finding of that id that is
`wait` (over the card budget) is not a card: the query data never goes into it.
| flag | goes to | what you add | guide (area 11) |
|---|---|---|---|
| `low-ctr` | the run's OP-02 card; also the OP-03 card when the run has one | `current`: `Search Console 90 days, <path>: flag low-ctr (many impressions, few clicks for its position)`; `howToFix`: a rewritten title and description for the page, from its keyword-map queries, that says what the searcher gets (copy rules apply) | "Many impressions, CTR under about 2%: rewrite the title and description" |
| `striking` | the run's OP-05 card; also the OP-06 card when the run has one | `current`: `… <path>: flag striking (close to page one)`; `howToFix`: content for the page (a section on what searchers ask about the game, from its real rules) and related-game links | "Average position 8 to 20: strengthen content and internal links" |
| `mismatch` | the run's OP-01 card | `current`: `… <path>: flag mismatch (Google ranks the page for something other than its primary query "<primary>")`; `howToFix`: a section that answers what the page is found for, written from the game's real rules, without quoting the query; the primary stays. A retarget (a new `keyword-map.json` primary) is never a ticket: `REPORT.md` says "OP-11: a retarget of <path> may be worth a look in a local session" and the owner decides it with `queries-summary.md` open, on his PC. | "Ranking for an unexpected query: add a section that answers it, or give it its own page" |
| `cannibal` | the run's OP-01 card (one page per query) | `current`: `… <path>: flag cannibal (shares a search with another page; neither clearly wins)`; `howToFix`: sharpen the page's title, H1 and intro on its own keyword-map primary so each page owns one query, written from the game's real rules, without quoting the shared query. Which page should own the query is the owner's (`REPORT.md`: "OP-11: <n> page(s) share a search; which one owns it may be worth a look in a local session") | "Two pages competing for one query: make each page clearly about its own query" |
| orphan queries (site-level) | the OP-11 `none` finding only, by count | never a card, never a query string: the finding's `current` ends with `; <n> orphan queries (no keyword-map phrase)` and `REPORT.md` with "OP-11: <n> searches no page targets; a new page or a related phrase may be worth a look in a local session" | "Queries with no page: give the topic its own page or section" |
| no such card in this run (no page fails that check, or it is over the budget), or the page passes that check (not in the card's `urls`) | nothing new | the page goes into the OP-11 `none` finding only (`current`: `<path>: <flags>; no on-page card to attach (re-check in 28 days)`) | see the window and the 28-day re-check |

A flagged page never opens a card on its own: the on-page checks decide what is broken (rule 1), the query data
says where it hurts most and what to write.

## The window and the 28-day re-check
- The data window is always the last 90 days (`QUERY_DAYS` in `scripts/seo/lib/onpage-checks.mjs`): on a dozen pages a
  shorter window holds too few impressions to flag anything. Never judge a page on a shorter slice, never compare two
  runs' numbers (you never see the previous one).
- A change needs time of its own: a card's effect is re-checked 28 days after it is live. End every card that
  a query flag shaped with: `Re-check: 28 days after this is live, the seo run reads this page's query data again; a flag
  before then is the old copy.` (At 28 days the 90-day window still holds weeks of the old copy, so a flag that stays
  is not yet a verdict.)
- That is also why a flag alone never opens a card (the last row above): the page's copy may be younger than the
  window. The OP-11 `none` finding keeps it visible in `findings.json`; the owner reads the numbers in Search Console's
  Performance report.
- "Clicks falling after a change" (the guide's fourth row) needs two windows to compare: it is the owner's (Search
  Console's Performance report), never a finding.

## OP-11 finding
One `none` finding per run when `queries-summary.md` has at least one flagged path or orphan query: `check` `OP-11`,
`severity` `minor`, `urls` the flagged pages (absolute, sorted; the home page when only orphans), `current` per page
`<path>: <flags> → <OP ids of the cards it went to | no on-page card to attach>` joined with `; `, then `; <n> orphan
queries (no keyword-map phrase)` when there are any (flags, paths and the count only, no query, no other number),
`expected` `no low-ctr, striking, cannibal or mismatch flag and no orphan query on the site's Search Console data (90
days)`. No flagged path and no orphan, or no `queries-summary.md`: no OP-11 finding.
