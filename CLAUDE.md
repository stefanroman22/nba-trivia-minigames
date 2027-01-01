# nba-minigames — Project Guide for Claude Code

NBA trivia minigames. Frontend: React 19 + TypeScript + Next.js 16 (App Router, every page server-rendered) + Tailwind 4. Backend: Django + DRF. Realtime: Socket.IO server for multiplayer.

## Services & ports
- Django API — `backend/`, port **8000** (`python manage.py runserver 8000`)
- Socket.IO multiplayer — `multiplayer_server/`, port **4000** (`node src/index.js`)
- Next.js + React frontend — repo root `src/` (routes in `src/app/`), port **5173** (`npm run dev`)

Single-player needs only the Django API; "Play Online" also needs the socket server.

`npm run dev` probes :8000/:4000 first and falls back to the deployed backend when they're down — see `docs/DEPLOYMENT.md` → Environments.

## Live UI testing in the real browser
`npm run chrome:debug` starts a Chrome with CDP on port 9222 using a dedicated
profile at `~/.chrome-claude-debug` (Chrome 136+ ignores the debug port on the
default profile, hence the separate one). The profile persists, so log in once.

With it running, the `chrome` MCP server (see `../.mcp.json`) drives that exact
window — same tab, same session, visible to you. Prefer its `mcp__chrome__*`
tools over the sandboxed `mcp__plugin_playwright_playwright__*` ones, which get
a blank throwaway profile and cannot see logged-in state.

