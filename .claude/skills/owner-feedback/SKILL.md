---
name: owner-feedback
description: Record what the owner corrected about work a pipeline or an agent did, so the owner agent decides the same way next time. Use when Stefan changes, rejects or redirects something a pipeline shipped or proposed and then confirms the result is good ("yes that's right now", "good", "ship it"), when he answers a held ticket or an inbox question, or when he states a rule ("always", "never", "from now on", "I don't care about"). Writes to docs/team/OWNER_PROFILE.md and, when a script enforces the rule, to that script's config.
---

# Owner feedback into the profile

Goal: the owner says a thing once. After he has corrected a pipeline's work and confirmed the corrected
result, every pipeline behaves as if it had known. The owner agent (`stefan`) reviews every ticket from
`docs/team/OWNER_PROFILE.md`, so a correction that is not in that file will be made again.

## When it counts

Record a correction when both are true: he changed or rejected something a pipeline, an agent or a
skill did, and he then confirmed the corrected outcome (or stated the rule outright). A change he is
still iterating on is not a rule yet: wait for the confirmation. One-off instructions about the task at
hand ("make this button blue") are not profile material unless he gives the general reason.

## What to write

One entry per rule, in the section of `docs/team/OWNER_PROFILE.md` it belongs to (How he reviews,
Reasons he sends work back, Standing decisions, Taste, Things he does not care about, Money, risk and
production). Each entry says:

- the rule, as a sentence the reviewer can apply to a diff or a screen;
- the reason he gave, or "no reason given";
- the evidence: `(owner, <yyyy-mm-dd>, <what he corrected>)`;
- the confidence tag the file already uses: `[high]` when he stated it as a rule or repeated it,
  `[medium]` when he said it once.

If the new rule contradicts an entry, replace the old entry and keep one line saying what changed and
when; the file's rule is that the newer owner message wins. If it answers one of the Open questions,
delete that question. Keep the file under about 300 lines: merge entries that say the same thing.

Then check whether something enforces it mechanically and update that too, in the same change:

- a surface he wants to see himself → `OWNER_ONLY` in `scripts/team/lib/owner-rules.mjs`;
- a check he wants on every ticket → the gate it belongs to (`scripts/team/verify.mjs`, the
  `owner-review` skill's checklist), not prose alone;
- a project-wide rule → the line in `CLAUDE.md` with `(owner, <date>)`, the way existing rules are written;
- a decision between options → `docs/team/DECISIONS.md`.

A held ticket or an inbox question he answers is recorded first with
`node scripts/board.mjs decide <id> approved|changes|answer --note-file <file>`. That is all such an
answer needs: the daily step of the `owner-direction` skill reads his `decide` answers and turns each one
that holds beyond its ticket into a guideline rule, so do not write a second entry for it here. This skill
is for what `decide` does not record: a correction or a rule he states in a session.

## Boundaries

Write what he said, not what you think he meant: an inference goes in as `[low]` and says "inferred".
Never record private details (names of other people, contact data, money figures): the repository is
public. The profile is product code as far as shipping goes: the change is committed on the working
branch and reaches `dev` and `main` the way he asked for the rest of the session's work.

## Done when

- The correction is findable in `docs/team/OWNER_PROFILE.md` by a grep for its subject, with date and tag.
- Any script or list that enforces it is changed in the same commit.
- You told him in one line what was recorded and where.
