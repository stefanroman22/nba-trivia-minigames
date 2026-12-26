---
id: "t-20261222-move-every-pipeline-agent-to-the"
title: "Move every pipeline agent to the current models (Opus 5.6, Sonnet 5.6, Fable 5.2)"
status: "Done"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-22"
needsOwner: false
paused: false
attempts: 0
branch: "team/move-every-pipeline-agent-to"
commit: "f4ab8ea8b4461c1b78102e0dc69421bbe683172a"
model: "sonnet · medium"
createdAt: "2026-12-22T07:39:09.538Z"
updatedAt: "2026-12-26T10:11:28.730Z"
doneAt: "2026-12-26T10:11:28.730Z"
---
## Goal
Every pipeline agent runs on the current Claude models, matched to its work by the published guidance.

## Context
Owner's words, 2026-12-22, with Anthropic's "Where to start with Claude Opus 5.6" table:
```
Also make sure to update very pipeline model given the current model release and guidliens
```
The table: drawings, screenshots, 3D or mouse work → Opus 5.6. Open problems with a score to beat → Opus 5.6. Common features and bug fixes → Opus 5.6 at medium effort. Fast back-and-forth where a person reads every response → Opus 5.6 or Sonnet 5.6. Managing a large team of agents, or days of unattended work → Fable 5.2. A prompt that already works well on Opus 5.5 → run both.
Current ids: `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-fable-5-2`, `claude-haiku-5-5`. Prices per token are unchanged from the 5.5 models. The default effort of both 5.6 models is medium.
The policy is `docs/team/PIPELINE.md` §14; models are set in `.claude/agents/*.md`, `.claude/profiles.json`, `.claude/skills/classify/SKILL.md`, `scripts/team/review-package.mjs`, `scripts/marketing/config.json`, `scripts/check-run.mjs`, `scripts/security/run.mjs`, `scripts/seo/run.mjs`. They use aliases. The workflows pin `@anthropic-ai/claude-code@2.1.285`, which may resolve an alias to an older model.
The cloud routine "NBA team pipeline" was set to `claude-sonnet-5-6` on 2026-12-22.

## Scope
In:
- Engines: Opus at medium for features and bug fixes (the default); Sonnet for trivial and mechanical cards; the escalation in fix round 3 goes to Fable.
- `browser-qa` and the four `ui-check-*` judges: Opus at medium, because they judge screenshots.
- `stefan`, `code-reviewer`, `motion-reviewer`, `marketing-growth-lead`: stay on Opus, now 5.6.
- Design round, weekly direction, marketing strategy, SEO: stay on Fable 5.2.
- Orchestrator, classify, plans, triage, reports, analyst, scout: Sonnet 5.6. The orchestrator follows a script with at most two lanes, so it is not the "large team" case.
- Raise the pinned CLI to a version whose aliases resolve to the ids above, in every workflow and in `scripts/security/install-tools.sh`.
- §14, `PROMPT_STANDARD.md` and `.claude/README.md`: new table and version names. Read Anthropic's Opus 5.6 and Sonnet 5.6 prompting guidance and remove advice that only applied to 5.5.
Out: `scripts/game-cards`, product code.

## Constraints
- "Run both" applies to reviewer prompts: compare Opus 5.6 with the last ten recorded reviews before changing any reviewer wording.
- Usage: engines on Opus cost about twice Sonnet per token. Compare `fixCycles` and run time over the first ten cards; if fix rounds do not drop, report it so the owner can move the default back.
- No paid API key: the pipelines run on the owner's subscription.

## Done when
- `git grep -nE "(Opus|Sonnet) 5\.5|(opus|sonnet)-5-5" -- .claude docs/team/PIPELINE.md docs/team/PROMPT_STANDARD.md scripts .github` finds nothing except dated history lines.
- With the pinned CLI, a one-word prompt with `--model opus --output-format json` reports `claude-opus-5-6`, and `--model sonnet` reports `claude-sonnet-5-6`.
- The existing tests under `scripts/` pass.