For a full automated UI audit use the `ui-check` skill; to fix its findings, the `ui-fix` skill.
For API / socket / page-status checks use the `logic-check` skill. The weekly run (Sundays 02:00 Europe/Paris,
`scripts/check-run.mjs`: GitHub Actions `checks-weekly.yml` with the PC off, or the PC's Task Scheduler task `nba-checks`)
runs Logic Check, then UI check, on `main` and pushes both checkers' cards; their channel, cards ledger and notes live
on the branch `checks-state` (never merge it). After a manual skill run: `node scripts/check-core/state.mjs sync`.
Any UI fix asked for in chat goes through the `frontend-engine` agent and is then proven with the matching
ui-check checks on every viewport (7 full sizes, plus 5 look sizes for the checks tagged for them: `node scripts/ui-check/run.mjs --only "<ids from scripts/ui-check/CHECKS.md>" --vp all --mode dev`),
and every changed screen is looked at on five sizes (`node scripts/ui-check/look.mjs --at /<route>`, UI-30 to UI-37);
if it is an existing finding, use `ui-fix <id>` instead (it does both plus review).

## Show the owner before anything ships (owner, 2026-12-23)
In a session with the owner, every change he can see in a game or page is shown to him before it is called ready:
1. Run the app locally and open the changed screen yourself: Django on :8000 first (a venv outside the repo,
   `backend/requirements.txt`, `DJANGO_DEBUG=True`, sqlite, `migrate`), then `npm run dev`. The deployed backend is
   blocked from cloud sessions, and is production data anywhere else.
2. Send screenshots of it, phone and desktop, in every state the change touches (idle, playing, feedback,
   end of game). For a fix or restyle, include the "before".
3. Session on his PC: leave the server running and give the direct link to the screen
   (`http://localhost:5173/<route>`). Cloud session: its localhost is not reachable from his device, so say so and
   rely on the screenshots; never hand him a dead link. If the app can't run, say why.
4. Iterate until he is happy, then wait: only his explicit "push to dev" ships it (see Shipping).
   "Looks good" on its own is not a push.

## Commands that aren't guessable
- Standalone typecheck: `npx next typegen && npx tsc --noEmit` (`npm run build` also type-checks).

## Structure gotcha
- Page-level components live in `src/views/`, not `src/pages/` — Next.js owns the `pages` name.
  Routes are thin wrappers in `src/app/`.

## Conventions
- **Money is always a human decision.** Never take an action that implies the owner pays —
  paid services or plan upgrades, enabling billing, domains, add-ons, exceeding a free
  tier, payment details. Stop and ask (pipeline agents: park with a note naming the cost).
- Surgical changes only — match existing style; don't refactor unrelated code.
- TypeScript strict; build must pass `next build`.
- Next.js 16 differs from older releases (Turbopack, async `params`, no `next lint`) — check the bundled
  docs in `node_modules/next/dist/docs/` before writing routing, config or metadata code.
- URLs/secrets come from env (`.env`, `backend/.env`); never hardcode or commit them.
- **Build and typecheck run only right before a commit or a push to `dev` (owner, 2026-10-25).**
  Never run `next build` or the typecheck (`npx next typegen && npx tsc --noEmit`) as an
  intermediate check while you work: run them once, just before committing or pushing to `dev`,
  or when the owner explicitly asks. Lint and tests follow the same rule, except a change you
  can't verify by reading (models/migrations, settings config). In the autonomous pipeline the
  verify stage runs them on the diff anyway, so an engine repeating them is pure duplication.

## Shipping — push to `dev` only when asked; `main` only when asked
**In a session with the owner, nothing is pushed or merged — not to `dev`, not to `main` — until the
owner asks for it in the conversation** ("push it to dev", "merge it", "promote", "ship it to prod").
This covers every PR to `dev` or `main`, follow-up fixes included, and the skills that ship
(`ui-fix`, `promote-to-prod`). Finish and verify the work, commit it on a feature branch if useful,
then stop and report what is ready to go where. (The unattended team pipeline and the weekly
checker run keep their own documented flows: they have no owner in the loop.)

**Exception — the owner review (owner, 2026-12-07).** In the unattended team pipeline an owner
agent (`stefan`) reviews every finished card. A card it approves ships to `dev` with the commit
trailer `Owner-Review: agent <patch id>`. **It does not reach `main` by itself: every release starts with the owner's
word (owner, 2026-12-27; `ownerGate.autoPromote` is `off`).** Turned on, `auto-promote.yml` promotes `dev` when every
commit `main` lacks carries such a trailer. A card it cannot clear in three
reviews, or that touches an owner-only surface (legal, ads, auth, migrations, the relay, CI, game
data, motion timings) that no class of `docs/team/PIPELINE.md` §17 clears (owner, 2026-12-22: clear
cases, security fixes included, proven from the diff by the script), is held on `review/<slug>` for the
owner. Once he
approves a held card, it ships to `dev`, and such a held change to an owner-only surface reaches
`main` only when he promotes by hand. Never add that trailer by hand, and
never in a session with the owner: session work has no trailer, so it waits for the owner's promote
as before. Switch: `ownerGate.autoPromote` in `.claude/team/config.json`. `docs/team/PIPELINE.md` §17.

When the owner asks for `dev` (quick, so he can look at it on dev.swishquest.com: lint, secret scan and builds only,
no UI or Logic checks; owner, 2026-12-27):
1. Push the feature branch, open the PR to `dev` (`gh pr create --base dev`), and wait
   for the checks (`gh pr checks <n> --watch`). `gh` must be on the `stefanroman22` account.
2. Merge it yourself (`gh pr merge <n> --merge --delete-branch`; the team pipeline squashes its own).
3. **Stop there and report it's on `dev`.** Do not trigger, run, or wait on the "Promote dev to
   main" workflow, and do not otherwise push/merge into `main` — merging to `dev` is never itself
   a request to ship to production, no matter how small or well-tested the change is.

Promotion to `main`/production only happens when the owner explicitly asks for it in the
conversation (e.g. "promote this", "ship it to prod", "push dev to main") or runs the "Promote dev
to main" workflow themselves. `.github/workflows/dev-ci.yml`'s promote job runs **only** on a
`workflow_dispatch` (`gh workflow run dev-ci.yml` or "Run workflow" in the Actions tab). A push or
PR merge into `dev` does not promote by itself, and the one automatic dispatcher, `auto-promote.yml`, is off.
**The checks run then, and only those the changes can touch** (`scripts/release-select`). All pass → live, without
asking again. One fails → fix it on `dev`, promote again (only that check and what the fix can touch run). The fix changed
something visible → show him first and wait for his OK.

Once promotion is explicitly requested, follow the `promote-to-prod` skill
(`.claude/skills/promote-to-prod/SKILL.md`) — trigger, watch both deploys, verify production,
fix forward or roll back. Never leave production broken and just report it.

Beyond "wait for the owner's ask" the standing stops still apply: anything that costs money, a
secret you don't have, and deleting data you didn't create. Merge only what actually works — a
known error is a blocker.

**Game data (owner, 2026-10-30).** Questions are written only through the prompt-driven question
writer (`.claude/skills/nba-question-writer`), in a session the owner starts; no automation
generates, checks or publishes questions, and there is no Checker agent. A question the writer
finishes (clarified with the owner, built to the game's rules, deduplicated, every valid answer
accepted) goes live with the owner's go-ahead in that session. Code changes are never covered by
this: they still need the owner's promote.

**Points of a game (owner, 2026-12-23).** What a game pays is changed in `src/utils/gameScoring.ts` only, with the
`game-points` skill. The texts are computed from it, `npm run points:sync` rewrites the other copies (a hook runs it after every
edit there), and `npm run check:game-points` (part of lint, so CI too) fails when one place still disagrees.

**Exception — updates of the checks (owner, 2026-12-30).** The `checks-sync` skill merges its own pull request into `dev` without asking:
only checks, their catalogue and `scripts/check-coverage/map.json`, and only when `scripts/check-coverage/guard.mjs`, a second
reader and CI agree. Never the app, never `main`.

**Exception — checker findings (owner, 2026-10-15).** Checker findings (ui-check, later
logic-check) are the standing exception: `ui-fix` and pipeline cards with `Target = main` ship to
`main` via the hotfix flow (branch from main, into main — `ui-fix` by a merged PR, the pipeline by
fast-forward — then a back-merge PR main → dev; relay changes parked for the owner). Everything
else still stops at dev. In a session with the owner, `ui-fix` still waits for the owner's ask
before it pushes (see above).

## Building or touching any game's UI — read this first
**`docs/GAME_DESIGN_CONSTRAINTS.md` is mandatory reading before writing or reviewing any game
renderer** (`src/Game Renderers/*.tsx`). It defines the shared shell every game must fit into
(idle screen, loading, progress bar, feedback popup, end-of-game), exact spacing/token values, and
numbered rules with ❌/✅ examples and DevTools acceptance tests. Violating it is the single most
common way a new or edited game ends up inconsistent with the rest of the app.

## Documentation map
| Doc | Read it when you're... |
|---|---|
| `docs/GAME_DESIGN_CONSTRAINTS.md` | building or reviewing any game's UI (see above — mandatory) |
| `docs/constraints/UI_SHELL_CONSTRAINTS.md` | changing anything players see outside a game: pages, header, footer, windows, notices, forms, wording (UI-38 to UI-46: what may be on a screen at all) |
| `docs/STYLE_GUIDE.md` | choosing a colour, font, size, spacing or corner, in the app or in a marketing image |
| `docs/marketing/brand/VIDEO_STYLE.md` | making any Swish Quest video: the shared video guide, the brand on top, and the steps (the owner approves a still of every frame before it is animated) |
| `docs/ARCHITECTURE.md` | changing how the frontend/backend/multiplayer/DB talk to each other |
| `docs/DATA_PIPELINE.md` | touching `trivia/data_pipeline/`, adding a data source, or changing how pools are built |
| `docs/DEPLOYMENT.md` | changing env vars, hosting config, or anything that affects production |
| `docs/CREDENTIALS.md` | creating/rotating any token — expiry dates, blast radius, rotation steps (update it in the same commit) |
| `src/utils/gameContext.ts` | asking what a game is: who can play, points, question source, whether it has or suits levels (`npm run -s difficulty -- context`); a new game needs an entry |
| `docs/product/online-standin.md` | touching the online bot (Guest9917), random 1v1 or a series of games |
| `docs/games/MASTER_PLAN.md` | adding a new game or checking what's already shipped/planned |
| `.claude/README.md` | changing the coding-agent model/effort profile |
| `docs/team/PIPELINE.md` | operating or debugging the autonomous team pipeline (§12 board, inbox and reports, §14 models, §17 owner gate and auto-promotion) |
| `docs/team/BOARD.md` | reading or writing a ticket, an inbox item or a run record (`scripts/board.mjs`, `scripts/notify.mjs`, the `team-state` branch) |
| `docs/team/PROMPT_STANDARD.md` | writing a card, a ticket, a brief or a prompt for another agent |
| `docs/team/OWNER_PROFILE.md` | judging whether the owner would accept a change (the owner agent's evidence base) |
| `docs/ui-check/README.md` | running UI audits or fixing UI-check findings |
| `docs/logic-check/README.md` | running Logic Check (API, socket, page status), fixing its findings, or the nightly `nba-checks` run and its block/catch-up channel |
| `docs/marketing/README.md` | the marketing team: the weekly run, its tickets, the owner decisions (D1–D9), ads readiness |
| `docs/product/player-research.md` | deciding what a feature should do or whether to build it: checked research on player behaviour and past answers (the `feature-advisor` agent answers new questions) |
| `docs/testers/CHECK_COVERAGE.md` | adding or removing a page, game, API address, game server event or feature: how the release checks stay in step (`map.json`, the `checks-sync` skill) |
| `docs/testers/README.md` | the daily smoke (`npm run smoke`), when each scheduled check runs, or why a scheduled run was skipped |
| `docs/CACHING_SCALING_PLAN.md` | deciding whether friends/leaderboard data needs Redis caching, or touching `users/leaderboard.py`/`users/friends.py`'s query shape |

## Coding engines & profiles
Subagent models/effort follow a named profile: `npm run engine <fast|balanced|deep|max>`. The per-task
model policy (which work goes to fable/opus/sonnet/haiku) is `docs/team/PIPELINE.md` §14. See `.claude/README.md`.

## Autonomous team pipeline
An unattended pipeline turns board tickets into commits on `dev` (check cards with
`Target = main`: on `main`, see Shipping): intake → classify → brief →
[plan] → build → verify → QA → review → owner review → ship, run headlessly via the `team-run` skill (a scheduled
cloud routine, plus `npm run team` on demand). The mechanical steps are scripts in `scripts/team/`;
agents work from one generated brief per card (`.team/run/<slug>/brief.md`) and are resumed, not
respawned, when a gate fails. The board is files on the branch `team-state` (`docs/team/BOARD.md`; never merge it, and nothing private goes on
it: the repository is public). There is no Notion board and no Slack (owner, 2026-12-07).
**How work reaches the pipeline and how the owner is reached (owner, 2026-12-07).** Tickets come from the
owner in a chat (the `tickets` skill splits what he says into tickets written to `docs/team/PROMPT_STANDARD.md`
and files them `To Do`) or from the owner agent's daily step (`owner-direction` skill: marketing proposals and
Backlog tickets become a ticket, a question for him, or a parked no). He is told what needs him twice a
day, for 07:30 and 17:30 Europe/Amsterdam, in one standing chat, "Swish Quest reports" (`team-report` skill),
and answers there; that chat records the answer with `node scripts/board.mjs decide`. When he corrects something a pipeline did and
confirms the result, record the rule with the `owner-feedback` skill in the same session, so the owner agent
decides the same way next time. The admin page (`/admin` → Divisions) shows every division's last runs.
Task worktrees live under `C:\Users\stefa\.team-worktrees`, never in this checkout — never build
pipeline tasks in the main checkout. See `docs/team/PIPELINE.md`.
