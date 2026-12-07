# Autonomous Team Pipeline — Operator Manual

## 1. What it is

An autonomous coding pipeline: you write task cards on a Notion board, and unattended
agent runs pick them up, build them (intake → classify → brief → [plan, hard only] → build →
verify → QA → review → owner review), and push each finished one straight to `dev` — no PR. Since
2026-12-07 an owner agent reviews every finished card the way Stefan would; what it approves may be
promoted to production without him, and what it cannot clear in three reviews is held for him (§17). Since 2026-10-03 (v2) the mechanical steps are scripts under `scripts/team/` (intake,
brief, verify, qa, review-package); agents do classify, planning, building and reviewing, work
from one generated brief per card (`.team/run/<slug>/brief.md`) instead of re-reading the
constraint docs, and a failed gate resumes the same engine instead of spawning a new one. Up to
two cards with disjoint areas run at once. Design: `designs/2026-10-03-pipeline-v2-loop-architecture.md`. You mostly
interact with it through Notion, and you hear from it in one Slack channel, only when it needs you (§12).

**SEO rules before dev** (`docs/seo/README.md` "Before dev"). When a plan file is an SEO path
(`scripts/seo/lib/seo-paths.mjs`: pages, layouts, sitemap, robots, `GameUtils.tsx`, the SEO config…), the brief quotes
`docs/constraints/SEO_CONSTRAINTS.md`. Gate 1 runs `npm run check:seo` (inside `npm run lint`, or alone for an
SEO-only config change). Gate 2, on an SEO diff with the production build served, runs the IX audit and the on-page
check against the lane's build as swishquest.com before the browser starts: IX failures are QA failures
(`seo IX-nn: …`); on-page results, infra and transient results are notes; a non-SEO diff runs neither.

## 2. Daily use

The board has five columns. Write cards in **Backlog** while you're still thinking; drag a card
to **To Do** when it's ready (title = the ticket, Category = one of frontend / backend /
fullstack / CI/CD / pipeline / AI / docs, Priority optional). Put details, mockups and
screenshots in the card body; you can also drop files on the `Attachments` property or add
them later as a comment with an image — the pipeline reads all three. The next run (02:00,
10:00, or `npm run team`) claims To Do cards, works them, and pushes each finished one to
`dev`; the card moves to **QA**. You are not told about it: the owner agent already reviewed it.
When every commit on `dev` was cleared that way, `dev` is promoted to `main` by itself and the
cards move to **Done** (§17). A card the owner agent could not clear is held on a branch and shows
up in `#pipeline` as "🟡 Needs you": react ✅ to ship it, or 🔄 and reply with what to change.
Once a day at 17:30 one report lists what needs you and what reached production. You can still
promote by hand at any time ("Promote dev to main" in the Actions tab, or `gh workflow run
dev-ci.yml`); that is also the way to release commits the owner agent did not review (session
work, owner-only surfaces). The `CONTROL` row's `Paused` checkbox is the global kill switch, and
`ownerGate.autoPromote: "off"` in `.claude/team/config.json` stops automatic promotion alone.

**Queue order.** A run takes `P0` cards first, then `P1`, then `P2`, oldest first within a priority.
Notion timestamps only have minute precision, so cards created in the same minute have no
guaranteed order. When order matters (for example one card depends on another), put them in
different priorities, or create them a minute apart. `node scripts/notion.mjs set-props <id>
--priority P0|P1|P2 [--difficulty trivial|standard|hard] [--title "..."]` edits an existing card;
`create-card` takes the same flags plus `--body-file <markdown>` with `![caption](local-image)` lines
(uploaded and embedded in place). A `Difficulty` set on the card overrides classify's own guess.
In PowerShell avoid double quotes inside a title argument (they get stripped); use single quotes.

## 3. Triggers

- **Windows scheduled task** `nba-team-pipeline` — runs every 2 hours, 08:00–24:00 daily
  (registered via `scripts/register-team-cron.ps1`).
- **Manual**: `npm run team` from the repo root, any time.
- **From your phone**: add or edit a card and set it to To Do — no run needed on your
  end, it's picked up by the next scheduled run.

## 4. Status meanings

- **Backlog** — draft; the pipeline ignores it.
- **To Do** — queued; the next run claims it (unless `Needs human` is checked).
- **In progress** — a run owns it. If a run dies mid-task the card stays here and the next run
  resumes it from `.team/run/<slug>/state.json` (intake detects the existing run dir).
- **QA** — its commit is on `dev` (and on the dev Vercel site), waiting for promotion to `main`
  (automatic when everything on `dev` was cleared, §17; otherwise yours).
  **QA with `Needs human` ✔ and a `Branch` of `review/<slug>`** — held for you: finished work that is
  on that branch and not on `dev`. Your ✅ or 🔄 on its Slack card moves it on.
- **Done** — its commit is on `main` (production). Only `main-sync.yml` sets this.

