# Autonomous Team Pipeline — Operator Manual

## 1. What it is

An autonomous coding pipeline: tickets go on the board (the branch `team-state` of this repository,
`docs/team/BOARD.md`), and unattended agent runs pick them up, build them (intake → classify → brief →
[plan, hard only] → build → verify → QA → review → owner review), and push each finished one straight
to `dev` — no PR. An owner agent reviews every finished ticket the way Stefan would; what it approves
may be promoted to production without him, and what it cannot clear in three reviews is held for him
(§17). The mechanical steps are scripts under `scripts/team/` (intake, brief, verify, qa,
review-package); agents do classify, planning, building and reviewing, work from one generated brief
per ticket (`.team/run/<slug>/brief.md`) instead of re-reading the constraint docs, and a failed gate
resumes the same engine instead of spawning a new one. Up to two tickets with disjoint areas run at
once. Design: `designs/2026-10-03-pipeline-v2-loop-architecture.md`.

Tickets come from Stefan in a chat (the `tickets` skill writes them to the prompt standard) or from the
owner agent. He hears from the pipeline in a chat too: twice a day a scheduled session reports what
shipped and lists every open inbox item, and he answers there (§12).

**SEO rules before dev** (`docs/seo/README.md` "Before main"). When a plan file is an SEO path
(`scripts/seo/lib/seo-paths.mjs`: pages, layouts, sitemap, robots, `GameUtils.tsx`, the SEO config…), the brief quotes
`docs/constraints/SEO_CONSTRAINTS.md`. Gate 1 runs `npm run check:seo` (inside `npm run lint`, or alone for an
SEO-only config change). Gate 2, on an SEO diff with the production build served, runs the IX audit and the on-page
check against the lane's build as swishquest.com before the browser starts: IX failures are QA failures
(`seo IX-nn: …`); on-page results, infra and transient results are notes; a non-SEO diff runs neither.

**The look of changed screens** (owner, 2026-12-25). On a frontend diff that is not a check card, gate 2 also runs
`scripts/ui-check/look.mjs` on every touched route and audited game at small phone, phone, phone sideways, tablet and computer;
a game is measured idle, playing, after a wrong answer and at the end. With findings the lane then serves
the base commit and looks at those routes again: what was there before the card is a note for the reviewer, what is new is a QA
failure (`look: …`). Pictures are in `.team/qa/<slug>/look/`. It sees the logged-out app only: `/admin` is skipped, `/profile` shows its guest view.

## 2. Daily use

Tell Claude in a chat what you want ("make tickets", "ticket this", a list of asks, screenshots); the
`tickets` skill turns it into one ticket per ask with `board.mjs create-card --body-file`, status
**To Do** (or **Backlog** while you are still thinking). Images and files go on the ticket with
`board.mjs attach <id> <file>` (at most 1 MB each); a body line `![caption](files/<name>)` places one
in the text. The board is public: nothing private goes on it (BOARD.md).

The next run (02:00 and 10:00, or `npm run team`) claims To Do tickets, works them, and pushes each
finished one to `dev`; the ticket moves to **QA**. You are not told about it: the owner agent already
reviewed it. When every commit on `dev` was cleared that way, `dev` is promoted to `main` by itself
and the tickets move to **Done** (§17). A ticket the owner agent could not clear is held on a branch
and becomes an inbox item. At 07:30 and 17:30 Europe/Amsterdam a scheduled chat session (the
`team-report` skill) tells you what shipped, which divisions ran, and every open inbox item with one
line on how to answer it; you answer in that chat in your own words, and the session records each
answer with `board.mjs decide`. A run that holds a ticket also ends its own session with the same
lines. You can still promote by hand at any time ("Promote dev to main" in the Actions tab, or
`gh workflow run dev-ci.yml`); that is also the way to release commits the owner agent did not review
(session work, owner-only surfaces). `node scripts/board.mjs pause` is the global kill switch
(`resume` undoes it), and `ownerGate.autoPromote: "off"` in `.claude/team/config.json` stops automatic
promotion alone.

**Queue order.** A run takes `P0` tickets first, then `P1`, then `P2`, oldest `createdAt` first within
a priority. When order matters (one ticket depends on another), put them in different priorities.
`node scripts/board.mjs set-props <id> --priority P0|P1|P2 [--difficulty trivial|standard|hard]
[--title "..."]` edits an existing ticket; `create-card` takes the same flags plus `--body-file
<markdown>`. A `difficulty` set on the ticket overrides classify's own guess. In PowerShell avoid
double quotes inside a title argument (they get stripped); use single quotes.

## 3. Triggers

- **Windows scheduled task** `nba-team-pipeline` — runs every 2 hours, 08:00–24:00 daily
  (registered via `scripts/register-team-cron.ps1`).
- **Cloud routine** — 02:00 and 10:00, `/team-run` with `TEAM_CLOUD=1` (§13).
- **Manual**: `npm run team` from the repo root, any time.
- **From your phone**: ask for a ticket in a chat. Nothing else is needed; the next scheduled run
  picks it up.

## 4. Status meanings

- **Backlog** — draft; the pipeline ignores it.
- **To Do** — queued; the next run claims it (unless `needsOwner` or `paused` is set on it).
- **In progress** — one run owns it, by its claim token (`holder`; BOARD.md, "One run per ticket"). A second
  claim is refused (exit 4) and that run skips the ticket. The owning run sends a heartbeat (`board.mjs touch`) at
  least every 40 minutes; a comment is not one. If a run dies mid-task the ticket stays here and the next run on the same
  machine resumes it from `.team/run/<slug>/state.json` when that run dir's `claimToken` still holds the ticket. Any other
  run's intake sends it back to To Do 90 minutes (`maxRunMinutes`) after the last heartbeat. A run that lost its ticket
  that way notices before it ships, holds or fails it (`touch` exits 4) and drops the card without changing the ticket.
- **QA** — its commit is on `dev` (and on the dev Vercel site), waiting for promotion to `main`
  (automatic when everything on `dev` was cleared, §17; otherwise yours).
  **QA with `needsOwner: true` and a `branch` of `review/<slug>`** — held for you: finished work that is
  on that branch and not on `dev`, with an open inbox item. Your answer in the report chat moves it on.
- **Done** — its commit is on `main` (production); `doneAt` says when. Only the promote job of
  `dev-ci.yml` and `main-sync.yml` set it.

Ticket fields the pipeline fills: `model` (who built it, e.g. `sonnet · high · plan fable`), `attempts`,
`needsOwner`, `commit`, `branch`, `difficulty`, `doneAt`. `priority` (P0/P1/P2) is yours.

## 5. When a task fails

A post-mortem goes into the ticket's log (`board.mjs comment`) and into `docs/team/RETRO.md`; the
ticket goes back to **To Do** with `attempts` +1 and is retried next run. You are not told. After the
second failure the owner agent triages it once: retry with guidance (one more attempt, the guidance
goes into the spec), move it to Backlog, or hand it to you. Only the last case reaches you, as an inbox
item of kind `failed` that says what it needs (`notify.mjs fail`); the ticket has `needsOwner` set and
is skipped until you answer. Answer in the report chat (more context, a narrower scope, "drop it"); the
session records it with `decide`, your words become part of the spec, and the ticket is back in the
queue with `attempts` reset (or, with `--backlog`, parked in Backlog as `dropped` and `paused`: the owner agent's daily
step never releases it, only a later answer of yours does).

