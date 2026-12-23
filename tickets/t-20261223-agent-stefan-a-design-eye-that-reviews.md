---
id: "t-20261223-agent-stefan-a-design-eye-that-reviews"
title: "Agent Stefan: a design eye that reviews before the owner and improves every week"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/agent-stefan-a-design-eye"
commit: ""
model: ""
createdAt: "2026-12-23T12:01:03.022Z"
updatedAt: "2026-12-23T15:22:28.223Z"
doneAt: ""
---
## Goal
Agent Stefan has a trained eye for design that gets better every week, and nothing visual reaches the owner before that eye has passed it.

## Context
Owner's words, 2026-12-23:
```
also agent stefan should dveelop and continosuly imrpove design sesen and tocuh and he reveiw before me
```
The `stefan` agent (`.claude/agents/stefan.md`, skill `owner-review`) reviews finished cards against `docs/team/OWNER_PROFILE.md`, mostly as a list of defects to look for. It has no reference pictures, no record of what good looks like on this site, and no measure of how often it agrees with him. His standard, in his words: "Simple, professional, minimalist and smooth".

## Scope
In:
- `docs/team/DESIGN_SENSE.md`: a short visual guide built from this site: hierarchy, spacing, alignment, contrast, copy tone, states and motion, each with one "his yes" and one "his no" example (a picture and one line on why), taken from cards he approved or sent back.
- A design pass in `owner-review` for every card that changes what a player sees, text included: look at the before and after pictures at 360, 390 and desktop width, name the weakest thing on the screen, and either send it back with one concrete improvement or state why it is good enough. It judges whether the change makes the screen better, not only whether it is correct.
- What he receives carries the agent's own verdict in one line and the pictures.
- A learning loop once a week: compare the agent's verdicts with his answers, count agreements and misses, add or correct at most three rules or examples, and study one well-designed daily game or sports site for one idea worth proposing. The weekly note shows the agreement rate.
Out: redesigning screens on its own; retuning motion timings; new colours or fonts.

## Constraints
- Runs on Opus 5.6, which reads screenshots best (see the model ticket).
- Depends on the pictures from t-20261222-show-images-of-the-screen-or-flow-with; build it after that one.
- Borrow principles from other sites, never their look, art or wording.
- Keep the guide under 200 lines: replace a weaker example instead of adding one.

## Done when
- A visual card without a design verdict cannot pass `scripts/team/owner-gate.mjs` (unit test).
- `docs/team/DESIGN_SENSE.md` holds at least 8 pairs of examples, each naming the card it came from.
- On the ten most recent visual cards he judged, the agent's verdict is recorded next to his and the agreement rate is printed.