Card properties the pipeline fills: `Model` (who built it, e.g. `sonnet · high · plan fable`),
`Attempts`, `Needs human`, `Commit`, `Branch`, `Difficulty`. `Priority` (P0/P1/P2) is yours.

## 5. When a task fails

A post-mortem comment goes on the Notion card (and into `docs/team/RETRO.md`); the card goes back to
**To Do** with `Attempts` +1 and is retried next run. You are not told. After the second failure the
owner agent triages it once: retry with guidance (one more attempt), move it to Backlog, or hand it
to you. Only the last case reaches Slack, as a ❌ card that says what it needs from you; the card
then has **Needs human** checked and is skipped until you uncheck it. Fix the spec (clarify scope,
add context or a screenshot as a comment), uncheck `Needs human`, and it is back in the queue.

## 6. Protected paths

`.github/workflows/`, `vercel.json`, `package.json`, `package-lock.json`, `backend/requirements.txt`
reach `dev` like any other change (the in-run review still covers them) — there's no separate
gate for them beyond that, since promoting to production is already a deliberate, manual step
you take with your own eyes on `dev` first.

## 7. Where things live

- **Skills** — `.claude/skills/` (e.g. `team-run`, `ship`, `classify`, `qa-protocol`).
- **Agents** — `.claude/agents/` (`planner-architect`, `frontend-engine`, `backend-engine`,
  `browser-qa`, `code-reviewer`, `motion-reviewer`). Verify is a script (`scripts/team/verify.mjs`), not an agent.
- **Run state** — `.team/run/<slug>/`: `card.json` (spec + props), `classify.json`, `brief.md`
  (the context pack every agent reads), `build-report.json`, `verify.json`, `review-package.md`
  and `state.json` (stage, fix rounds per gate, engine agent ids, base sha). Deleted on ship or
  fail; a leftover dir means a run died and intake resumes it. (`.team/journal.json` was v1.)
- **Scripts** — `scripts/team/{intake,brief,verify,qa,review-package}.mjs` with pure libs and
  `node --test` tests under `scripts/team/lib/`. `.claude/team/qa-map.json` maps touched files to
  the games/routes QA exercises.
- **Logs** — `.team/logs/` (one file per run). Written by PowerShell's
  `Tee-Object`, which defaults to **UTF-16LE** — open with a UTF-16-aware viewer, not a
  plain `cat`/UTF-8 tool, or the text will look mangled.
- **QA evidence** — `.team/qa/<slug>/` (screenshots + `verdict.json` per task).
- **Worktrees** — `C:\Users\stefa\.team-worktrees\<slug>` — isolated checkouts the
  pipeline builds in; your main checkout's working tree is never touched by pipeline git
  commands beyond `fetch`/`worktree add|remove`.

## 8. Prerequisites / environment gotchas (read before troubleshooting anything else)

a. **gh CLI account.** This machine has two `gh` accounts. Ship/merge steps need
   `gh` authenticated as **`stefanroman22`** (ADMIN on origin) —
   `gh auth switch --user stefanroman22`. If the active account is
   **`jimmedeknatel8`** (READ-only), pushes, PR creation, and merges will fail. Check
   `gh auth status` if any ship/merge step errors out.

b. **PowerShell PATH gap.** This machine's PATH does not include the WindowsPowerShell
   directory, so bare `powershell` fails when spawned from a plain child process (e.g.
   npm → cmd.exe). Both the npm `"team"` script and the registered scheduled task
   call PowerShell by its full path,
   `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`, to work around this.
   Don't "simplify" either back to bare `powershell` — it will break non-interactive runs.

c. **`package.json`'s `"team"` script edit is intentionally uncommitted.** `package.json`
   is a protected path (see §6), so the local fix in (b) is applied to the working tree
   only and deliberately never committed/pushed — an automated ship touching a protected
   path deserves a human's own deliberate look, not a walked-past commit. It must stay
   uncommitted, working-tree-only.

d. **Backend venv = Python 3.12.** Create it with `py -3.12 -m venv backend\.venv` (Linux:
   `python3.12 -m venv backend/.venv`) to match `backend/.python-version`; a 3.11 venv fails
   interpreter-dependent tests. Gate 1 prints one `verify: warning:` line when the venv's version differs (it never fails).

## 9. Secrets rotation

- **`CLAUDE_CODE_OAUTH_TOKEN`** — subscription auth for the
  `@claude` mention responder. Mint it with `claude setup-token` (browser flow), then
  `gh secret set CLAUDE_CODE_OAUTH_TOKEN` (paste when prompted). It expires
  periodically — when cloud runs start failing auth, re-run both commands.
- **`NOTION_TOKEN`** — used by `scripts/notion.mjs` both locally and in CI. Update via
  `gh secret set NOTION_TOKEN`. Locally, the same value lives in `.env.team`
  (`scripts/team-run.ps1` loads it into the process before invoking `claude`).

## 10. Security model

