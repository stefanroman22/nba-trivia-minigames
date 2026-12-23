---
name: marketing
description: Marketing team hub for nba-minigames (swishquest.com) — the weekly run's files, the privacy rule for Search Console and product numbers, the ticket format and how tickets reach the team board, owner decisions, the competitor list and the proposals flow. Load it in any marketing agent, or when asked to run the marketing week, write or check a marketing ticket, approve or decline a marketing decision (e.g. "approve D5"), track competitors or write feature proposals, or explain what the marketing team did.
---

# Marketing team

The team exists to grow the number of people who play Swish Quest, with work the autonomous pipeline can build.
It never builds anything itself: it reads the week's data, decides what is worth building, and writes tickets.
Docs: `docs/marketing/README.md` (who runs when, models, owner setup, ads plan). This skill holds the rules every
marketing agent and session shares.

## The week
`scripts/marketing/run.mjs` collects the data with scripts (no model), decides by fixed signals which agent has
something to judge (most weeks: none), runs those agents, files the week's tickets on the team board (`docs/team/BOARD.md`) within the caps,
rewrites `docs/marketing/owner-decisions.md` and `docs/marketing/reports/<date>.md`, and commits `docs/marketing/` to dev.

Files of a run (`Run dir:` in the prompt, under `.ui-check/marketing/runs/<runId>/` in CI):
- `digest.md` — PRIVATE. Every number the team judges from: Search Console (trend, pages, the query view per page,
  country and device), the SEO agent's state, the product database (plays by week and game, guests vs signed-in,
  sign-ups, retention, feedback counts, events once live), the tickets and what the filer would do with each, the
  open decisions, and why each agent woke. Start here; it is meant to be enough.
- `gsc/pageQuery.json` — PRIVATE, every page × query row of 90 days. Read it only for a question the digest cannot
  answer, with Grep for the page you need, never whole.
- `product.json` — PRIVATE, the product numbers as JSON (the same as in the digest).
- `evidence/<ticket id>.md` — PRIVATE, written by you: the numbers and queries behind a ticket. It stays in the run dir
  and goes nowhere else: the ticket on the board is public (the repository and the `team-state` branch are), so the
  filer sends the ticket file's text only, and the ticket says the evidence in words.
- `analysis.md`, `verify.json` (analyst), `plan.json` (growth lead), `ads-proposals.json` (ads planner),
  `strategy-proposals.json` (strategist).

## Privacy (the repo, its logs, the checks-state branch and the workflow artifacts are public)
No search query and no traffic or product number goes into a committed file (`docs/marketing/**`, tickets
included), a board ticket or inbox item, your reply (it lands in a public log), a command line, or anything but the
run dir's private files and the evidence files. Write "the Wordle page gains impressions but few clicks", not the figures; write "a query about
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
(the validator refuses them; use inline backticks, one runnable check per line). Read two of the existing tickets before writing one.

Gate `owner` whenever the ticket needs the owner first: money of any kind (paid plans, add-ons, anything past a free
tier), a new account or key, legal or policy text, a new kind of data collection, questions or game data (written
only through the owner's question-writer sessions; a ticket may reuse live questions, never invent them), anything
in the do-not-install list (D8), or a product direction he has not chosen. Name the decision in `decisions.json` or
propose it (below). Never write a ticket that installs GA4, Microsoft Clarity, session replay, PostHog or a
self-hosted Plausible/Umami.

Check your tickets: `node scripts/marketing/file-tickets.mjs --validate-only --run-dir <runDir>` must print
`tickets: valid (<n>)`; it names each problem without repeating private text. `--plan` shows what the filer would do.

## How a ticket reaches the pipeline
The script files it, never an agent: at most the week's cap of new tickets (2 a week and 3 open at once at today's
traffic; `scripts/marketing/config.json` raises it with organic clicks), deduplicated on the ticket's Source
`marketing fp:[<id>] …` (a ticket ever filed, Done included, is never filed again), owner-gated tickets held until
their decisions are approved, `after:` respected. It goes through `node scripts/board.mjs create-card "<title>"
--body-file <file> --status "To Do" …` (`docs/team/BOARD.md`): an ordinary To Do ticket, Target dev, the ticket file's
text and nothing else; the pipeline picks it up like any other. How any agent files a ticket by hand is the `tickets`
skill (`.claude/skills/tickets/SKILL.md`); the owner agent (`stefan`) and the marketing run use the same command with their
own `--source`. A ticket's file stays as the record; edit a ticket only while it is not on the board.

