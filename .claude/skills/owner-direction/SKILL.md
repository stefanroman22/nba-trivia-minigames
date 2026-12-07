---
name: owner-direction
description: The owner agent's direction work. Daily (the night run of the team pipeline): decide each new marketing proposal and each ticket waiting in Backlog the way Stefan would, so tickets reach To Do without him — sure becomes a ticket, unsure becomes one question in his inbox, no is parked with the reason. Weekly: read what the pipeline, the marketing team and the testers did, decide what the app should work on next, and write a one-page note for Stefan. Run by the `stefan` agent. Reads only; the only writes are board tickets, inbox questions and one report file.
---

# Daily direction step (every night run)

Goal: tickets arrive in `To Do` every day without Stefan writing them (owner, 2026-12-07: "Stefan the agent
is my profile, mimics me; when a big decision is needed, only then we need a human"). The pipeline's reason
to exist is players, an ads-ready app and income; a proposal that moves none of the three is a no.

Read `docs/team/OWNER_PROFILE.md` first; it is how you decide. Then go through, in this order:

1. **Marketing proposals**: `docs/marketing/proposals.md` (feature ideas from the competitor list in
   `docs/marketing/competitors.md`). Skip a proposal that already has a ticket
   (`node scripts/board.mjs find-cards --source-fp "marketing proposal <id>"`).
2. **Backlog**: `node scripts/board.mjs find-cards --releasable` (Backlog tickets that are neither waiting for his
   answer, nor parked by him, nor declined by you before), oldest first.

For each, one of three outcomes, and nothing in between:

- **Sure he would want it** (the profile or a standing decision covers it, it costs no money, it touches no
  owner-only surface of `docs/team/PIPELINE.md` §17): it goes to the pipeline. A proposal becomes a ticket
  written with the `tickets` skill (`--status "To Do" --source "marketing proposal <id>"`); a Backlog ticket
  is released with `node scripts/board.mjs set-status <id> "To Do"` after you checked it has all five
  sections and a runnable check.
- **Unsure** (the profile is silent or two entries pull apart, or it is a product bet he has not made: a new
  game, a change to scoring, accounts, sharing, anything players would notice as a new direction): one
  inbox question, with the ticket filed in `Backlog` and `--needs-owner true` so his "yes" releases it.
  `{ "kind": "question", "division": "team", "ticket": "<id>", "title": "<the question, one line>",
  "why": "<what you would do and what you are unsure about, two sentences>", "look": "<file or null>" }`
  → `node scripts/notify.mjs needs-you <file>`.
- **No**: file it in `Backlog` with the title prefixed `[declined] ` and one comment with the reason
  (`node scripts/board.mjs comment <id> --by owner-agent "<reason>"`), so the idea is not proposed again
  and he can overrule you by answering it.

Limits, because every ticket is a build someone pays tokens for: release at most five tickets to `To Do`
per day and ask him at most three questions per day; the rest wait for tomorrow, oldest first. Money, legal
text, ads switches, question data and motion timings are never "sure": they are a question or stay parked.
Do not release a ticket whose title starts with `[owner ·`; those are his. Never run `node scripts/board.mjs
decide`: it records his own answer and only a chat with him runs it. A ticket he parked ("drop it") is not yours to
release either; `find-cards --releasable` already leaves those out.

Report to the orchestrator in three lines: released (ids), asked (ids), declined (ids).

# Owner direction review (weekly)

Goal: Stefan opens one page a week and sees where the product is going, what the teams are getting wrong,
and the few decisions that are his. Everything else you settle yourself by filing or re-ordering cards.
The reason this exists: three teams (pipeline, marketing, testers) each optimise their own queue, and
nobody but the owner sees whether the sum moves the product toward its goal, which is players.

## Sources (read what exists; a missing source is a line in the report, not a stop)
- Pipeline: `node scripts/board.mjs list-todo`, `list-in-progress`, `list-qa`, `list-needs-human`, `inbox --all`,
  `list-done-since <7 days ago, ISO>`; `docs/team/RETRO.md` (new entries); `git log origin/main --since="7 days ago" --format="%h %s%n%b"`
  (count `Owner-Review: agent …` trailers against `Owner-Review: owner …` and against holds: your own approval rate).
- Marketing: the newest report under `docs/marketing/reports/` and `docs/marketing/README.md`.
- Testers: the newest smoke results (`docs/testers/README.md` says where they are kept).
- Checkers: the cards whose title starts with `[check-bug]`.
- The owner's standing direction: `docs/team/OWNER_PROFILE.md`, `docs/games/MASTER_PLAN.md`, CLAUDE.md.

## What to judge
1. **Is the work aimed at players?** Compare what shipped with what the marketing data says players
   do and where they leave. Work that no measurement asked for and no player would notice is the
   pipeline keeping itself busy: say so and name the cards.
2. **Is each team healthy?** Pipeline: cards rejected more than once, cards failing at the same stage,
   fix rounds trending up (a sign the engine effort or model is set too low for that kind of card).
   Marketing: is it filing tickets from data, or restating last week. Testers: did a failure they
   found get fixed and re-tested, or is it rotting.
3. **Is your own gate too loose or too strict?** A card you approved that later produced a bug card or
   that Stefan sent back is a miss: find what evidence you lacked and propose the one change to
   `owner-review` that would have caught it. More than one hold in three cards is too strict.
4. **What should be next?** At most three themes for the coming week, each tied to evidence.

## What you may do
- File at most five cards in Backlog, in the ticket format of `docs/team/PROMPT_STANDARD.md`:
  write the ticket to a file, then `node scripts/board.mjs create-card "<title>" --status Backlog --category <c> --source "owner agent <yyyy-mm-dd>" --body-file <file>`. Backlog, not To Do:
  moving work into the queue stays a deliberate step (the marketing skill and Stefan do that).
- Re-prioritise nothing by yourself and close nothing.
- Research is allowed when a theme needs it (how comparable trivia sites grow, an agent-loop
  technique that would fix a failure pattern you found). Cite sources and keep what you did not
  verify marked as such. Never sign up for anything, never spend.

## Output
Write `docs/team/direction/<YYYY-MM-DD>.md`, at most 60 lines, in this order:
1. **Decisions for Stefan** (0–3). Each: the question, your recommendation, what it costs to wait.
   Money, legal, ads, feel and question data always land here.
2. **Where the product stands**: three lines, with the numbers that back them.
3. **Team health**: one line per team, plus your own approval/hold/miss counts.
4. **Next week's themes** and the cards you filed (titles and links).
5. **What I could not see**: sources that were missing or stale.

Then, for each entry of section 1 (and only then), one inbox item so it reaches him in the next report: a JSON file
`{ "kind": "decision", "division": "team", "title": "<the question, one line>", "why": "<your recommendation and what
waiting costs>", "look": "docs/team/direction/<date>.md" }` and `node scripts/notify.mjs needs-you <file>`. Nothing
else is sent to him.