## 6. Protected paths

`.github/workflows/`, `vercel.json`, `package.json`, `package-lock.json`, `backend/requirements.txt`
reach `dev` like any other change (the in-run review still covers them) — there's no separate
gate for them beyond that, since promoting to production is already a deliberate, manual step
you take with your own eyes on `dev` first.

## 7. Where things live

- **The board** — branch `team-state`: tickets, their logs and files, the inbox, run records, the
  pause switch (`docs/team/BOARD.md`). Read and written only through `scripts/board.mjs` (tickets) and
  `scripts/notify.mjs` (inbox items, run records, the report); store in `scripts/lib/board-store.mjs`,
  model in `scripts/lib/board-model.mjs`, report text in `scripts/lib/report-format.mjs`. Never
  merge `team-state` into `dev` or `main`.
- **Skills** — `.claude/skills/` (e.g. `team-run`, `ship`, `classify`, `qa-protocol`, `team-report`,
  `tickets`).
- **Agents** — `.claude/agents/` (`planner-architect`, `frontend-engine`, `backend-engine`,
  `browser-qa`, `code-reviewer`, `motion-reviewer`, `stefan`). Verify is a script
  (`scripts/team/verify.mjs`), not an agent.
- **Run state** — `.team/run/<slug>/`: `card.json` (spec + fields), `classify.json`, `brief.md`
  (the context pack every agent reads), `build-report.json`, `verify.json`, `review-package.md`
  and `state.json` (stage, fix rounds per gate, engine agent ids, base sha). Deleted on ship or
  fail; a leftover dir means a run died and intake resumes it. Ticket files are copied to
  `.team/attachments/<id>/` by `get-spec`.
- **Scripts** — `scripts/team/{intake,brief,verify,qa,review-package,owner-gate,promote-gate,hold}.mjs`
  with pure libs and `node --test` tests under `scripts/team/lib/`. `.claude/team/qa-map.json` maps
  touched files to the games/routes QA exercises.
- **Logs** — `.team/logs/` (one file per run). Written by PowerShell's
  `Tee-Object`, which defaults to **UTF-16LE** — open with a UTF-16-aware viewer, not a
  plain `cat`/UTF-8 tool, or the text will look mangled.
- **QA evidence** — `.team/qa/<slug>/` (screenshots + `verdict.json` per task).
- **Worktrees** — `C:\Users\stefa\.team-worktrees\<slug>` — isolated checkouts the
  pipeline builds in; your main checkout's working tree is never touched by pipeline git
  commands beyond `fetch`/`worktree add|remove`. The board store never touches a working tree.

## 8. Prerequisites / environment gotchas (read before troubleshooting anything else)

a. **gh CLI account.** This machine has two `gh` accounts. Ship/merge steps need
   `gh` authenticated as **`stefanroman22`** (ADMIN on origin) —
   `gh auth switch --user stefanroman22`. If the active account is
   **`jimmedeknatel8`** (READ-only), pushes, PR creation, and merges will fail. Check
   `gh auth status` if any ship/merge step errors out. The board pushes `team-state` with
   git's own credentials, so the same applies to it.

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
- **The board needs no secret of its own.** Locally and in the cloud routine, `board.mjs` and
  `notify.mjs` push `team-state` with the checkout's git credentials. In GitHub Actions the
  workflows that write it (`dev-ci.yml` promote job, `main-sync.yml`, `relay-deploy.yml`) use the
  job's own `GITHUB_TOKEN` with `contents: write`. A runner whose remote cannot push may pass a
  token as `TEAM_STATE_TOKEN` (BOARD.md); never set it on a checkout that already sends credentials,
  because GitHub refuses two Authorization headers.

## 10. Security model

**Into `dev`:** the run's own verify (lint, tsc, build, tests), browser QA, a code review and the
owner review, then a fast-forward push — no PR, no token with more power than the pipeline's own push
right. `dev-ci.yml` (lint + gitleaks) runs on every push and every PR into `dev`; a red run is
non-blocking (nothing rolls back).
**Into `main`:** a push to `dev` never promotes by itself, for anyone — not the pipeline, not an
interactive Claude session, not a human. `dev-ci.yml`'s `promote` job only runs on a
`workflow_dispatch`: by hand ("Run workflow" in the Actions tab, or `gh workflow run dev-ci.yml`), or
by `auto-promote.yml` when that is switched on (§17; off since 2026-12-27). An
agent pushes `dev` to `main` directly only when explicitly asked to in that conversation. On push to
`main`, `main-sync.yml` moves every QA ticket whose commit is now in `main` to Done. A prompt-injected
task can at most reach `dev` with a change to an owner-only surface: the gate that reads trailers runs
from `main` and never promotes such a change by itself, whoever the trailer names (the owner's approval
is a line on the board, which anything with push access could write). On other surfaces a commit is
promoted when `owner-gate.mjs stamp` wrote a trailer for that exact diff, which is the same trust the
agent's own review already has.
One-off tasks that must follow the next promotion (migrations, relay deploy, ruleset) are listed in `docs/team/NEXT_PROMOTION.md`; the promote-to-prod skill runs them after production is verified.
**The owner's answer.** Nothing reads an approval from free text. `board.mjs decide` is the only writer
of a `decision` log line, it is refused inside a pipeline run (`TEAM_PIPELINE_RUN=1`), and a decision
counts only when it is newer than the ticket's last hold (§17). The board branch is writable by
anything that can push to the repository, so a decision is as trustworthy as the repository's push
right — the same boundary as `dev` itself.
**Security gate on `main`:** a ruleset requires the commit status `security/pr-scan` on every commit
that reaches `main` (`.github/workflows/security.yml`, docs/security/README.md). The promote job
opens a dev → main PR, runs the gate (which may auto-fix `dev`) and pushes exactly the scanned
commit; a `Target = main` ship pushes `security-gate/<slug>` and waits for the gate (ship skill
step 6b) before pushing `main`. PRs to `main` (ui-fix, relay) get the gate like any PR.

## 11. Troubleshooting

- **Lockfile stuck** (`team-run already running` but no run is actually happening):
  delete `.team/run.lock`, then retry.
- **Ticket stuck In progress with no run dir** (`.team/run/<slug>/` is gone): the run that claimed
  it died or was killed. Do nothing: the first intake more than 90 minutes after its last heartbeat (`heartbeatAt` on the
  ticket) sweeps it back to To Do. Sooner, when you are sure the run is dead: `node scripts/board.mjs set-status <id> "To Do"`.
  A run that was alive after all is refused at its next `touch` and stops.
