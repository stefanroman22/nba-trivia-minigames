# Marketing team

The marketing team exists to grow the number of people who play Swish Quest (swishquest.com) with work the
autonomous pipeline can build. It reads the week's data, decides what is worth building, writes tickets in the
prompt-standard format and files the best few as tickets on the team board (`docs/team/BOARD.md`); the pipeline builds
them like any other ticket. It never builds, never spends money and never contacts the owner directly: what needs him
is an inbox item.

Starting plan: `docs/marketing/research/2026-12-07-analytics-growth-ads.md`. Shared rules for every marketing agent and
session: the `marketing` skill (`.claude/skills/marketing/SKILL.md`).

## The shape, and why it is this small
The owner's hypothesis was a small team on a weekly rhythm, data collected by scripts, one deciding agent and hard
weekly caps, growing with the data. The repo confirms it: about a dozen indexed pages, little search traffic, no
event data yet, and a pipeline whose queue is shared with everything else. So:

- **Collection is scripts only** (zero model usage): Search Console, the SEO agent's state, the product database and
  the board's marketing tickets are read by `scripts/marketing/run.mjs` and condensed into one private digest.
- **Fixed signals decide whether any model runs** (`scripts/marketing/lib/signals.mjs`). Most weeks nothing changed
  enough to judge, and the run only files the next tickets in rank order and rewrites the owner's list.
- **One deciding agent** (the growth lead). The other agents are narrow and rare.
- **Filing is a script**, so the caps, the dedupe and the owner gates cannot be talked around.
- **Growth with the data**: the card caps rise with organic clicks (`scripts/marketing/config.json` `caps.tiers`), the
  analyst only wakes when the data is too large for the lead or a tracking ticket needs verifying, and the
  strategist reviews the setup when the traffic band changes.

## Team and models

| Role | Agent file | Model, effort | Runs when | Writes |
|---|---|---|---|---|
| Growth lead | `.claude/agents/marketing-growth-lead.md` | opus, medium | first run; a new Search Console flag or a page that moved; a shipped ticket due its 28-day measurement; a data source came alive; the owner answered a decision; a feedback spike; the backlog ran dry; four weeks without judgement; dispatch | `plan.json` (order, public summary, decision proposals), new tickets (≤ 3 a run), private evidence and measurement notes |
| Analyst | `.claude/agents/marketing-analyst.md` | sonnet, medium | a tracking ticket reached QA/Done and is not verified; the query data is larger than the lead should read (> 400 rows) in a week the lead runs; dispatch | private `analysis.md` for the lead, `verify.json` |
| Ads planner | `.claude/agents/marketing-ads-planner.md` | sonnet, medium | first run; the traffic band changed, an ads/legal ticket shipped or an ads decision was answered; every 91 days; dispatch | `docs/marketing/ads-readiness.md`, an ads ticket when the plan lacks one |
| Strategist | `.claude/agents/marketing-strategist.md` | fable, high | the traffic band changed (at most every 84 days); dispatch (`--strategy`) | `docs/marketing/strategy.md`, decision proposals |
| Scout | `.claude/agents/marketing-scout.md` | sonnet, medium | every two weeks, a full discovery run once a quarter (not part of the weekly run; see "Competitor tracking and proposals"); dispatch | `docs/marketing/competitors.md`, `competitors.json`, `proposals.md` |
| Social | `.claude/agents/marketing-social.md` | sonnet, medium | one week of posts, or the text for one post (`docs/marketing/social/POST_TEXT.md`), on request or on the weekly social run (skill `social-posts`); not part of the weekly run | videos, captions and a LinkedIn text in the project's shared folder; publishes only after the owner's yes |

Why these models: the lead's call (what is worth the pipeline's time, from mixed and noisy data) is the one judgement
that matters each week, so it gets opus. The analyst and the ads planner work from a prepared digest with a clear
output, which is sonnet's job. The strategist is the occasional step back where fable's depth pays, and it is
rare enough to stay cheap. The scout (sonnet) searches and rewrites three public files from a clear checklist: broad but
shallow work, not a judgement; the judgement on its proposals is the owner agent's. There is no haiku role: formatting, routing and filing are deterministic and are scripts.