**Into `dev`:** the run's own verify (lint, tsc, build, tests), browser QA and a fable code
review, then a fast-forward push — no PR, no token with more power than the pipeline's own push
right. `dev-ci.yml` (lint + gitleaks) runs on every push and every PR into `dev`; a red run is
reported in `#pipeline`, non-blocking (nothing rolls back).
**Into `main`:** push to `dev` never promotes, for anyone — not the pipeline, not an interactive
Claude session, not a human. `dev-ci.yml`'s `promote` job only runs on a manual
`workflow_dispatch` ("Run workflow" in the Actions tab, or `gh workflow run dev-ci.yml`), or an
agent pushes `dev` to `main` directly when explicitly asked to in that conversation — never on
its own initiative. On push to `main`, `main-sync.yml` moves every QA card whose commit is now in
`main` to Done. A prompt-injected task can at most reach `dev`; reaching `main` always needs a
human decision, made outside the pipeline's own control flow.
One-off tasks that must follow the next promotion (migrations, relay deploy, ruleset) are listed in `docs/team/NEXT_PROMOTION.md`; the promote-to-prod skill runs them after production is verified.
**Security gate on `main`:** a ruleset requires the commit status `security/pr-scan` on every commit
that reaches `main` (`.github/workflows/security.yml`, docs/security/README.md). The promote job
opens a dev → main PR, runs the gate (which may auto-fix `dev`) and pushes exactly the scanned
commit; a `Target = main` ship pushes `security-gate/<slug>` and waits for the gate (ship skill
step 6b) before pushing `main`. PRs to `main` (ui-fix, relay) get the gate like any PR.

## 11. Troubleshooting

- **Lockfile stuck** (`team-run already running` but no run is actually happening):
  delete `.team/run.lock`, then retry.
- **Card stuck In progress with an empty journal** (`.team/journal.json` is `{}`
  or has no entry for it): the run that claimed it died or was killed. Set the card back
  to `To Do`.
