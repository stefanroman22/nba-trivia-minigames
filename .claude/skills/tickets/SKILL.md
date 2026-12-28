---
name: tickets
description: Turn what the owner says in a chat (a brain dump, a list of ideas, bug reports, screenshots, a long voice-typed message) into individual tickets on the team board, each written to the prompt standard, so the pipeline picks them up at its next scheduled run. Use when Stefan says "make tickets", "ticket this", "add this to the pipeline", "queue this", drops several asks in one message, or answers "yes, do it" to a proposal. Also used by the owner agent and the marketing team to file their own tickets.
---

# Tickets from a chat

Goal: the owner talks, and what he said becomes tickets an engine can finish without asking him again.
One message from him often holds several unrelated asks, half-formed; the value of this skill is the
splitting and the missing detail, not the filing.

The ticket format and its rules are `docs/team/PROMPT_STANDARD.md` ("The ticket format"); the board is
`docs/team/BOARD.md`. Read both once per session. `docs/team/OWNER_PROFILE.md` answers most "what would
he want here" questions, so read the sections that touch the ask before you ask him anything.

## What to do

1. **Split.** One ticket is one deliverable that one engine finishes in one run. An ask that spans the
   API and the UI in a fixed order stays one `fullstack` ticket and says the order in Scope. An ask
   that needs a decision first is two tickets: the question (see step 4) and the work that waits on it.
   Several small fixes on the same screen may share one ticket; unrelated fixes may not.
2. **Find what he did not say.** For each ticket, look in the repo for the screen, the component, the
   endpoint and the existing rule (`docs/CODE_MAP.md` is the index, `docs/GAME_DESIGN_CONSTRAINTS.md` for
   any game UI). Put file paths in Context. Check the board for the same ask
   (`node scripts/board.mjs find-cards --title "<words>"`): a duplicate gets a comment on the existing
   ticket instead of a new one.
3. **Write it** in the five sections (Goal, Context, Scope, Constraints, Done when). Done when holds at
   least one check that comes back pass or fail: a command, a ui-check id from
   `scripts/ui-check/CHECKS.md`, or a browser assertion (`route` + `selector` + `expect`). His own words
   go into Context as a fenced quote, so the engine sees the original ask.
4. **Stops.** A ticket that needs his money, a secret, legal text, question data, or a surface in the
   owner-only list (`docs/team/PIPELINE.md` §17) is still filed, with `--needs-owner true` and the
   question in the first line of Context. Question data is never a pipeline ticket: say that it goes
   through the question writer in a session he starts, and file nothing.
   A question about something visible on the site is also filed as a `needs-you` item with `images` of the current
   screen or `noImage` (`docs/team/BOARD.md`, "Pictures for the owner"): a text change on the site is visual.
5. **Ask only what changes the ticket.** If two readings of an ask lead to different work and the
   profile does not settle it, ask him once, all questions together, before filing. Do not ask about
   things you can decide and note under Constraints.
6. **File.** Write each ticket body to a file and run
   `node scripts/board.mjs create-card "<title>" --body-file <file> --status "To Do" --priority <P0|P1|P2> --category <category> --source "owner chat <yyyy-mm-dd>"`.
   Tickets from the owner go straight to `To Do`: he asked for them. Priority: P0 only for something
   broken for players now; P1 for what he called important or what blocks other tickets; else P2.
   **The board is public** (the repository is, and tickets are files on its branch `team-state`). A ticket
   never holds a name, an email, a player's data, a secret, a Search Console query or figure, the name of
   another project of his, or the steps to abuse a hole that is not fixed yet (name the file and what must
   hold instead). A screenshot is attached (`--attach <file>`) only when it shows nothing of that kind;
   otherwise describe what it shows in Context and attach nothing.
7. **Report** in the chat: one line per ticket (id, title, priority), which ones wait for him and why,
   and when the pipeline next runs. Nothing else.

## Tickets filed by agents

The owner agent (`stefan`) and the marketing team use the same command with their own `--source`
(`owner agent <date>`, `marketing <ticket id>`). An agent's ticket goes to `To Do` only when the owner
agent has judged it against the profile and is sure; when it is unsure it files an inbox question
(`node scripts/notify.mjs needs-you <json>`) and the ticket waits in `Backlog`.

## Done when

- Every ask in the owner's message is in exactly one of: a filed ticket, a comment on an existing
  ticket, a question to him, or a named reason it was not filed.
- `node scripts/board.mjs get-card <id>` shows each new ticket with all five sections.