## What runs when
- `.github/workflows/marketing-weekly.yml`: scheduled Monday, Wednesday and Friday at 08:17 UTC. GitHub fires this
  repo's crons hours late or not at all, so the design is "once per week, whenever a trigger arrives": the gate
  (`npm run marketing:status`) lets a trigger through only when the week (from Monday 00:00 Europe/Paris) has no ok
  run and none in flight; a failed run is retried by the next trigger. Monday's trigger normally lands after the SEO
  run (Mondays 04:00-05:00 UTC), so the SEO ledger is fresh. Workflows run only from `main`: the file is inert until
  dev is promoted. Manual runs: Actions, "Marketing weekly", Run workflow (inputs: board live/dry/off, agents, wake one
  agent, force, dry run).
- Locally: `npm run marketing:run -- --dry-run` (add `--agents off`, `--product local`, `--lead`, `--strategy`, ...).
  `npm run test:marketing` runs the tests; `npm run marketing:tickets -- --validate-only` checks the tickets.

A run, in order: the week's lease on `checks-state` → the data → the private digest → the signals → the agents that
have a reason (analyst, lead, ads planner, strategist) → filing → `docs/marketing/owner-decisions.md` and
`docs/marketing/reports/<date>.md` → every changed file under `docs/marketing/` screened for private data, committed and
pushed to dev → the lease released with the run's outcome. A failed agent never stops the run; its wake-up reasons
are kept so the next week asks again.

## Weekly model usage (estimate)
Measured nothing yet: no agent has run (see "Not verified" below). Estimates per run of Claude Code headless, with
prompt caching as Claude Code does it, and API-equivalent prices for reference only (the runs use the Max
subscription, so the real cost is a share of its usage limits, not money):

| Role | Per run: fresh input · cache reads · output | API-equivalent per run | Expected runs |
|---|---|---|---|
| Growth lead (opus) | ~70k · ~700k · ~12k | ~$1.00 | weeks 1-8: about every other week (first run, decisions answered); later about one week in four |
| Analyst (sonnet) | ~40k · ~300k · ~5k | ~$0.25 | a few times a year |
| Ads planner (sonnet) | ~40k · ~250k · ~5k | ~$0.25 | first run, then every 6-13 weeks |
| Strategist (fable, high) | ~100k · ~1M · ~20k | ~$2.80 | 0-4 times a year |
| Preflight (haiku) | ~20k | < $0.01 | every week the job runs |

Average: about 0.5-1M processed tokens (mostly cache reads) and about $0.50-0.80 API-equivalent a week; a quiet week
is the preflight only; the worst week (all four agents) is about $4.30. Prices used: opus $4/$20, sonnet $2/$10, fable
$8/$40, haiku $0.10/$0.50 per million input/output tokens, cache writes at 1.25 times input, cache reads at
$0.20/$0.10/$0.20 (opus/sonnet/fable). The run's log gives each agent's outcome; Claude Code's usage view shows the
real figures once it has run.

## Data sources

| Source | How | Credential | Missing → |
|---|---|---|---|
| Search Console | `scripts/seo/lib/gsc-client.mjs` (the SEO agent's client): date × page 91 days, page × query 90 days, country and device 28 days | `GOOGLE_SEO_CLIENT_ID`, `_SECRET`, `_REFRESH_TOKEN` (already set for the SEO run) | the digest says so; caps use the first tier; the owner list asks for the secrets |
| SEO agent's state | `seo/ledger.json` on `checks-state` (read-only) and `docs/seo/owner-actions.md` | none (public branch) | left out of the digest |
| Product database | `scripts/marketing/product_stats.py`: Django ORM inside a READ ONLY transaction; plays (`GameSession`), guests vs signed-in, plays by game and mode, daily games, sign-ups, active players (`DailyActivity`), signed-in D1/D7 retention, feedback and question-report counts (never message text), and the event metrics once `analytics_event` exists; staff accounts excluded, and logged-out plays on a browser an admin signed in on are never sent (`backend/users/counted.py`, `src/utils/uncounted.ts`) | `MARKETING_DATABASE_URL` (a read-only role, preferred), else `DATABASE_URL` | the digest says so; the owner list asks for the secret |
| First-party events | the `analytics_event` table (tickets `mkt-events-*`) | as above | "not live yet" |
| Team board | the marketing tickets on the `team-state` branch (`docs/team/BOARD.md`), through `scripts/board.mjs find-cards --source-fp "marketing fp:["` | the job's `CHECKS_STATE_TOKEN` (the workflow's own token) | nothing is filed (no dedupe without the board) |
| Vercel Web Analytics | not read yet; once enabled (D3), the Vercel MCP's page-view tools or a later script | none for the dashboard | — |

History is never stored: Search Console keeps 16 months and the database keeps plays for 730 days, so every run
recomputes the twelve weeks it shows.

