# Cloud Engine Setup

Coding subagents whose **model** and **reasoning effort** are controlled by one named profile,
applied everywhere the agents run.

## Switch the engine profile

```bash
npm run engine            # show current + available profiles
npm run engine fast       # haiku  / low
npm run engine balanced   # sonnet / high   (default)
npm run engine deep       # fable  / xhigh
npm run engine max        # fable  / max    (see caveat)
```

(Equivalent: `node .claude/use-profile.mjs <profile>`.)

This rewrites the `env` block of `.claude/settings.json` and updates `.claude/active-profile`.
**Commit + push** so the cloud surfaces pick it up.

## How one switch reaches every surface

| Surface | Picks up the profile via |
|---|---|
| Local CLI | reads `.claude/settings.json` env on start |
| Claude Code on the web | clones repo, reads committed `.claude/settings.json` env |
| Scheduled routines | clones repo, reads committed `.claude/settings.json` env |
| GitHub Actions | `.github/workflows/claude.yml` extracts the env values from settings.json |

Precedence for a subagent's model (per the Claude Code sub-agents docs) is: the `model` passed
on the spawn call → the agent file's frontmatter `model:` → `CLAUDE_CODE_SUBAGENT_MODEL` → the
parent session's model. Every fleet agent declares a frontmatter model and the orchestrator
passes one explicitly per spawn, so the profile's `subagentModel` is a fallback that rarely
decides anything — the per-task policy in `docs/team/PIPELINE.md` §14 is what governs.
The profile also sets `CLAUDE_CODE_EFFORT_LEVEL`, which is the effort of the main session and the
fallback for an agent whose file has no `effort:` line. Every fleet agent has one (engines, planner,
QA and judges `medium`; reviewers and the owner agent `high`), and a spawn cannot override it, so
changing an agent's effort means editing its file.

## The engines (`.claude/agents/`)

- `frontend-engine` — React/TS/Tailwind/Next.js (`src/`)
- `backend-engine` — Django/DRF (`backend/`) + Socket.IO (`multiplayer_server/`)
- `code-reviewer` — read-only audit (opus by default; `scripts/team/review-package.mjs` picks)
- `stefan` — the owner's stand-in: reviews every finished card, triages failed ones, answers direction
  questions, runs the weekly direction review (`docs/team/PIPELINE.md` §17)
- `ui-check-guest`, `ui-check-account`, `ui-check-games`, `ui-check-multiplayer` — UI-check judges
  (opus / medium): turn one suite's digest into findings (`docs/ui-check/README.md`)
- `logic-check-triage` — Logic Check triage (sonnet / medium): turns a Logic run's failures into findings, only
  when a check failed (`docs/logic-check/README.md`)
- `feature-advisor` — answers Stefan's product questions from research on player behaviour (opus / high); advises
  only, writes only `docs/product/player-research.md`
- `game-gap-finder`, `game-gap-designer` — review one game in every way it can be played and propose the fixes, through the
  `game-gap-finder` skill (analysis opus / high; fixes for complex findings on fable, the others on opus); change no app code
- verify gate — `scripts/team/verify.mjs` (lint / typecheck / build / Django tests; no agent)

`model` in `.claude/settings.json` (`fable`) is the model of an interactive session in this repo, the
owner's own sessions included. The pipeline's orchestrator does not use it: `scripts/team-run.ps1` passes
`--model sonnet`, and a cloud routine's model is chosen in its UI (set it to Sonnet 5.6 for the pipeline
and for the daily report). The aliases are rolling: `fable` = Fable 5.2, `opus` = Opus 5.6,
`sonnet` = Sonnet 5.6, `haiku` = Haiku 5.5. Who uses which, and why: `docs/team/PIPELINE.md` §14.

## Caveat: `max` effort

`npm run engine max` writes `CLAUDE_CODE_EFFORT_LEVEL=max` to `settings.json`. Most surfaces honor it
via the env var, but if a given surface treats `max` as session-only, use `deep` (xhigh) as the
persistent profile and escalate to max at runtime with `/effort max` in that session.

## One-time account setup

1. Push this repo to GitHub (needed for web, routines, and Actions).
2. GitHub Actions: add the `CLAUDE_CODE_OAUTH_TOKEN` repo secret (run `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`) — subscription usage, no API key.
3. Create routines: see `.claude/routines/README.md`.
