---
name: owner-direction
description: The owner agent's periodic direction review — once a week it reads what the pipeline, the marketing team and the testers did, decides what the app should work on next, files at most five cards, and writes a one-page note for Stefan. Run by the `stefan` agent on fable. Reads only; the only writes are Backlog cards and one report file.
---

# Owner direction review (weekly)

Goal: Stefan opens one page a week and sees where the product is going, what the teams are getting wrong,
and the few decisions that are his. Everything else you settle yourself by filing or re-ordering cards.
The reason this exists: three teams (pipeline, marketing, testers) each optimise their own queue, and
nobody but the owner sees whether the sum moves the product toward its goal, which is players.

## Sources (read what exists; a missing source is a line in the report, not a stop)
- Pipeline: `node scripts/notion.mjs list-todo`, `list-in-progress`, `list-qa`, `list-needs-human`,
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
  `node scripts/notion.mjs create-card "<title>" --category <c> --body "<ticket>"`. Backlog, not To Do:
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

Then post nothing to Slack yourself. The daily report picks up a "Decisions for Stefan" section only if
it is not empty: `node scripts/slack.mjs post-text owner "<one line per decision, with the file path>"`
is run by the routine that invoked you, when section 1 has entries.
