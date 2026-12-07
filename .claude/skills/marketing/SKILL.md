---
name: marketing
description: Marketing team hub for nba-minigames (swishquest.com) — the weekly run's files, the privacy rule for Search Console and product numbers, the ticket format and how tickets become Notion cards, owner decisions. Load it in any marketing agent, or when asked to run the marketing week, write or check a marketing ticket, approve or decline a marketing decision (e.g. "approve D5"), or explain what the marketing team did.
---

# Marketing team

The team exists to grow the number of people who play Swish Quest, with work the autonomous pipeline can build.
It never builds anything itself: it reads the week's data, decides what is worth building, and writes tickets.
Docs: `docs/marketing/README.md` (who runs when, models, owner setup, ads plan). This skill holds the rules every
marketing agent and session shares.

## The week
`scripts/marketing/run.mjs` collects the data with scripts (no model), decides by fixed signals which agent has
something to judge (most weeks: none), runs those agents, files the week's tickets as Notion cards within the caps,
rewrites `docs/marketing/owner-decisions.md` and `docs/marketing/reports/<date>.md`, and commits `docs/marketing/` to dev.

Files of a run (`Run dir:` in the prompt, under `.ui-check/marketing/runs/<runId>/` in CI):
- `digest.md` — PRIVATE. Every number the team judges from: Search Console (trend, pages, the query view per page,
  country and device), the SEO agent's state, the product database (plays by week and game, guests vs signed-in,
  sign-ups, retention, feedback counts, events once live), the tickets and what the filer would do with each, the
  open decisions, and why each agent woke. Start here; it is meant to be enough.
- `gsc/pageQuery.json` — PRIVATE, every page × query row of 90 days. Read it only for a question the digest cannot
  answer, with Grep for the page you need, never whole.
- `product.json` — PRIVATE, the product numbers as JSON (the same as in the digest).
- `evidence/<ticket id>.md` — PRIVATE, written by you: the numbers and queries behind a ticket. The filer appends it
  to that ticket's Notion card body, and it goes nowhere else.
- `analysis.md`, `verify.json` (analyst), `plan.json` (growth lead), `ads-proposals.json` (ads planner),
  `strategy-proposals.json` (strategist).

## Privacy (the repo, its logs, the checks-state branch and the workflow artifacts are public)
No search query and no traffic or product number goes into a committed file (`docs/marketing/**`, tickets
included), your reply (it lands in a public log), a command line, or anything but the run dir's private files and
the evidence files. Write "the Wordle page gains impressions but few clicks", not the figures; write "a query about
daily answers", not the query. The scripts enforce it: a ticket with a Search Console figure or one of the run's
private queries is refused and deleted, a public file that fails the check is not committed, and the lead's summary
lines with numbers are dropped. Phrases already public in `scripts/seo/keyword-map.json` are fine.

## Tickets: `docs/marketing/tickets/<id>.md`
One file per ticket, in the prompt-standard format (`docs/team/PROMPT_STANDARD.md`), because the card body is the
brief the pipeline's engine builds from. Front matter, then exactly `## Goal`, `## Context`, `## Scope`,
`## Constraints`, `## Done when`:

    ---
    id: mkt-short-name              # mkt- + lower-case words; never reused
    title: What the player gets     # ≤ 100 chars; the card is titled "[marketing] <title>"
    rank: 12                        # filing order when the lead gives none (1 = first)
    gate: pipeline | owner          # owner: never filed before every decision it names is approved
    decision: D5, D9                # with gate owner: ids in docs/marketing/decisions.json
    kind: growth | seo | tracking | legal | ads
    effect: high | medium | low     # expected effect on the number of players
    category: frontend | backend | fullstack | CI/CD | pipeline | AI | docs
    priority: P1 | P2
    difficulty: trivial | standard | hard
    measure: what to compare 28 days after it ships
    after: mkt-other@Done           # optional: wait until that card reaches the status
    ---

What makes a good ticket here: the goal says what the player gets and why it grows the site; the context points at
the exact files and the research or evidence behind it; the scope ends where the next ticket starts; the constraints
name the stops; Done when has at least one runnable check (a command, a ui-check id) in backticks. No code fences
(Notion renders them as text). Read two of the existing tickets before writing one.

Gate `owner` whenever the ticket needs the owner first: money of any kind (paid plans, add-ons, anything past a free
tier), a new account or key, legal or policy text, a new kind of data collection, questions or game data (written
only through the owner's question-writer sessions; a ticket may reuse live questions, never invent them), anything
in the do-not-install list (D8), or a product direction he has not chosen. Name the decision in `decisions.json` or
propose it (below). Never write a ticket that installs GA4, Microsoft Clarity, session replay, PostHog or a
self-hosted Plausible/Umami.

Check your tickets: `node scripts/marketing/file-tickets.mjs --validate-only --run-dir <runDir>` must print
`tickets: valid (<n>)`; it names each problem without repeating private text. `--plan` shows what the filer would do.

## How a ticket reaches the pipeline
The script files it, never an agent: at most the week's cap of new cards (2 a week and 3 open at once at today's
traffic; `scripts/marketing/config.json` raises it with organic clicks), deduplicated on the card's Source
`marketing fp:[<id>] …` (a ticket ever filed, Done included, is never filed again), owner-gated tickets held until
their decisions are approved, `after:` respected. The card is an ordinary To Do card with Target dev; the pipeline
picks it up like any other. A ticket's file stays as the record; edit a ticket only while it is not on the board.

## Owner decisions: `docs/marketing/decisions.json`
`{ id, question, why, cost, status: open|approved|declined, answeredOn, note }`. Agents only propose (in their
output file, with an explicit `id`: the next free D number, so a new ticket can name it in `decision:`); the run adds
proposals as `open` (a taken id is renumbered and the ticket then fails validation next week, so check the file first). In a session, when the owner says "approve D5" or "decline D5 because
…", set `status`, `answeredOn` (today) and `note` in that file, run `node scripts/marketing/file-tickets.mjs
--validate-only`, and tell him which tickets it releases (the next run files them within the cap). Committing and
pushing follow the project's shipping rule (only when he asks).

## Running it by hand
- `npm run marketing:run -- --dry-run` — everything read and judged, nothing filed, committed or stored; the owner
  list and report land in the run dir. Add `--agents off` to skip the models, `--product local` to read the local
  database, `--lead` (or `--analyst`, `--ads`, `--strategy`) to make that agent run this week.
- `npm run marketing:status` — whether this week's run already happened (the workflow's gate).
- `npm run test:marketing` — the unit tests.
No Slack: the team never posts; the owner's daily report lists what needs him.