## Owner decisions: `docs/marketing/decisions.json`
`{ id, question, why, cost, status: open|approved|declined, answeredOn, note }`. Agents only propose (in their
output file, with an explicit `id`: the next free D number, so a new ticket can name it in `decision:`); the run adds
proposals as `open` (a taken id is renumbered and the ticket then fails validation next week, so check the file first). In a session, when the owner says "approve D5" or "decline D5 because
…", set `status`, `answeredOn` (today) and `note` in that file, run `node scripts/marketing/file-tickets.mjs
--validate-only`, and tell him which tickets it releases (the next run files them within the cap). Committing and
pushing follow the project's shipping rule (only when he asks). A decision an agent proposes reaches him as one item in his
inbox (`node scripts/notify.mjs needs-you`, kind `decision`, titled `Marketing D<n>: …`). When he answers it there
(the `team-report` chat records it with `board.mjs decide`), the next weekly run writes his verdict to `decisions.json`
itself (`applyAnswers` in `scripts/marketing/lib/decisions.mjs`: `approved` approves, an answer that opens with a no
declines, anything else stays open with his words in `note`) and files the tickets it releases in the same run.

## Running it by hand
- `npm run marketing:run -- --dry-run` — everything read and judged, nothing filed, committed or stored; the owner
  list and report land in the run dir. Add `--agents off` to skip the models, `--product local` to read the local
  database, `--lead` (or `--analyst`, `--ads`, `--strategy`) to make that agent run this week.
- `npm run marketing:status` — whether this week's run already happened (the workflow's gate).
- `npm run test:marketing` — the unit tests.
The team never writes to the owner directly. What needs him is an inbox item (`node scripts/notify.mjs needs-you <json file>`,
`docs/team/BOARD.md`), made by the run's scripts or by the owner agent; the twice-daily report in his chat lists the open ones, and
he answers there.
A `needs-you` item about something visible on the site carries `images` of the current screen or `noImage`
(`docs/team/BOARD.md`, "Pictures for the owner"): a text change on the site is visual.

## Competitor tracking and proposals
Goal: an accurate list of who competes for the same player and what each has, and feature ideas drawn from it. Files
(public; no private data): `docs/marketing/competitors.md` (readable list and the matrix against Swish Quest),
`docs/marketing/competitors.json` (the same facts, keys fixed, for scripts to diff), `docs/marketing/proposals.md`.

- **Who:** the `marketing-scout` agent (sonnet), every two weeks. It re-checks the list, adds or drops entries, rewrites the
  files and the proposals, and puts the top three open proposals in the file's top block. It never files anything.
- **List:** at most 40 entries, each with a tier (`direct`, `adjacent`, `reference`), and a ranked list of the ten closest
  competitors in `competitors.md`. Every run has an app-store pass (Google Play and the App Store); once a quarter it is a
  full discovery run. Budgets: 70 searches and 40 page fetches, on a full run 120 and 80.
- **Facts:** each feature row carries `source` (`fetch` for a page it opened, `search` for a search result), the URL and the
  date seen, each entry a `confidence`; a feature that was not seen is left out. The scout works from public pages only and never
  reads the private digest.
- **Decision:** the owner agent (`stefan`) reads `proposals.md` in its daily step (the `owner-direction` skill) and
  decides each open proposal, nothing in between: **sure** becomes a board ticket (`tickets` skill, `--source "marketing proposal <P-id>"`);
  **unsure** becomes one inbox question with the ticket in Backlog (`--needs-owner true`); **no** is parked as a
  `[declined]` Backlog ticket with one line of reason. The board holds the decision; the scout copies it onto the
  proposal's `Decision:` line on its next run. Nothing is built without that decision.
- **Rules a proposal obeys:** mechanics only, never a competitor's content, name, art or wording; money, accounts or
  sign-in, legal or consent text, new data collection and question data are `Gate: owner` and a question, never an assumed yes;
  a feature every competitor has and nobody uses is not a gap.