- **Scheduled run appears to have done nothing**: `node scripts/board.mjs check-pause` (a pause
  stops every run), then the newest file in `.team/logs/` (remember it's UTF-16LE), the team run
  records (`runs/team/` on `team-state`, or the report), and the active `gh` account (§8a).
- **A board command fails** (`board: …` on stderr, exit 1): the push to `team-state` was refused or
  the remote could not be reached. `git ls-remote origin team-state` shows whether it exists; the
  first write creates it. A rejected push is retried by the store itself; a persistent refusal is a
  credentials problem (§9). `notify.mjs` never fails a run: its errors are `notify: warning:` lines.
- **Inspecting the board**: `git fetch origin team-state && git show origin/team-state:inbox/index.json`
  (or any path in BOARD.md), or `node scripts/board.mjs get-card <id>` / `inbox --all`.

## 12. Board, inbox and reports

Two scripts carry everything the pipeline says to and hears from Stefan, both on `team-state`
(`docs/team/BOARD.md` is the contract):

- `scripts/board.mjs` — the tickets: the queue, claims, ships, holds, the log, the owner's decisions.
- `scripts/notify.mjs` — what reaches him and the record of what ran: `needs-you` and `fail` (inbox
  items), `run` (a run record), `note` (a line in the division's run record), `report` (his overview)
  and `decisions` (answers since the last intake). It needs no token and never fails a run: on any
  error it prints a warning and exits 0.

**Note or inbox item.** An inbox item is something only Stefan can unblock: a held ticket, a direction
question, a failure the triage handed to him, a relay deploy that failed, a decision from the weekly
direction review. Everything else is a note in a run record: shipped work, first failures that retry
by themselves, routine lines from other divisions. Config `notify.mute` turns routine items into
notes: a list of `{ "match": <regex on the title>, "unless": <regex on the title and why> }`; an item
that matches `match` and not `unless` is recorded as a note. Add a rule when a system proves chatty;
remove one to hear it again.

**Report sessions.** Two Claude scheduled tasks ("NBA report 07:30", "NBA report 17:30",
`CRON_TZ=Europe/Amsterdam`, fired ten minutes early, inside the window's grace) send a message into one
standing chat, "Swish Quest reports" (model Sonnet, low effort), which has this repository attached
with push access. A task that starts a fresh session each time cannot do this job: such a session can
clone and read the board, but it has no push access, so `decide` cannot record his answers. The chat
sends a push notification only when something needs him. The `team-report` skill runs `node scripts/notify.mjs report`: what shipped since the last
report (`doneAt`, and `origin/main` history), which divisions ran and how (run records), what is on
`dev` and not yet in production with the promote gate's reason, then every open inbox item with one
line on how to answer. When nothing needs him the session says so in one line. The slot and window
come from config `report.at` and `report.timeZone` (`scripts/lib/report-window.mjs`, DST-correct, 15
minutes' grace), so a late or repeated session reports the same window.

**His answers.** He answers in that chat in his own words. The session maps each answer to
`board.mjs decide <ticket or inbox id> approved|changes|answer [--backlog] --note-file <his words>` and
records it; the pipeline reads it at the start of its next run (`intake.mjs` → `notify.mjs decisions`
for the log, `board.mjs held-decision` for the ticket itself). Anything he corrects about work a
pipeline did also goes to `docs/team/OWNER_PROFILE.md` once he confirms the result (the
`owner-feedback` skill). He can file tickets in the same chat (the `tickets` skill) and pause or resume
the pipeline (`board.mjs pause|resume`).

**End of a run.** The `team-run` session writes its run record (`notify.mjs run --division team`), then
prints `notify.mjs report --inbox`: when anything needs him, its final message is those inbox lines, so
the session notifies him too; otherwise one line.

**Troubleshooting.** No report → check the scheduled tasks exist and are enabled, and run
`node scripts/notify.mjs report --no-git` by hand. An item that should have reached him and did not →
check `notify.mute`, then the division's run record for a `notify: warning:` line. A failed write is
never fatal: a held ticket is still held (`needsOwner` on the ticket), and the report lists every
`needsOwner` ticket even when its inbox item is missing.

## 13. Cloud operation

The worker does not depend on this PC being on: it runs as an **Anthropic Routine** (cloud), firing at
**02:00** and **10:00** with `TEAM_CLOUD=1` set in its environment. That env var flips the `team-run`
skill into its cloud mode (see `.claude/skills/team-run/SKILL.md` → `## Environment`): each task works
on a branch (`team/<slug>`) in a worktree next to the routine's single clone. Everything else —
classify, build, verify, QA, review, owner review, ship, hold, the run record — is unchanged from
local runs.

**The board from the cloud.** `board.mjs` and `notify.mjs` push `team-state` with the clone's own git
credentials, the same way ship pushes `dev`. The routine's repository access must therefore allow a
push to `team-state` as well as `dev` and `team/*`/`review/*`. A routine whose git access refuses that
branch stops at intake (`board: …` on the claim); give the routine push access to the branch, or a
`TEAM_STATE_TOKEN` in its environment with a remote that sends no other credentials.

**Browser QA runs in cloud too.** It is headless Playwright driven through
`scripts/qa-browser.mjs`, not the user's Chrome, so it works on a routine VM. The cloud deps
step installs the browser once per run
(`node node_modules/playwright-core/cli.js install --with-deps chromium`); if that install
fails, QA is skipped with a logged line rather than failing the task. Game tasks additionally
run `scripts/ui-audit.mjs`, which measures the GAME_DESIGN_CONSTRAINTS shell contract and
returns named assertion failures — deterministic, no visual judgment required.

The **CTO** review/merge gate (§10) is unaffected by any of this — it already runs in
GitHub Actions and doesn't care where the worker ran.

**Reports.** The two report tasks (§12) fire into the standing chat "Swish Quest reports" and need no
secret. To rebuild them: create a cloud session with this repository as its source (model Sonnet),
then two scheduled tasks bound to that session, `CRON_TZ=Europe/Amsterdam 20 7 * * *` and
`CRON_TZ=Europe/Amsterdam 20 17 * * *`, whose message says: check out `origin/main`, run
`node scripts/notify.mjs report`, print it unchanged, push-notify only when something needs him.

**Local scheduled tasks — retire only after cutover.** To switch fully to cloud, run
`scripts/unregister-team-cron.ps1` to retire the local `nba-team-pipeline` Windows scheduled task
(idempotent — safe to re-run) — do this ONLY after a routine run is confirmed working; until then the
local scheduled task is still the live trigger and must keep running, or the pipeline stops entirely.
`npm run team` still works exactly as before for a manual local run, before or after cutover: no
`TEAM_CLOUD` env var means local mode and worktrees (QA itself is headless Playwright in both modes).

**Routine configuration.** The routine's environment needs `TEAM_CLOUD=1`. It needs no other secret:
the board is this repository. Its network needs the package hosts of the setup script (below) and
GitHub.

**Setup script.** The routine's "Setup script" field holds `infra/routine/setup.sh` verbatim — after
every change to the file the owner must re-paste it there. It installs `node_modules`, Playwright
Chromium with `--with-deps` (into `/opt/pw-browsers`), the relay's deps (`npm ci --prefix
multiplayer_server`, for check tickets, §15), the backend venv, and migrates the dev sqlite once; the
platform caches the result as a filesystem snapshot (the script must finish in ~5 minutes), so a run
starts with everything in place and the workspace step installs nothing. It also guards the
environment's global Stop hook (`~/.claude/stop-hook-git-check.sh`) with `TEAM_CLOUD=1 → exit 0`,
because that hook fired "uncommitted changes" on every orchestrator turn while an engine was
mid-edit. The script needs these hosts allowed in the routine's network settings:
`registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`, `playwright.azureedge.net`,
`playwright-akamai.azureedge.net`, `playwright-verizon.azureedge.net`. Routine model: **Sonnet 5.6**
for the orchestrator (it calls scripts and relays messages; the heavy models are spawned explicitly
where §14 says so).

**Time zones.** GitHub crons are UTC and know no daylight saving. Claude scheduled tasks take
`CRON_TZ=<zone>` and follow the local clock (the pipeline routine: `CRON_TZ=Europe/Berlin 0 2,10 * * *`;
the reports: `CRON_TZ=Europe/Amsterdam`).

**Go-live (one-time).**
1. Create the routine at claude.ai/code/routines (only the owner can create, enable or edit it: an
   agent may change only the scheduled tasks it created itself): prompt `/team-run`, this repo, cron 02:00 & 10:00,
   env var `TEAM_CLOUD=1`, push access to `dev`, `team/*`, `review/*`, `main` (check tickets) and
   `team-state`.
2. Create the two report scheduled tasks (above).
3. Confirm one routine "Run now" claims a ticket, ships it and writes its run record end to end.
4. Only then run `scripts/unregister-team-cron.ps1` to retire the local scheduled task.

## 14. Model policy

**Owner, 2026-12-22.** The pipeline runs on the current Claude models, matched to the work by Anthropic's
"Where to start with Claude Opus 5.6" table:

| The work | Anthropic's pick | Here |
|---|---|---|
| Drawings, screenshots, 3D or mouse work | Opus 5.6 | `browser-qa`, the `ui-check-*` judges |
| Open problems with a score to beat | Opus 5.6 | no such role today |
| Common features and bug fixes | Opus 5.6 at medium effort | the engines |
| Fast back-and-forth where a person reads every response | Opus 5.6 or Sonnet 5.6 | the report chat (Sonnet) |
| A large team of agents, or days of unattended work | Fable 5.2 | not the orchestrator: it follows a script with at most two lanes |
| A prompt that already works well on the previous Opus | run both and compare | reviewer prompts: compare on the last ten recorded reviews before changing their wording |

The aliases `fable`, `opus`, `sonnet`, `haiku` are rolling: `claude-fable-5-2`, `claude-opus-5-6`,
`claude-sonnet-5-6`, `claude-haiku-5-5`. An alias resolves to these ids only on a new enough Claude Code CLI, so
the workflows and `scripts/security/install-tools.sh` pin one that does; raise the pin at every model release.

The rule: **scripts do everything mechanical; the cheapest model that passes the gates first time does
the rest.** A fix round costs more than the gap between two models, so the pick follows what a wrong
first attempt costs, not how long the task is. The orchestrator passes every model explicitly.

| Role | Model | Effort | Why |
|---|---|---|---|
| Orchestrator (`team-run` session) | **sonnet** | medium | It follows a procedure: calls scripts, relays text. `scripts/team-run.ps1` passes `--model sonnet`; the cloud routine's model is set in its UI. |
| `planner-architect`: classify + ticket rewrite | **sonnet** | medium | Well-scoped reading and sorting. |
| `planner-architect`: short plan for a `standard` ticket without steps | **sonnet** | medium | |
| `planner-architect`: design round (`hard` only) and its replan | **fable** | high | Open-ended; a wrong design wastes every later stage. One pass, 10-minute cap. |
| Engines (`frontend-engine`, `backend-engine`) | **opus** features and bug fixes (the default) · **sonnet** trivial and mechanical cards, `[sonnet]` plan steps | medium (agent file) | A wrong first attempt costs a fix round. The rubric is in the `classify` skill. |
| Engine of fix round 3 | **fable** | medium (agent file) | Two rounds already failed; it gets the design doc when one exists. |
| verify, qa, review-package, owner-gate, promote-gate, hold | scripts | | No model. |
| `browser-qa` | **opus** | medium | Only for `"flow"` assertions a script cannot express; it judges screenshots. |
| `code-reviewer` | **opus** default · **sonnet** trivial · **fable** for P0, `risk: high`, `hard`, security, protected paths | high | Since §17, review is what stands between an engine and production. `review-package.mjs` prints the pick. |
| `motion-reviewer` | **opus** | high | Only when the diff touches motion code. |
| `stefan`: owner review, triage, direction question | **opus** | high | Judgment on evidence, screenshots included. |
| `stefan`: weekly direction review (`owner-direction`) | **fable** | high | Open-ended, once a week. |
| `feature-advisor`: product questions | **opus** | high | Judgment on thin evidence; only when Stefan asks, never in the pipeline. |
| `game-gap-finder`: review of one game | **opus** | high | Stefan, 2027-01-01. Only when he asks, never in the pipeline. |
| `game-gap-designer`: the fixes it proposes | **fable** for complex findings, **opus** for the rest | high | Stefan, 2027-01-01. The `game-gap-finder` skill passes the model per spawn. |
| Marketing team | **sonnet** analysis · **opus** the weekly judgment · **fable** strategy | medium (strategy high) | `docs/marketing/README.md`. |
| Testers | scripts; one driving session on **sonnet** per new failure (`--agent-model haiku` allowed, nothing larger); the UI judges it spawns are **opus**, the Logic triage **sonnet** | low | A green day and a failure that already has a ticket use no model. Smoke tickets are ordinary check tickets (`Target = main`); its runs live in `.ui-check/smoke`. `docs/testers/README.md`. |
| UI judges (`ui-check-*`) | **opus** | medium | They judge screenshots, wherever they are spawned (a manual run, the weekly check run, the smoke). |
| `logic-check-triage` | **sonnet** | medium | Sorts failures from text output. |
| SEO agent | **fable** | high | Unchanged (weekly, judgment on thin data). |
| Report sessions (`team-report`) | **sonnet** | low | Runs one script, then records his answers with `decide`. |
| CTO review (GitHub Actions) | **fable** | | Pinned in `.github/workflows/claude.yml`. |

Effort is the `effort:` line of each agent file (a spawn can set the model, not the effort). `medium` is the
default of both 5.6 models; on Opus a level does not give the same amount of thinking as it did on the version before.

What changed on 2026-12-22 and why: the engines' default went from Sonnet to Opus, `browser-qa` and the UI
judges to Opus, fix round 3 to Fable, and no engine runs on Haiku. An engine on Opus costs about twice Sonnet
per token. Over the first ten cards compare `fixCycles` (recorded on every commit and ticket) and run time with
the ten cards before; if fix rounds do not drop, tell the owner, so he can move the default back.

What changed on 2026-12-07 and why: the default reviewer went from Sonnet to Opus (auto-promotion
leans on review); bugs with an unknown cause go to Opus (two parked tickets were diagnosis problems given
to Sonnet); the unused `planner-architect-opus` agent (pinned to Opus 4.8 during the 2026-09 ban) was
deleted; the docs no longer name Fable 5.1 or Haiku 4.5. Prompt rules per model: `docs/team/PROMPT_STANDARD.md`.

History: `docs/team/DECISIONS.md` 2026-09-06 (Opus ban), 2026-09-29 (reversal), 2026-10-03 (v2), 2026-12-07, 2026-12-22.

## 15. Check tickets

**What they are.** Tickets filed by `scripts/check-core/board-push.mjs` (it writes to the board through
`scripts/check-core/lib/team-state.mjs`) from validated UI Check and Logic Check findings — one ticket
per cluster of findings that share files or checks. Title `[ui-check] …`, category from the findings'
owner, priority P0 blocker / P1 major / P2 minor, difficulty set, `source` = `ui-check fp:<keys>
ids:<ids> run:<runId>` (the dedupe key), `target` = `main` (production hotfix) or `dev`, and an attached
`findings.json` (`tickets/<id>.files/findings.json`) holding every finding object of the cluster. The
ticket text is a summary (it may list only the top findings); the attachment is the truth. Design:
`docs/superpowers/specs/2026-10-15-checks-prod-logic-design.md` §3.3–§3.5.

**How each stage treats them** (detected by `source` starting `ui-check`/`logic-check`):
- **intake** writes `source`, `target` (default `dev`) and `findingsFile` (the copied
  `.team/attachments/<id>/findings.json`, or null) into `card.json`.
- **classify** pre-classifies: areas from the category, tier = difficulty, docs from the findings'
  `fix.rules` prefixes (`UI-`/`RULE`/`MP-`/`AUTH-`/`BE-`), CODE_MAP hits from their `files`. No plan
  writer and no design round, even for a `hard` ticket.
- **brief** adds `## Check findings` right after `## Original card` (per finding: Current, Expected, Files, How
  to fix, Acceptance — verbatim from the attachment, ≤ 60 lines each, ≤ 400 in all; a check ticket's
  brief may run to 500 lines), quotes exactly the rule ids `fix.rules` names, and writes the QA
  assertion `{"verify": "<findingsFile>"}`. The engine follows "Fixing a UI-check finding" in its
  agent file and does not run verify itself.
- **QA (gate 2)** runs its usual smoke, then `scripts/ui-check/verify.mjs --from <findingsFile>
  --mode dev --repo <worktree> --ports <lane>` on the lane stack it started (verify reuses Django and
  the web server and starts only the relay; the lane's ui-check processes are stopped before and after).
  Every `FAIL <id> — …` line is a QA failure verbatim; a verify whose verdict lines are missing or do
  not add up to its summary is `verify infra: …`; a check ticket without its attachment fails. A check
  ticket (known from card.json, not only the brief) is never "skipped" by QA. QA's Django and the relay
  verify starts share one `MULTIPLAYER_SHARED_SECRET`, so 1v1 points are credited as in production.
- **ship** with `target = main`: the worktree is cut from `origin/main`, ship rebases on `origin/main`,
  moves the ticket to QA (`ship-card`) *before* pushing — `main-sync` fires on the push and must find it
  there — fast-forwards `main` (production: frontend and backend deploy from it), then back-merges
  `main → dev` through an auto-merged PR (one retry). A back-merge that still fails leaves `main`
  shipped, comments on the ticket and opens an inbox item (`comment --mention`). Then a read-only
  production check: both Vercel commit statuses green within 15 min, swishquest.com and the API health
  answer; a failure only flags the ticket (an inbox item with the failure) — the pipeline never rolls
  back or fixes forward on its own. `target = dev` ships exactly like any other ticket.

**Check-bug tickets** (`[check-bug] <check ids>: …`, source `check-bug fp:<key> …`). When a judge or the
Logic triage drops a failure because the *check* is wrong — out of date with an on-purpose app change
(`spec`) or broken by its environment (`env`: the check stack, a seed, the runner's network) — it writes
`<runDir>/check-bugs/<writer>.json` and the weekly run files one ticket per cause with
`scripts/check-core/check-bugs.mjs` (category pipeline, priority P1, target dev: the checker tooling lives
on dev). Their source does not start with `ui-check`/`logic-check`, so they are ordinary tickets (no
findings attachment, no verify gate): the text names what went unverified and the acceptance is the check
passing on main while still guarding its rule. The weekly run record lists those checks as `UNVERIFIED`;
the same cause next week comments "seen again" on the open ticket.

**Efficiency.** A check ticket costs one classify (no judgment left to make), no plan writer, no design
round, one engine pass that starts from file:line pointers, and a QA gate that is the finding's own
acceptance re-run — the same judge the checker used.

**Relay rule.** The relay (`multiplayer_server/`, Railway) is billed, and a relay change reaches
production only through your merge. So a `target = main` fix whose commit touches `multiplayer_server/`
is never pushed to `main`: ship pushes `team/<slug>`, opens an **unmerged PR to `main`**, moves the
ticket to QA with the PR's head SHA, sets `needsOwner` (an inbox item) and logs "merge with a merge
commit; the merge deploys the relay". You merge the PR **with a merge commit (not squash/rebase)**; the
merge deploys the relay by itself: `.github/workflows/relay-deploy.yml` (any push to `main` that changes
`multiplayer_server/`, promotions included) waits for the production frontend of the commit, lets live
rooms drain (10 min at most), runs `railway up` (secret `RAILWAY_TOKEN`), checks `/health` answers from
the new instance and logs the result on the ticket (a failed deploy is an inbox item; a working one a
note). `main-sync` then marks the ticket Done. A squash or rebase rewrites the SHA, so main-sync never
finds it: then `node scripts/board.mjs mark-done <id>` by hand. The run reports it as
`SHIPPED-PR <url>`. In the cloud (no `gh`) ship pushes `team/<slug>`, runs `ship-card --target main
--branch team/<slug>` and `set-props --needs-human`, logs "open the PR to main by hand (merge commit);
the merge deploys the relay", and ends with `SHIPPED-PR <branch>`.

**SEO tickets are ordinary tickets.** The SEO agent (`docs/seo/README.md`) files tickets with `source` =
`seo-check fp:<key> run:<runId>` (the dedupe key, as above), `target` = `dev` always (a post-deploy
regression is a P0 ticket, still target `dev`) and **never an attachment**: the finding (current,
expected, files, how to fix, acceptance) is in the ticket text. `seo-check` is not a check-ticket source
(`isCheckCard` matches only `ui-check`/`logic-check`), so every stage treats them like any owner ticket:
the usual classify, plan writer and design round when warranted, the usual QA, and ship to `dev`.

## 16. Security tickets and direct mode

**Weekly security ticket.** `.github/workflows/security.yml` (Fridays 12:00 Europe/Amsterdam) files at
most ONE ticket per week: `[security] Weekly scan <date>: …`, `source` = `security-check fp:<keys>
run:<id>`, `target` = `dev`, priority P0 when anything is high or critical, an attached `findings.json`.
Like SEO tickets it is an ordinary ticket (`isCheckCard` does not match `security-check`): classify
treats it as security work (risk high, design round), and the text's numbered, file-naming fix steps
become the plan. Leaked-secret groups start with owner-only actions (revoke/rotate, history purge); the
pipeline does the code part and never force-pushes. Dedupe lives on the branch `security-state`. The
board is public: a security ticket says what to fix and where, not how to abuse it (BOARD.md).

**Direct mode (no board).** The security gate on a PR to `main` calls the pipeline directly on the PR
branch: `scripts/team/direct.mjs <slug> --spec-file … --base <sha> --branch <b>` writes
`card.json`/`classify.json`/`state.json` and runs `brief.mjs`; then `claude -p "/team-direct <slug>"`
(skill `.claude/skills/team-direct`) runs build (opus engine) → `verify.mjs` → fable review with the
usual fix rounds, and ends with `DIRECT-DONE`/`DIRECT-FAIL`. It never commits, pushes or touches the
board or the inbox: `scripts/security/run.mjs` commits, pushes and re-scans (2 rounds per PR at most).
docs/security/README.md.

## 17. Owner gate, holds and automatic promotion

**Owner, 2026-12-07.** Stefan asked for an agent that stands in for him: it reviews every ticket the
pipeline finishes, what it approves goes to production, what it rejects goes back with the reason,
and only a ticket it could not clear in three reviews reaches him. This section is how that works and
where its limits are.

**The flow.** After code review, the orchestrator spawns the `stefan` agent (`.claude/agents/stefan.md`,
skill `owner-review`, Opus). It judges the product from the brief's "Done when" checks, the QA
screenshots and verdict, and the review package, using `docs/team/OWNER_PROFILE.md` (how Stefan reviews,
built from his sessions), and writes `.team/run/<slug>/owner-review.json` with a verdict:
`approve`, `reject` (with fixes) or `needs-owner` (with one question). Then
`node scripts/team/owner-gate.mjs <slug>` decides. The agent gives an opinion; the script decides, so the
round cap, the owner-only surfaces and what clears them never depend on a prompt.

| Verdict | Condition | What happens |
|---|---|---|
| approve | the diff touches no owner-only surface | ship to `dev`; the commit is stamped `Owner-Review: agent <patch id>` |
| approve | the ticket with rules from his answers, whatever its paths | ship to `dev` when class `owner-rules` (below) proves the whole diff, never promoted automatically; else **hold** |
| approve | a class (below) clears every owner-only file | ship to `dev`, stamped `Owner-Review: agent`; promoted automatically only for class 1, otherwise he promotes it |
| approve | he approved it ("approved", not "change this") and only other files, a migration number or the offered row changed since (class 6) | ship to `dev`, stamped `Owner-Review: owner`; he promotes it |
| approve | an owner-only file that nothing clears | **hold** |
| approve | the diff sets the ads flag or writes a publisher id, on any path | **hold** |
| approve with `untested` | an owner-only surface, a check card with `Target = main`, or fewer than 3 `checked` lines | **hold** |
| reject | review 1 or 2 (`ownerGate.maxRounds` = 3) | fix round: the fixes go to the engine, then every gate and a new owner review |
| reject | review 3 | **hold** |
| needs-owner | any | **hold** |
| no readable verdict | any | **hold** (never a ship) |

**Owner-only surfaces** (`scripts/team/lib/owner-rules.mjs`, by path): legal text and consent (the legal
pages, credits, the consent, retention and account-data code), ads loading and placement (including the
consent button and the root layout that mounts the loader), sign-in, sessions, bans and permissions (the
user views, models and URLs, Django settings, URLs and throttles, the admin API, `Api.tsx`, the login
form), database migrations, the multiplayer relay (everything but its tests and sims), CI and deploys
(workflows, `vercel.json`, `next.config.*`, the moderation service), dependency pins (the root lockfile,
`backend/requirements*.txt`), the pipeline's own rules (the gate scripts and their `lib/` modules, intake,
hold, `board.mjs`, `notify.mjs`, `owner-feedback.mjs` with `lib/guidelines.mjs`, the board store and model, the team config, the release gate
(`scripts/release-gate/`, `scripts/check-parallel/`, `scripts/test-site/`), the security scripts
and `.security/`, the `stefan` and `code-reviewer` agents, the `ship`, `team-run`, `team-report` and owner
skills, `OWNER_PROFILE.md`, `CLAUDE.md`), question and game data and the code that builds it, and the
motion tokens and variants. They are the things Stefan has said are his (money, legal, feel, question
data) or that are expensive to get wrong. A file on the list is held unless a class clears it. The list
errs towards a hold: a path on it costs him one inbox item, a path missing from it can reach production
unseen.

**Classes (owner, 2026-12-22 and 2026-12-23).** He asked that the agent settle the clear cases itself,
security fixes included. A class is decided from the diff by the script
(`scripts/team/lib/clear-classes.mjs`), never from the agent's verdict, the ticket text or the build report,
and it does not replace the agent's `approve`. One rule clears the whole card or none does; anything the
script cannot prove is held.

| Class | Cleared | Proof | Promoted automatically |
|---|---|---|---|
| 1 `security-fix` | dependency and lockfile updates within the same major version; a named `.py` file of the game-data code; an existing workflow's action pinned to a vouched-for sha or a permission narrowed | a private advisory younger than 30 days names the file. Direct dependencies keep their major, nothing goes back, no new package the advisory does not name, no new install script; lockfile entries come from registry.npmjs.org with a sha512 | yes |
| 2 `ads-off` | `src/configurations/ads.ts`, `src/components/ads/`, `src/components/Ads*.tsx`, the consent button (not `ads.txt`, not the root layout) | the flag and publisher id still read the environment, `AdSlot` still starts by returning nothing while ads are off, both names are used only in the known forms, no ad network added | no: his promote |
| 3 `inert-workflow` | read-only scripts and scheduled checks: comment lines of an existing workflow and the time of a schedule it already has (scripts off the list are never held) | every changed line is a comment or a `cron` line; never more schedules than before | no: his promote |
| 4 wrong data | nothing: the agent answers "fix it" instead of asking him (`owner-review` job 3) and the ticket is parked for a question-writer session | none; question data stays held | no |
| 5 untested | a finished card whose only open point is an environment that could not test it | `untested` plus 3 proven screens in `checked`; no owner-only surface, no check card | as any approval |
| 6 `same-as-approved` | a card he approved that came back with its migration renumbered, with the offered row on a privacy, terms or credits page, or with only other files changed | each owner-only file has the same text before and after as on `review/<slug>`, apart from that number or row | no: `dev` only, his promote |
| `fixture-mute` (false positive) | an entry added to `.security/ignore.json` | the advisory places that fingerprint in a test fixture; any other mute is held with a yes/no question | no: his promote |
| 7 `owner-rules` | the nightly ticket with rules from his answers (source `owner feedback …`), as a whole | the diff is exactly what the writer makes of the rules filed on the board (the eight checks below) | no: `dev` only, his promote |

**The script holds more than the table says.**
- Every class: a link is held, and so is a file that is added, deleted or too large to read where the proof
  compares before and after (class 6 allows the added file he was shown).
- Class 1: an action pin counts only when the workflow already runs that commit or the advisory holds the hash
  (GitHub also resolves a fork's commit under the action's name). A lockfile entry must be its own name and
  version on the npm registry, never other content under the same version (a new dependency on an unchanged
  package counts as other content). A package the lockfile did not have, transitive ones included, must stand in
  the advisory as `name@version`; an install script a package did not have before is held. A new or changed
  entry may ask only for packages the lockfile holds, by a plain version range. No package goes back
  to an older version, and a direct one may not be removed or move to another group; a requirements pin may not
  go back or lose its upper bound. The advisory must be a draft created less than 30 days ago, also when the
  promote gate reads it again. The modules that publish question data or curate it (`publish*.py`,
  `curated*.py`, `heatmap_gen.py`) are never cleared.
- Class 2: a new or deleted ads component is held. Outside `ads.ts` a changed line may name the flag or the
  publisher id only in an import from `configurations/ads`, in the known guards and in the known props: a
  declaration, a parameter, a destructuring, an alias or another condition is held. In `ads.ts` each name stands
  once in the whole text, on the line that reads the environment, and the file may not call `ensureAdsTag`.
- Classes 1 and 3 never clear `security.yml`, `auto-promote.yml` or `dev-ci.yml`.
- Class 3: A comment inside a `run:` text
  or a quoted text over several lines is held, as is removing the whole schedule. A new time is a minute, an hour
  and weekdays: a day of the month, a month or an hour pattern the workflow did not have is held.
- Class 6: only his "approved" counts, not a "change this". Changed lines do not say where in a file they stand,
  so an owner-only file that changed on `dev` since he saw it is held, as is one that is missing now. The offered
  row clears only on a privacy, terms or credits page, as one block that holds every text he was offered once and
  in order, with nothing else but row tags and punctuation, so a card that
  also adds to `docs/legal/RECORD_OF_PROCESSING.md` is still held.

Never cleared by classes 1 to 3: legal text, sign-in and permissions, migrations, the relay, motion
timings, the pipeline's own rules (the one exception is the false-positive entry above) and question data
files. Class 6 reaches those only to carry his own approval over to the lines he was shown (or their
renumbered or offered form). An added line that sets `NEXT_PUBLIC_ADS_ENABLED` or a publisher id is held
on any path. Money, new legal purposes or data collection, switching ads on, new modes and points and new
questions stay his.

**Rules from his answers (class 7; he chose "Save automatically", 2026-12-23).** The night run words rules from
what he recorded with `board.mjs decide` (`owner-direction` skill, step 0) and files one ticket. `owner-gate.mjs`
knows that ticket by its source (`card.source` or the board's copy), reads its `guidelines.json`, his answers and his
drops from the board, never from the run directory, and passes them to `ownerRules()` in `clear-classes.mjs`. The agent's
`approve` is still needed; its verdict can only add a hold. The first point that fails holds the whole ticket, also for
target files that are not owner-only by path (`PROMPT_STANDARD.md`, a division's agent file):

1. The filed rules can be read from the board, and each may be written at all: one line, no email address or money
   figure, a file on the writer's list, a known confidence.
2. No rule replaces or removes an older entry (`replaces`).
3. Each added rule names a recorded answer of his that has words, and carries its id and date. Each removal matches a
   recorded drop with the same ref, rule and file. Every date and id forms the marker `(owner, <date>, <id>)` that the
   promote gate looks for.
4. No added rule is on a held subject: money, sign-in (accounts, permissions), legal text, secrets, production
   releases (also merge, publish, push, launch), what the agents may clear, ask, skip or decide without him, the
   database, the relay, CI, dependencies, game data or motion timing, or anything with a negation about the owner. None
   is worded like a rule he dropped.
5. No rule about the same thing stands in its file or comes with it: at least 3 shared words and 60 % of the shorter
   rule's (all of them when it has fewer than 3). A script cannot tell agreeing from contradicting. A rule with no
   word to compare is held.
6. The diff edits exactly the files the filed rules name: all of them, no other, each an edit with both texts read.
7. Each new text is byte for byte what `insertRule` / `removeRule` (`scripts/team/lib/guidelines.mjs`) make of the old
   one with that file's rules.
8. No non-blank line is removed unless it belongs to a rule he dropped.

It also holds when the diff cannot be read, the ticket has `Target = main`, or a touched file is not in the diff. When
the board has no ticket for the card or cannot be read, any diff with a rule line is held.

- **Dev only.** The proof says nothing about production. A commit that adds or removes a line ending in
  `(owner, <date>, <id>)` is never promoted automatically, on any path and whoever cleared it, and neither is a merge
  that itself changed a guideline file.
- **It would stop auto-promotion for everything.** Auto-promotion is off (owner, 2026-12-27), so today every release is
  his word anyway. Turned on, promotion takes the whole range `main..dev`. Once a rules commit is on
  `dev`, nothing on `dev` is promoted automatically, other cleared cards included, until Stefan promotes by hand. With a
  rule most nights that means most releases are his. The report shows such a rule as `on dev, waits for your release`.
- **Dropping.** The report lists each new rule with its file, the words it came from and `drop: <ref>`. His "drop that
  one" is `decide <rules ticket id> answer --note-file <file> --drop-rule <ref>` (`team-report` skill). The next run
  files the removal, which clears the same way; a rule dropped while its ticket still waits is left out when the ticket
  is written (one already built on a held branch is removed by a later run). The same answer never produces it again.
  The run looks for the rule in the doc on `origin/dev`, not only in its own checkout; a drop it cannot settle stays
  pending for the next run.
- **What the script cannot prove.** (a) That the wording is what he meant: it proves the answer exists, not that the
  rule follows from it. (b) That he said it: the board is trusted, and anyone who can push `team-state` can write an
  answer. (c) A rule on a held subject in words that are not on the list, or a contradiction in other words, in prose
  or in another file: only list items of the same file are compared (the numbered rule headings in the game doc).
  The owner review and his reading of the report line are the second net. False holds are expected (a common word such
  as `key`, `account` or `review`); each costs one inbox item.

**The advisory is the record for class 1, and the gate trusts it.** The gate reads the private draft security advisory named in
the card's spec (`Security advisory (private): GHSA-…`) itself, with the read-only token
`SECURITY_ADVISORY_READ_TOKEN` (environment, then `.env.team`); it never reads the run directory's copy.
A card with no readable draft advisory (every
ticket that lists its files on the public board) is held.

**Not working yet:** class 1 and the agent's false-positive mutes clear nothing until the security advisories
card (`review/security-findings-details-in`) is on `dev` and its `readAdvisory` also returns the advisory's
`created_at` (the 30-day limit needs it; without it the card is held). Until then those cards are held, and the weekly scan
can still open a "revoke" item for a test value.

**Residual risks, accepted.** (a) A ticket can cite any open draft advisory, so a class 1 clear is bounded
by the files that advisory names, not by the ticket. (b) A Claude-review finding's file name is model
output, so a finding provoked by text in the repository can name a file; the never-cleared list, the
workflow rule and the reviews bound it. (c) Whoever can push can write the board, so class 6 is worth
`dev` only, like his own approval. (d) `ads-off` cannot prove that no code loads the ad tag by a new path;
that rests on the reviews and on his promote. (e) A class 2, 3 or
false-positive commit on `dev` stops automatic promotion of everything after it until he promotes.

**The approval is tied to the diff.** `owner-gate.mjs` records the patch id of the diff it cleared
(`git patch-id --stable` with no context lines, `scripts/team/lib/patch-id.mjs`; a rebase does not change
it, an edit does). At ship, `owner-gate.mjs stamp` refuses a commit whose id is another one and writes the
trailer `Owner-Review: <agent|owner> <patch id>`. It is the only writer of that trailer. The promote gate
reads trailers from the commit's trailer block only and accepts one only when its id is the commit's own,
so the words copied into another commit, a squash or a message clear nothing. For a class 1 clear `stamp`
also writes `Security-Advisory: <id>`, one per advisory: it says which advisory the promote gate reads and
proves nothing by itself. `stamp` refuses a commit that already carries a hand-typed one.

**Hold** (`scripts/team/hold.mjs`). The work is committed and pushed to the branch `review/<slug>`
(never to `dev`), and in one board write the ticket's log gets the hold line, the ticket goes to QA with
`needsOwner: true` and that branch, and an inbox item opens with why, what is open and a compare link.
About anything visible on the site it carries pictures (`--images`) or why there are none (`--no-image`; `docs/team/BOARD.md`,
"Pictures for the owner"): a text change on the site is visual.
Vercel builds a preview for the branch; the link is on the branch's latest commit in GitHub. The next
report session (or the run's own last message) shows it to him; he answers in that chat:
- the option that adds an exact text the item offered → `approved` with a note that starts `With the offered text:`.
  Only then does intake set `held.offered`, and only then one build adds that text, word for word, before every gate,
  the reviews and `owner-gate.mjs` (class 6 decides). Approved without that marker ships what he was shown, and the
  text added anyway is held. An unclear note adds nothing and is held with that one question.
- "ship it" → `decide <id> approved`: the ticket returns to To Do, the run rebases the branch on `dev`,
  runs verify and QA again, and ships to `dev` stamped `Owner-Review: owner`. A change to an owner-only
  surface then waits on `dev` until he promotes it himself ("promote" in a chat, or the workflow): his
  approval on the board is not proof enough for production. His approval covers the diff he was shown: if a gate fails and an engine changes it, the ticket goes through the agent's review again.
- what to change → `decide <id> changes --note-file <his words>`: the ticket returns with his note as
  the task, is built on top of the held work, and goes through every gate and a fresh three reviews. If
  it is held again, the new work replaces the old on `review/<slug>` (a push with a lease on the tip the
  run started from).
- "not now" → `decide <id> changes --backlog --note-file <his words>`: the ticket goes to Backlog with
  the work left on its branch, recorded as `dropped` and `paused` so nothing but his later answer brings it back.
- no answer → it stays held and is listed in every report.

His answer is the ticket's `decision` log line, and it counts only when it is newer than the last hold
line (`board.mjs held-decision`); the same words in a ticket text, a comment or a note are not an
answer. Only `board.mjs decide` writes that line, and it refuses to run inside a pipeline run
(`TEAM_PIPELINE_RUN=1`). The report session writes it from what he said in that chat, verbatim in the
note.

A ticket held before anything was built (a direction question, `hold.mjs --kind direction`) has no work
on its branch. Its inbox item is of kind `question` and says so; "go ahead" means "as proposed", any
other answer is recorded as his answer, and the ticket then starts like any other with the answer in
its spec.

**Automatic promotion is OFF** (owner, 2026-12-27: every release starts with his word; `ownerGate.autoPromote`). Turned on, it
works like this (`scripts/team/promote-gate.mjs`, `.github/workflows/auto-promote.yml`). When
"Dev CI and Promote" finishes green for a push to `dev`, the workflow asks whether every commit `main`
lacks was cleared: a valid `Owner-Review:` trailer (commits that touch only docs are exempt). A commit on
an owner-only surface passes only with an `agent` trailer and when the gate proves class 1 again from the
commit's own diff and the advisory named in the trailer; with another class, an `owner` trailer or without
that proof, Stefan promotes it by hand. A commit that sets the ads flag or writes a publisher id blocks on
any path, and so does one that adds or removes a rule from his answers (class 7): from then on the whole range waits for
his manual promote. A class 1 commit needs the
Actions secret `SECURITY_ADVISORY_READ_TOKEN` (the read-only token, no cost) in `auto-promote.yml`; until he adds it,
such a commit waits for him. A merge commit that changes
nothing itself is skipped; a merge with its own changes (a conflict resolution, an edit made inside it) cannot be cleared by anyone but Stefan.
If everything is cleared it dispatches the normal promotion with the commit it checked (`auto_sha`): PR,
security gate, push to `main`, tickets to Done, then one run of the production probes five minutes later.
If not, nothing happens and the next report says what is waiting and why.
- The promotion pushes only that commit. If `dev` moved in the meantime (a session PR, a security
  auto-fix), the promote job stops and Stefan promotes by hand. The gate runs once more, with main's copy,
  on the commit about to be pushed.
- `auto-promote.yml` is a `workflow_run` workflow, so its file, the gate script, its rules and the switch
  `ownerGate.autoPromote` (`"approved"` or `"off"`) all come from `main`: a commit on `dev` cannot clear
  itself, remove the gate or switch it on. Nothing promotes automatically until Stefan has promoted the
  gate to `main` once by hand.
- Work merged to `dev` in a session with Stefan carries no trailer. It blocks automatic promotion until
  he promotes by hand, which is the rule CLAUDE.md already had for session work, and the kill switch.
- Checker findings (`target = main`) keep their hotfix flow and are not owner-reviewed (§15).

**Before the build.** Classify may set `ticket.needsDirection` (the ticket can be read two ways). The
orchestrator asks the `stefan` agent once (`owner-review` job 3); a low-confidence answer on something
expensive to undo holds the ticket before any build is spent on it.

**Once a week** the same agent, on Fable, runs the `owner-direction` skill: it reads what the pipeline,
marketing and the testers did, counts its own approvals, holds and misses, files at most five Backlog
tickets, writes `docs/team/direction/<date>.md`, and opens one inbox item of kind `decision` for each
decision that is Stefan's.

**What this does not do.** Stefan reviews by playing on his phone and judges motion and feel. The agent
sees screenshots, the motion reviewer's findings and code. It can check spacing, consistency, repeated
information, "applied to every game" and the Done-when checks; it cannot feel a transition. A change
that is correct on paper and wrong in the hand can therefore reach production. Three things bound that:
the owner-only list with its script-proven classes, the production probes after every promotion, and the
fact that a hand promotion
or `autoPromote: "off"` restores the old behaviour at once. The weekly direction review counts every
approved ticket that later came back as a bug or with changes; that count is the measure of whether to
keep this switched on.