## Privacy
The repo, its workflow logs and artifacts, and the `checks-state` branch are public. Search queries and traffic or
product numbers go only to the run dir's private files (`digest.md`, `gsc/`, `product.json`, `evidence/`, the agents'
working files); never into a board ticket or inbox item, because the `team-state` branch is public too (a ticket says its
evidence in words; the evidence file stays in the run dir). Enforced by
scripts: tickets with a Search Console figure or one of the run's private multi-word queries are refused, every changed
public file is screened before the commit, the lead's public summary lines with numbers are dropped, the stored state
keeps page and flag keys and the traffic band only as keyed hashes (key: a secret the run already holds), the
artifact uploads only the log, `status.md`, `report.md` and `owner-decisions.md`, and the agents' environment holds no
secret (no database URL, Google or GitHub token). Feedback message text is never read (the Privacy Policy
promises only the operator reads it).

## How a ticket reaches the pipeline
Tickets live in `docs/marketing/tickets/<id>.md` (format in the `marketing` skill), each with a rank, a gate
(`pipeline` or `owner` plus the decisions it waits for), an expected effect and what to measure.

The growth lead does not file cards: it writes `plan.json` (an order), and `scripts/marketing/lib/filing.mjs` files.
Reason: the rules that must never bend (never a duplicate, never an owner-gated ticket before its decisions are
approved, never past the cap, never a private number in a public place) are code, and a week without the lead still
files the next ticket in rank order. Filing rules:
- Source `marketing fp:[<id>] run:<runId>`: a ticket that was ever filed (any status, Done included) is never filed again.
- At most `cardsPerWeek` new cards per week (Monday 00:00 Paris) and `openMax` marketing cards in To Do or In
  progress at once: 2 and 3 today, 3 and 4 from 500 organic clicks a week, 4 and 5 from 2,500.
- `gate: owner` → never filed while a named decision is open; never at all once one is declined. These tickets are
  listed for the owner in `docs/marketing/owner-decisions.md` instead of going to To Do.
