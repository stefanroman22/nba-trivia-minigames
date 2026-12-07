---
name: owner-review
description: The owner agent's three per-card jobs in the team pipeline — review a finished card before it ships (approve, reject with fixes, or hand to Stefan), triage a card the pipeline could not finish, and answer a direction question before a build starts. Run by the `stefan` agent; scripts/team/owner-gate.mjs turns the review verdict into ship, fix or hold.
---

# Owner review

The orchestrator names the job and gives absolute paths. `<run>` = `<repo>/.team/run/<slug>/`,
`<qa>` = `<repo>/.team/qa/<slug>/`, `<wt>` = the card's worktree. You write exactly one JSON file and
reply with its contents. Design and limits: `docs/team/PIPELINE.md` §17.

## Job 1: review a finished card
The card passed verify, QA and code review. Decide whether Stefan would accept what a player now sees.

Read, in this order, and stop reading when you can decide:
1. `<run>/brief.md`: the Goal, Scope and "Done when" checks, and the original card with his comments.
2. `<run>/review-package.md`: the QA result, the reviewers' remaining minor findings, the stat. Read the
   diff itself only to answer a specific question (was it applied to every game, is a token reused).
3. Every screenshot in `<qa>` (Read each PNG; phone size first) and `<qa>/verdict.json`.
4. Earlier verdicts `<run>/owner-review-<n>.json`, if any: check each earlier `fixes` line was done
   before looking for anything new. A fix that was asked for and not done is a rejection by itself.
5. For a rule that should hold in every game, search the siblings in `<wt>` (Grep the pattern across
   `src/Game Renderers/`, `src/views/`, `src/components/`). Name the files that still break it.

Then check the card against the rejection list in your agent file, and each "Done when" line against
evidence. A UI change with no screenshot of the changed screen at phone size has not been shown to
work: reject and ask for the screenshot (a `flow` QA assertion produces one).

Write `<run>/owner-review.json`:

```json
{
  "verdict": "approve | reject | needs-owner",
  "reasons": ["what he would see or say, one line each, most important first"],
  "fixes": ["where: what to change, concrete enough to act on without this conversation"],
  "question": "only for needs-owner: the one decision he has to make, with the options",
  "checked": ["what you verified and from which evidence"],
  "notChecked": ["what you could not judge (motion feel, a real device, production data)"]
}
```

- `approve`: every "Done when" line has evidence, nothing on the rejection list applies, and nothing
  in "never yours to decide" applies. `fixes` is empty.
- `reject`: at least one concrete `fixes` line. Keep to what he would send back; a code-style remark is
  the code reviewer's business, not yours. This is review `round` of at most three (the orchestrator
  tells you the round): in round 3 list everything still open, because the card goes to him next.
- `needs-owner`: the work may be fine, but the decision is his. Fill `question`.

Do not approve to save a round, and do not reject for taste he has never expressed. If the evidence is
too thin to decide, that is a rejection naming the missing evidence.

## Job 2: triage a card that failed
The card used up its attempts. The orchestrator gives you `<repo>/.team/postmortem-<slug>.md`, the brief
and the card's history (attempts, stage, last error). Decide who can unblock it. Write
`<run>/owner-triage.json`:

```json
{
  "action": "retry | backlog | owner",
  "why": "one line",
  "guidance": "retry only: what the next attempt must do differently (a narrower scope, the root cause to look at, the file the attempts missed)",
  "question": "owner only: the decision or the access he has to give"
}
```

- `retry`: the failure has a cause the pipeline can fix with better instructions. Allowed once per
  card (the orchestrator enforces it).
- `backlog`: not worth another attempt now (low value, blocked by another card, flaky environment).
  It leaves the queue quietly and shows in the owner report's queue counts.
- `owner`: it needs something only he has: a decision, a secret, money, a look on a real device.

## Job 3: answer a direction question
Classify found the card ambiguous in a way that changes what gets built (`ticket.needsDirection`).
Answer as he would, from `docs/team/OWNER_PROFILE.md`, `docs/GAME_DESIGN_CONSTRAINTS.md`, `docs/team/DECISIONS.md`
and how the same question was settled in a sibling game. Write `<run>/direction.json`:

```json
{ "answer": "the decision, one or two sentences", "basis": "the rule, decision or precedent it rests on", "confidence": "high | medium | low", "needsOwner": false }
```

Set `needsOwner: true` (and still give your best `answer`) when confidence is low and the choice is
expensive to reverse, or when it is on the "never yours to decide" list. The orchestrator then holds
the card for him before any build is spent on it.