- **Scheduled run appears to have done nothing**: check the newest file in
  `.team/logs/` (remember it's UTF-16LE) for what happened, and confirm the
  active `gh` account is `stefanroman22`, not `jimmedeknatel8` (see §8a) — a wrong
  account fails silently from Notion's point of view since the card never gets past
  ship.

## 12. Slack layer

`scripts/slack.mjs` (zero-dep; commands: `ping`, `post-text`, `resolve-channels`, `post-needs-you`,
`post-fail-card`, `daily-report`, `poll-reactions`, and the older `post-qa-card`, `post-run-summary`,
`digest-window`). App `hoops-24-team` in the Roman Technologies workspace.

**One channel, only what needs the owner (owner, 2026-12-07).** With `slack.singleChannel: true`
every channel key (`general`, `frontend`, `backend`, `owner`) resolves to `slack.ownerChannel`
(`#pipeline`). What is posted there:

| Message | When | What the owner does |
|---|---|---|
| 🟡 Needs you (`post-needs-you`) | a card was held (§17) | ✅ ships it; 🔄 plus a reply sends it back with his words |
| ❌ failure card (`post-fail-card`) | a card is out of attempts and the triage says only he can unblock it | fix the card, uncheck Needs human |
| 📋 Daily report (`daily-report`) | 17:30 Europe/Amsterdam, always, once | read |
| a line from another system that is not muted | production probe failing, a relay deploy that failed, a secret found, a data refresh that failed | as the line says |

What is no longer posted: a card for every shipped task, first failures that retry by themselves, the
per-run summary, and routine lines from other systems. The last are dropped by `slack.mute` in the
config: a list of `{ "match": <regex on the first line>, "unless": <regex on the whole text> }`.
A line that matches `match` and not `unless` is logged as `muted` and not sent. Add a rule there when a
system proves chatty; remove one to hear it again. `#agent-frontend` and `#agent-backend` are unused.

**Reactions.** Only reactions from `slack.slackUserId` count. They are polled at the start of the next
run (`intake.mjs` → `poll-reactions`). On a held card they are his decision (§17). The message id of
each card is stored on its Notion card (`SlackTs`), so any run, cloud or local, picks them up.

**Daily report.** `node scripts/slack.mjs daily-report [--dry-run] [--now <ISO>]`. Sections: *Needs you*
(held cards and cards parked with Needs human, from `notion.mjs list-needs-human`), *In production since
the last report* (cards set Done in the window, titles only), *On dev, not in production yet* with the
promote gate's reason, and the queue counts. The window ends at the latest 17:30 local that has passed
(`scripts/lib/report-window.mjs`, DST-correct), and a day that already has its report is skipped, so
the command is safe to trigger late, early or twice. `--dry-run` prints instead of posting.

**Troubleshooting.** No Slack posts → check the bot is in `#pipeline` and
`node scripts/slack.mjs resolve-channels` resolves it. Slack failures are non-fatal everywhere: a
held card is still held in Notion and listed in the daily report.

## 13. Cloud operation

Once set up (see the go-live steps below), the worker no longer depends on this PC being
on: it runs as an **Anthropic Routine** (cloud), firing at **02:00** and **10:00** with
`TEAM_CLOUD=1` set in its environment. That env var flips the `team-run` skill into its
cloud mode (see `.claude/skills/team-run/SKILL.md` → `## Environment: local vs cloud`):
each task works on a branch (`team/<slug>`) inside the routine's single clone instead of
a worktree, and `NOTION_TOKEN`/`SLACK_BOT_TOKEN` are read from the environment
instead of `.env.team`. Everything else — classify, build, verify, QA, review, ship, park,
the Slack batch post — is unchanged from local runs.

**Browser QA runs in cloud too.** It is headless Playwright driven through
`scripts/qa-browser.mjs`, not the user's Chrome, so it works on a routine VM. The cloud deps
step installs the browser once per run
(`node node_modules/playwright-core/cli.js install --with-deps chromium`); if that install
fails, QA is skipped with a logged line rather than failing the task. Game tasks additionally
run `scripts/ui-audit.mjs`, which measures the GAME_DESIGN_CONSTRAINTS shell contract and
returns named assertion failures — deterministic, no visual judgment required.

The **CTO** review/merge gate (§10) is unaffected by any of this — it already runs in
GitHub Actions and doesn't care where the worker ran.

**Reports.** One report a day, due 17:30 Europe/Amsterdam (`daily-report`, §12). Two triggers, and
the script's own duplicate guard makes it harmless when both fire:
- a Claude scheduled task in the pipeline's cloud environment, cron `CRON_TZ=Europe/Amsterdam 30 17 * * *`,
  prompt "Run `node scripts/slack.mjs daily-report` and reply with its last line." (model: Haiku). This
  is the punctual one; it is created once, after the code is on `main`.
- the `Team Reports` workflow (`.github/workflows/team-reports.yml`), on GitHub's cron at 15:32, 16:32
  and 18:47 UTC. GitHub's scheduler runs late by minutes to hours, so this is the fallback only.
The Cloudflare Worker `nba-report-cron` (`infra/report-cron/`) that used to dispatch the old twice-daily
session reports is no longer needed; it dispatched with a `session` input the workflow no longer has,
so its calls fail. Delete the Worker, or leave it: it costs nothing and posts nothing.

**Local scheduled tasks — retire only after cutover.** To switch fully to cloud, run
`scripts/unregister-team-cron.ps1` to retire the local `nba-team-pipeline` /
`nba-team-digest` Windows scheduled tasks (idempotent — safe to re-run) — do this ONLY
after a routine run is confirmed working; until then the local scheduled task is still
the live trigger and must keep running, or the pipeline stops entirely. `npm run team`
still works exactly as before for a manual local run, before or after cutover: no
`TEAM_CLOUD` env var means local mode and worktrees (QA itself is headless Playwright in
both modes, so it is no longer a local-only stage).

**Routine configuration.** The routine's environment needs three variables —
`TEAM_CLOUD=1`, `NOTION_TOKEN`, `SLACK_BOT_TOKEN` — and its network access must allow
`api.notion.com` and `slack.com`, or Notion/Slack calls will fail from the cloud
sandbox. The report workflow needs its own copy of the token as a GitHub repo secret,
`SLACK_BOT_TOKEN` (`gh secret set SLACK_BOT_TOKEN`), separate from the routine's env var.

**Setup script (since 2026-10-03).** The routine's "Setup script" field holds
`infra/routine/setup.sh` verbatim — after every change to the file (latest 2026-10-15: `--with-deps`,
relay deps for check cards, §15) the owner must re-paste it there. It installs `node_modules`, Playwright Chromium (into
`/opt/pw-browsers`), the backend venv and migrates the dev sqlite once; the platform caches the
result as a filesystem snapshot (the script must finish in ~5 minutes), so a run starts with
everything in place and the workspace step installs nothing. It also guards the environment's
global Stop hook (`~/.claude/stop-hook-git-check.sh`) with `TEAM_CLOUD=1 → exit 0`, because that
hook fired "uncommitted changes" on every orchestrator turn while an engine was mid-edit. The
script needs these hosts allowed in the routine's network settings: `registry.npmjs.org`,
`pypi.org`, `files.pythonhosted.org`, `playwright.azureedge.net`,
`playwright-akamai.azureedge.net`, `playwright-verizon.azureedge.net`. Routine model: **Sonnet 5.5**
for the orchestrator (v2 — it calls scripts and relays messages; the heavy models are spawned
explicitly where §14 says so).

**Time zones.** GitHub crons are UTC and know no daylight saving; that is why the report workflow
fires at both candidate times and lets the script decide. Claude scheduled tasks take
`CRON_TZ=<zone>` and follow the local clock (the pipeline routine: `CRON_TZ=Europe/Berlin 0 2,10 * * *`).

**Stateless Slack loop.** The Slack reaction→follow-up loop stores each posted card's
Slack message id on its Notion card (`SlackTs`), so reactions are ingested by any run,
cloud or local — no local state file is involved.

**Go-live (one-time).** None of the above is live yet — until these steps are done, the
pipeline keeps running exactly as before, on the local scheduled tasks:
1. `gh secret set SLACK_BOT_TOKEN` — the report workflow's own copy of the token.
2. Create the routine at claude.ai/code/routines: prompt `/team-run`, this repo, cron
   02:00 & 10:00, env vars `TEAM_CLOUD=1` / `NOTION_TOKEN` / `SLACK_BOT_TOKEN`, network
   access allowing `api.notion.com` + `slack.com`.
3. Confirm one routine "Run now" ships → merges → reports cleanly end to end.
4. Only then run `scripts/unregister-team-cron.ps1` to retire the local scheduled tasks.

## 14. Model policy

**Owner, 2026-12-07.** The pipeline follows Anthropic's guide to the Claude 5 family: Fable 5.2 for
the hardest, most open-ended work; Opus 5.5 for everyday coding and knowledge work that needs
judgment; Sonnet 5.5 for well-scoped work where speed and usage matter; Haiku 5.5 for high-volume
work and small sub-tasks. (Mythos 5.2 is not available to this account and is not used.) The aliases
`fable`, `opus`, `sonnet`, `haiku` are rolling and resolve to those versions.

The rule: **scripts do everything mechanical; the cheapest model that passes the gates first time does
the rest.** A fix round costs more than the gap between two models, so the pick follows what a wrong
first attempt costs, not how long the task is. The orchestrator passes every model explicitly.

| Role | Model | Effort | Why |
|---|---|---|---|
| Orchestrator (`team-run` session) | **sonnet** | medium | It follows a procedure: calls scripts, relays text. `scripts/team-run.ps1` passes `--model sonnet`; the cloud routine's model is set in its UI. |
| `planner-architect`: classify + ticket rewrite | **sonnet** | medium | Well-scoped reading and sorting. |
| `planner-architect`: short plan for a `standard` card without steps | **sonnet** | medium | |
| `planner-architect`: design round (`hard` only) and its replan | **fable** | high | Open-ended; a wrong design wastes every later stage. One pass, 10-minute cap. |
| Engines (`frontend-engine`, `backend-engine`) | **haiku** trivial · **sonnet** well-scoped (the default) · **opus** for motion, `risk: high`, non-trivial P0, a bug with an unknown cause, `[opus]` plan steps | medium (agent file) | Fix round 3 escalates one model up. |
| verify, qa, review-package, owner-gate, promote-gate, hold | scripts | | No model. |
| `browser-qa` | **sonnet** | medium | Only for `"flow"` assertions a script cannot express. |
| `code-reviewer` | **opus** default · **sonnet** trivial · **fable** for P0, `risk: high`, `hard`, security, protected paths | high | Since §17, review is what stands between an engine and production. `review-package.mjs` prints the pick. |
| `motion-reviewer` | **opus** | high | Only when the diff touches motion code. |
| `stefan`: owner review, triage, direction question | **opus** | high | Judgment on evidence, screenshots included. |
| `stefan`: weekly direction review (`owner-direction`) | **fable** | high | Open-ended, once a week. |
| Marketing team | **sonnet** analysis · **opus** the weekly judgment | medium | `docs/marketing/README.md`. |
| Testers | scripts; **sonnet** once per new failure (the checker's own judge; `--agent-model haiku` allowed, nothing larger) | low | A green day and a failure that is already carded use no model. Smoke cards are ordinary check cards (`Target = main`); its runs live in `.ui-check/smoke`. `docs/testers/README.md`. |
| Checker judges (`ui-check-*`, `logic-check-triage`) | **sonnet** | medium | Unchanged. |
| SEO agent | **fable** | high | Unchanged (weekly, judgment on thin data). |
| Daily report | script; the scheduled task that runs it: **haiku** | low | |
| CTO review (GitHub Actions) | **fable** | | Pinned in `.github/workflows/claude.yml`. |

Effort is the `effort:` line of each agent file (a spawn can set the model, not the effort). Engines moved
from `high` to `medium` on 2026-12-07: with four gates behind them the extra thinking bought little, and
it was the largest single token cost of a run. If `fixCycles` per card (recorded on every commit and
card) rises after this change, set the engines back to `high` before changing any model.

What changed on 2026-12-07 and why: the default reviewer went from Sonnet to Opus (auto-promotion
leans on review); bugs with an unknown cause go to Opus (two parked cards were diagnosis problems given
to Sonnet); the unused `planner-architect-opus` agent (pinned to Opus 4.8 during the 2026-09 ban) was
deleted; the docs no longer name Fable 5.1 or Haiku 4.5. Prompt rules per model: `docs/team/PROMPT_STANDARD.md`.

History: `docs/team/DECISIONS.md` 2026-09-06 (Opus ban), 2026-09-29 (reversal), 2026-10-03 (v2), 2026-12-07.

## 15. Check cards

**What they are.** Cards created by `scripts/check-core/notion-push.mjs` from validated UI Check
(later Logic Check) findings — one card per cluster of findings that share files or checks. Name
`[ui-check] …`, Category from the findings' owner, Priority P0 blocker / P1 major / P2 minor,
Difficulty set, `Source` = `ui-check fp:<keys> ids:<ids> run:<runId>` (the dedupe key), `Target` =
`main` (production hotfix) or `dev`, and a `findings.json` attachment holding every finding object
of the cluster. The card body is a summary (it may list only the top findings); the attachment is
the truth. Design: `docs/superpowers/specs/2026-10-15-checks-prod-logic-design.md` §3.3–§3.5.

**How each stage treats them** (detected by `Source` starting `ui-check`/`logic-check`):
- **intake** writes `source`, `target` (default `dev`) and `findingsFile` (the downloaded
  `.team/attachments/<pageId>/findings.json`, or null) into `card.json`.
- **classify** pre-classifies: areas from Category, tier = Difficulty, docs from the findings'
  `fix.rules` prefixes (`UI-`/`RULE`/`MP-`/`AUTH-`/`BE-`), CODE_MAP hits from their `files`. No plan
  writer and no design round, even for a `hard` card.
- **brief** adds `## Check findings` right after `## Original card` (per finding: Current, Expected, Files, How
  to fix, Acceptance — verbatim from the attachment, ≤ 60 lines each, ≤ 400 in all; a check card's
  brief may run to 500 lines), quotes exactly the rule ids `fix.rules` names, and writes the QA
  assertion `{"verify": "<findingsFile>"}`. The engine follows "Fixing a UI-check finding" in its
  agent file and does not run verify itself.
- **QA (gate 2)** runs its usual smoke, then `scripts/ui-check/verify.mjs --from <findingsFile>
  --mode dev --repo <worktree> --ports <lane>` on the lane stack it started (verify reuses Django and
  the web server and starts only the relay; the lane's ui-check processes are stopped before and after).
  Every `FAIL <id> — …` line is a QA failure verbatim; a verify whose verdict lines are missing or do
  not add up to its summary is `verify infra: …`; a check card without its attachment fails. A check
  card (known from card.json, not only the brief) is never "skipped" by QA. QA's Django and the relay
  verify starts share one `MULTIPLAYER_SHARED_SECRET`, so 1v1 points are credited as in production.
- **ship** with `Target = main`: the worktree is cut from `origin/main`, ship rebases on `origin/main`,
  moves the card to QA (`ship-card`) *before* pushing — `main-sync` fires on the push and must find it
  there — fast-forwards `main` (production: frontend and backend deploy from it), then back-merges
  `main → dev` through an auto-merged PR (one retry). A back-merge that still fails leaves `main`
  shipped, comments on the card and sets Needs human. Then a read-only production check: both Vercel
  commit statuses green within 15 min, swishquest.com and the API health answer; a failure only flags the
  card (Needs human, comment, Slack) — the pipeline never rolls back or fixes forward on its own.
  `Target = dev` ships exactly like any other card.

**Check-bug cards** (`[check-bug] <check ids>: …`, Source `check-bug fp:<key> …`, since 2026-10-25). When a judge or
the Logic triage drops a failure because the *check* is wrong — out of date with an on-purpose app change (`spec`) or
broken by its environment (`env`: the check stack, a seed, the runner's network) — it writes `<runDir>/check-bugs/
<writer>.json` and the weekly run files one card per cause with `scripts/check-core/check-bugs.mjs` (Category pipeline,
Priority P1, Target dev: the checker tooling lives on dev). Their Source does not start with `ui-check`/`logic-check`, so
they are ordinary cards (no findings attachment, no verify gate): the body names what went unverified and the
acceptance is the check passing on main while still guarding its rule. The weekly Slack line lists those checks as
`UNVERIFIED`; the same cause next week comments "seen again" on the open card.

**Efficiency.** A check card costs one classify (no judgment left to make), no plan writer, no design
round, one engine pass that starts from file:line pointers, and a QA gate that is the finding's own
acceptance re-run — the same judge the checker used.

**Relay rule.** The relay (`multiplayer_server/`, Railway) is billed, and a relay change reaches
production only through your merge. So a `Target = main` fix whose commit touches
`multiplayer_server/` is never pushed to `main`: ship pushes `team/<slug>`, opens an **unmerged PR to
`main`**, moves the card to QA with the PR's head SHA, sets **Needs human** and comments "merge with a
merge commit; the merge deploys the relay; do not untick Needs human". You merge the PR **with a merge
commit (not squash/rebase)**; the merge deploys the relay by itself: `.github/workflows/relay-deploy.yml`
(any push to `main` that changes `multiplayer_server/`, promotions included) waits for the production
frontend of the commit, lets live rooms drain (10 min at most), runs `railway up` (secret `RAILWAY_TOKEN`),
checks `/health` answers from the new instance and comments the result on the card and in #pipeline.
`main-sync` then marks the card Done. A squash or rebase rewrites the SHA, so main-sync never finds it:
then set the card Done by hand. The run
reports it as `SHIPPED-PR <url>`. In the cloud (no `gh`) ship pushes `team/<slug>`, runs `ship-card --target main --branch team/<slug>` and
`set-props --needs-human`, comments "open the PR to main by hand (merge commit); the merge deploys the relay", and ends with `SHIPPED-PR <branch>`.

**Cloud.** `infra/routine/setup.sh` now installs Chromium with `--with-deps` and runs `npm ci --prefix
multiplayer_server` so `verify.mjs` can start the relay on the VM. **Re-paste `infra/routine/setup.sh`
into the routine's "Setup script" field** (claude.ai/code/routines) — the routine keeps its own copy.

**SEO cards are ordinary cards.** The SEO agent (`scripts/seo/notion-push.mjs`, `docs/seo/README.md`) files cards
with `Source` = `seo-check fp:<key> run:<runId>` (the dedupe key, as above), `Target` = `dev` always (a post-deploy
regression is a P0 card, still Target `dev`) and **never an attachment**: the finding (current, expected, files, how
to fix, acceptance) is in the card body. `seo-check` is not a check-card Source (`isCheckCard` matches only
`ui-check`/`logic-check`), so every stage treats them like any owner card: the usual classify, plan writer and design
round when warranted, the usual QA, and ship to `dev`.

## 16. Security cards and direct mode

**Weekly security card.** `.github/workflows/security.yml` (Fridays 12:00 Europe/Amsterdam) files at most ONE card per
week: `[security] Weekly scan <date>: …`, `Source` = `security-check fp:<keys> run:<id>`, `Target` = `dev`, Priority P0
when anything is high or critical, a `findings.json` attachment. Like SEO cards it is an ordinary card (`isCheckCard`
does not match `security-check`): classify treats it as security work (risk high, design round), and the body's numbered,
file-naming fix steps become the plan. Leaked-secret groups start with owner-only actions (revoke/rotate, history purge);
the pipeline does the code part and never force-pushes. Dedupe lives on the branch `security-state`, not in Notion.

**Direct mode (no Notion).** The security gate on a PR to `main` calls the pipeline directly on the PR branch:
`scripts/team/direct.mjs <slug> --spec-file … --base <sha> --branch <b>` writes `card.json`/`classify.json`/`state.json`
and runs `brief.mjs`; then `claude -p "/team-direct <slug>"` (skill `.claude/skills/team-direct`) runs build (opus
engine) → `verify.mjs` → fable review with the usual fix rounds, and ends with `DIRECT-DONE`/`DIRECT-FAIL`. It never
commits, pushes or touches Notion/Slack: `scripts/security/run.mjs` commits, pushes and re-scans (2 rounds per PR at
most). docs/security/README.md.

## 17. Owner gate, holds and automatic promotion

**Owner, 2026-12-07.** Stefan asked for an agent that stands in for him: it reviews every card the
pipeline finishes, what it approves goes to production, what it rejects goes back with the reason,
and only a card it could not clear in three reviews reaches him. This section is how that works and
where its limits are.

**The flow.** After code review, the orchestrator spawns the `stefan` agent (`.claude/agents/stefan.md`,
skill `owner-review`, Opus). It judges the product from the brief's "Done when" checks, the QA
screenshots and verdict, and the review package, using `docs/team/OWNER_PROFILE.md` (how Stefan reviews,
built from his sessions), and writes `.team/run/<slug>/owner-review.json` with a verdict:
`approve`, `reject` (with fixes) or `needs-owner` (with one question). Then
`node scripts/team/owner-gate.mjs <slug>` decides. The agent gives an opinion; the script decides, so the
round cap and the owner-only surfaces never depend on a prompt.

| Verdict | Condition | What happens |
|---|---|---|
| approve | the diff touches no owner-only surface | ship to `dev`; the commit is stamped `Owner-Review: agent <patch id>` |
| approve | the diff touches an owner-only surface | **hold** |
| reject | review 1 or 2 (`ownerGate.maxRounds` = 3) | fix round: the fixes go to the engine, then every gate and a new owner review |
| reject | review 3 | **hold** |
| needs-owner | any | **hold** |
| no readable verdict | any | **hold** (never a ship) |

**Owner-only surfaces** (`scripts/team/lib/owner-rules.mjs`, by path): legal text and consent (the legal
pages, credits, the consent, retention and account-data code), ads loading and placement (including the
root layout that mounts the loader), sign-in, sessions, bans and permissions (the user views, models and
URLs, Django settings, URLs and throttles, the admin API, `Api.tsx`, the login form), database migrations,
the multiplayer relay (everything but its tests and sims), CI and deploys (workflows, `vercel.json`, the
moderation service, dependency lockfiles, the security scripts), the pipeline's own gate (the gate scripts,
intake, hold, `notion.mjs`, the `stefan` and `code-reviewer` agents, the `ship`, `team-run` and owner
skills, `OWNER_PROFILE.md`, `CLAUDE.md`), question and game data and the code that builds it, and the
motion tokens and variants. They are the things Stefan has said are his (money, legal, feel, question
data) or that are expensive to get wrong. The agent may approve the work; it still waits for him. The
list errs towards a hold: a path on it costs him one Slack card, a path missing from it can reach
production unseen.

**The approval is tied to the diff.** `owner-gate.mjs` records the patch id of the diff it cleared
(`git patch-id --stable` with no context lines, `scripts/team/lib/patch-id.mjs`; a rebase does not change
it, an edit does). At ship, `owner-gate.mjs stamp` refuses a commit whose id is another one and writes the
trailer `Owner-Review: <agent|owner> <patch id>`. The promote gate reads trailers from the commit's
trailer block only and accepts one only when its id is the commit's own, so the words copied into another
commit, a squash or a message clear nothing.

**Hold** (`scripts/team/hold.mjs`). The work is committed and pushed to the branch `review/<slug>`
(never to `dev`), the card goes to QA with `Needs human` ✔ and that branch, and one "🟡 Needs you" card
goes to Slack with why, what is open and a compare link. Vercel builds a preview for the branch; the
link is on the branch's latest commit in GitHub. His answer, read at the start of the next run:
- ✅ → `release-card --decision approved`: the card returns to To Do, the run rebases the branch on
  `dev`, runs verify and QA again, and ships stamped `Owner-Review: owner`. His ✅ covers the diff he was
  shown: if a gate fails and an engine changes it, the card goes through the agent's review again.
- 🔄 plus a reply → `release-card --decision changes --note-file <his words>`: the card returns with his
  note as the task, is built on top of the held work, and goes through every gate and a fresh three
  reviews. If it is held again, the new work replaces the old on `review/<slug>` (a push with a lease on
  the tip the run started from).
- no reaction → it stays held and is listed in every daily report.

His answer is read from the pipeline's own `OWNER-DECISION` comment, and only when that comment is newer
than the hold (`notion.mjs held-decision`); the same words in a card body or in someone's comment are not
an answer. Only intake writes that comment, from a reaction by `slack.slackUserId`.

A card held before anything was built (a direction question, `hold.mjs --kind direction`) has no work on
its branch. Its Slack card says so; ✅ means "go ahead as proposed", a reply is his answer, and the card
then starts like any other with the answer in its spec.

**Automatic promotion** (`scripts/team/promote-gate.mjs`, `.github/workflows/auto-promote.yml`). When
"Dev CI and Promote" finishes green for a push to `dev`, the workflow asks whether every commit `main`
lacks was cleared: a valid `Owner-Review:` trailer (commits that touch only docs are exempt; a commit on
an owner-only surface needs `owner`). A merge commit that changes nothing itself is skipped; a merge with
its own changes (a conflict resolution, an edit made inside it) cannot be cleared by anyone but Stefan.
If everything is cleared it dispatches the normal promotion with the commit it checked (`auto_sha`): PR,
security gate, push to `main`, cards to Done, then one run of the production probes five minutes later.
If not, nothing happens and the daily report says what is waiting and why.
- The promotion pushes only that commit. If `dev` moved in the meantime (a session PR, a security
  auto-fix), the promote job stops and Stefan promotes by hand. The gate runs once more, with main's copy,
  on the commit about to be pushed.
- `auto-promote.yml` is a `workflow_run` workflow, so its file, the gate script, its rules and the switch
  `ownerGate.autoPromote` (`"approved"` or `"off"`) all come from `main`: a commit on `dev` cannot clear
  itself, remove the gate or switch it on. Nothing promotes automatically until Stefan has promoted the
  gate to `main` once by hand.
- Work merged to `dev` in a session with Stefan carries no trailer. It blocks automatic promotion until
  he promotes by hand, which is the rule CLAUDE.md already had for session work, and the kill switch.
- Checker findings (`Target = main`) keep their hotfix flow and are not owner-reviewed (§15).

**Before the build.** Classify may set `ticket.needsDirection` (the card can be read two ways). The
orchestrator asks the `stefan` agent once (`owner-review` job 3); a low-confidence answer on something
expensive to undo holds the card before any build is spent on it.

**Once a week** the same agent, on Fable, runs the `owner-direction` skill: it reads what the pipeline,
marketing and the testers did, counts its own approvals, holds and misses, files at most five Backlog
cards and writes `docs/team/direction/<date>.md` with the decisions that are Stefan's.

**What this does not do.** Stefan reviews by playing on his phone and judges motion and feel. The agent
sees screenshots, the motion reviewer's findings and code. It can check spacing, consistency, repeated
information, "applied to every game" and the Done-when checks; it cannot feel a transition. A change
that is correct on paper and wrong in the hand can therefore reach production. Three things bound that:
the owner-only list, the production probes after every promotion, and the fact that a hand promotion
or `autoPromote: "off"` restores the old behaviour at once. The weekly direction review counts every
approved card that later came back as a bug or a 🔄; that count is the measure of whether to keep
this switched on.