- `after: <id>@<status>` waits for that card.
- The ticket is an ordinary To Do ticket (Target dev, the ticket file's text and nothing private), created through
  `node scripts/board.mjs create-card "<title>" --body-file <file> …` (`docs/team/BOARD.md`; how any agent files a ticket by hand is
  the `tickets` skill). The pipeline picks it up like any ticket.

## First batch (docs/marketing/tickets/, by expected effect on players)

| # | Ticket | Gate |
|---|---|---|
| 1 | `mkt-share-daily`: spoiler-free Share result on Wordle and Contexto, `?s=` link | owner: D5 |
| 2 | `mkt-seo-onpage-flags`: Search Console flags sized for a small site, cannibalisation, query-without-page | pipeline can build |
| 3 | `mkt-share-all-games`: Share result on every game (after 1 is Done) | owner: D5 |
| 4 | `mkt-seo-weekly-phase2`: weekly SEO run includes phase 2 (after 2 is Done) | owner: D4 |
| 5 | `mkt-events-privacy`: Privacy Policy and record of processing for game events | owner: D1, D2 |
| 6 | `mkt-events-backend`: `analytics_event` table and throttled endpoint (after 5) | owner: D2 |
| 7 | `mkt-events-client`: the frontend sends the events (after 6) | owner: D2 |
| 8 | `mkt-vercel-analytics`: cookieless page views, policy line first | owner: D1, D3 |
| 9 | `mkt-ads-placement-map`: the placement rule; confirms or moves the two mounted slots | owner: D9 |
| 10 | `mkt-ads-cls-check`: ui-check for layout shift and slot distance (after 9) | pipeline can build |

With no decision answered, the first run files 2 and lists the rest for the owner. (The slot
component is not a ticket: `src/components/ads/AdSlot.tsx` was built in the 2026-12-07 site review, with two placements mounted
that render nothing while ads are off: the home page between the games grid and the leaderboard, a game page below
the whole game area. D9 confirms or moves them.)

## Ads
Ads stay off until all of these hold; then the owner, and only the owner, sets `NEXT_PUBLIC_ADS_ENABLED=true` (only the exact string `true` switches ads on) and
`NEXT_PUBLIC_ADSENSE_PUB_ID` in the Vercel project (free) and redeploys:
1. Traffic: about 30,000 page views a month for two months in a row (Vercel Web Analytics once enabled; until then the
   run's visits proxy), with about two games per session (the event table). Below that, ads earn a few euros a month
   while costing a consent message for every EEA visitor and screen space on small game screens.
2. Legal: `docs/legal/OPEN_ITEMS.md` A2 done (the lawyer review L1-L7 and Terms (a)-(f), operator registration, DPIA
   sign-off, Google CMP configuration, cookie table, CSP). The lawyer and the registration cost money: owner decisions.
3. Groundwork shipped: the slot component (built), `mkt-ads-placement-map`, `mkt-ads-cls-check`; the two ad unit ids
   set (`NEXT_PUBLIC_ADSENSE_SLOT_LANDING`, `NEXT_PUBLIC_ADSENSE_SLOT_GAME`); and the footer's "Privacy and cookie
   settings" button working on every page (the Google tag now loads only on `/` and game pages, so on the legal
   pages the button would do nothing).
4. An approved AdSense account for swishquest.com (owner; 18+, payee and tax details).
5. Decision D7 approved with a date.
The ads planner keeps `docs/marketing/ads-readiness.md` current against this list. Full-screen or rewarded ads only
ever through Google's H5 Games Ads programme (no hook point for it exists yet; build it when the programme approves the site).

## Owner to-dos

Decisions (answer the decision's item in the 07:30 / 17:30 report chat with a yes or a no: the next weekly run writes
it to `docs/marketing/decisions.json` and files what it releases; or tell a coding session "approve D5". The generated
list with the tickets waiting on each is `docs/marketing/owner-decisions.md`):
- **D1, which law applies.** `src/configurations/legal.ts` names the operator in Romania and the legal docs work under
  Romanian law; the marketing brief says the Netherlands. This decides whether any analytics exemption from consent
  exists and blocks every tracking ticket.
- **D2, the event table**, and its policy wording. The Privacy Policy today says "There are no third-party analytics"
  and "We do not use … any analytics service" (`src/app/privacy/page.tsx`); it must change before any event is
  collected, possibly with the 14-day notice.
- **D3, Vercel Web Analytics** (a dashboard click, free on Hobby; a paid plan would be a separate money decision).
- **D4, phase 2 in the weekly SEO run.** **D5, the share format.** **D6, Instagram account.** **D7, ads** (no date
  until the conditions above; lawyer and registration cost money). **D8, confirm the do-not-install list** (GA4,
  Clarity, session replay, PostHog, self-hosted Plausible/Umami). **D9, the ad placement map.**

Setup (all free):
- **Vercel Web Analytics (D3)**, only once a home-page notice about page views has been up for 14 days (docs/legal/OPEN_ITEMS.md A3):
  (1) Vercel dashboard → the frontend project → **Analytics** → **Enable** (no Speed Insights, no add-on, no paid plan);
  (2) Settings → Environment Variables → add `NEXT_PUBLIC_VERCEL_ANALYTICS` = `1` for Production;
  (3) redeploy Production (the value is read at build time). See `docs/DEPLOYMENT.md`.
- Optional but recommended: a read-only database role for the run, as the GitHub secret `MARKETING_DATABASE_URL`.
  In Supabase's SQL editor: `create role marketing_ro login password '<new password>'; grant connect on database
  postgres to marketing_ro; grant usage on schema public to marketing_ro; grant select on all tables in schema public
  to marketing_ro; alter default privileges in schema public grant select on tables to marketing_ro;` then the
  connection string with that user (the transaction pooler URL works). Without it the run uses `DATABASE_URL` (the
  read-only transaction still protects the data) and `docs/legal/RECORD_OF_PROCESSING.md`'s GitHub row should name
  the marketing run among the jobs holding the database URL (ticket `mkt-events-privacy` covers it).
- Nothing else new: the run reuses `GOOGLE_SEO_*`, `CLAUDE_CODE_OAUTH_TOKEN`, `DJANGO_SECRET_KEY` and
  `DATABASE_URL`, which the other workflows already have (the board is a branch of this repository, written with the job's own token).
- The workflow starts working once dev is promoted to main.

## What comes later
- **Schedule the scout**: every 14 days (from `lastChecked` in `competitors.json`), in the weekly run or a workflow of its own, with
  the competitor hosts listed at the top of `competitors.md` allowed so it can open pages. Script and environment work (owner decision
  for the hosts); until then the scout is started by hand.
- **Instagram** (D6): a manual four-week Reels test first (question-led Reels from live questions only; questions are
  written only through the owner's question-writer sessions). Only if it shows interest: a Meta developer app, the
  Content Publishing API with the owner approving each post, and an Instagram source in the digest.
- **Vercel Web Analytics in the digest** once enabled, through the Vercel MCP's page-view tools or a script.
- **More roles only with more data**: e.g. a community/launch agent once share cards exist and the owner chooses
  communities to post in; the strategist recommends when the team should grow.

## Competitor tracking and proposals
The team keeps a list of who competes for the same player and proposes features from it (owner, 2026-12-07).

| File | What | Who writes it |
|---|---|---|
| `docs/marketing/competitors.md` | the readable list: the ten closest competitors, one short section per competitor, and a feature matrix against Swish Quest per tier | scout |
| `docs/marketing/competitors.json` | the same facts for a script to diff: name, url, kind, tier (`direct`, `adjacent`, `reference`), features as a list of fixed keys (each with its `source`, URL and date seen), store records of the apps, monetisation, `lastChecked`, `lastFullDiscovery`; at most 40 entries | scout |
| `docs/marketing/proposals.md` | ranked feature proposals, each with what the player gets, who has it, the expected effect and why, size, gate, and what would make it not worth doing | scout (it copies each `Decision:` from the board, where `stefan` decides) |

The flow, with nothing filed without a decision:
1. **The scout proposes.** Every two weeks `marketing-scout` re-checks the list (changed features, new entrants, dead
   sites) with an app-store pass on Google Play and the App Store (rating, ratings count, last update, price model, modes),
   updates the two competitor files (at most 40 entries in three tiers, plus the ranked ten closest) and `proposals.md`,
   and puts the top three open proposals in the top block of `proposals.md`. Once a quarter (`lastFullDiscovery` 90 days
   old or missing) the run is a full discovery of the web and both stores. It reads public pages only (never the private
   digest) and files nothing.
2. **`stefan` decides.** The owner agent reads `proposals.md` in its daily step (`owner-direction` skill) and gives each open
   proposal one outcome: a **ticket** (sure he would want it: written with the `tickets` skill, `--source "marketing proposal <P-id>"`,
   straight to `To Do`), a **question to the owner** (unsure, or it touches money, accounts, legal text, question data or a
   product direction: one inbox item and the ticket waits in `Backlog`), or **no** (one line of reason, parked). The outcome is
   written on the proposal's `Decision:` line; the board stays the source of truth (`board.mjs find-cards --source-fp "marketing proposal <P-id>"`).
3. **The pipeline builds** whatever reached `To Do`; the weekly run's caps do not apply to these tickets because `stefan`, not the
   weekly filer, files them (the owner agent's own limits do: at most five released and three questions a day).

How the facts were gathered matters: the first list (2026-12-07) came from search results and public articles, not from opening
the sites (the session's network refused every competitor host), so every feature row says `source: search` and no entry is
verified first-hand. The hosts a future run needs allowed in the cloud environment, in priority order, are at the top of
`competitors.md`; allowing them is the owner's decision. Once a host is allowed, the scout opens the page and marks the row `source: fetch`.

Scout cost (estimate, nothing measured yet): a regular run has up to 70 searches and 40 page reads on sonnet at medium
effort, roughly 300k fresh input, 4-6M cache-read tokens and 40k output, or about $1.50-2.50 API-equivalent; a full
discovery run has up to 120 searches and 80 page reads, about $2.50-4. That is about 26 runs a year, 4 of them full (the
runs use the Max subscription, so the real cost is a share of its usage limits). The scout has no scheduler yet: today it
is run by hand (`claude -p --agent marketing-scout`); a fortnightly scheduled run is script work (below).

## Files
- `scripts/marketing/run.mjs` (the week), `file-tickets.mjs` (validate, plan), `product_stats.py`, `config.json`,
  `lib/` (gsc, signals, digest, filing, tickets, decisions, state, owner list, agents, git commit), tests next to them.
- `docs/marketing/tickets/`, `decisions.json`, `owner-decisions.md` (generated), `reports/` (one per run, last 12 kept,
  generated), `ads-readiness.md` (ads planner), `strategy.md` (strategist, once it has run).
- `docs/marketing/competitors.md`, `competitors.json`, `proposals.md` (scout; see above).
- State: `marketing/state.json` on `checks-state` (lease, run history, number-free memory).

## Not verified yet
No Google, production database or claude subscription credential was available while this was built: the
Search Console pull, the board listing and filing, the production database read, the agents' runs, the commit to dev
and the workflow itself are covered by unit tests against fixtures and a local dry run (sqlite), not by a live run.
Claude Code 2.1.357 (the version the workflows pin) lists `--agent` and `--effort` in `claude --help`; the run still
detects them there and otherwise passes only `--model` and tells the agent to read its file. The first
live run should be a manual dispatch with `dry_run` on.
