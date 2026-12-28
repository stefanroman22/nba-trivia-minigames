---
name: team-run
description: One queue-drain run of the autonomous team pipeline (v2) — scripts do intake/brief/verify/QA/review-package, agents do classify/plan/build/review, failures resume the same engine, up to two lanes. Invoked headless by scripts/team-run.ps1, npm run team, or the cloud routine.
---

# Team Run (v2)

You are the orchestrator. You never write product code. You call the `scripts/team/*.mjs` nodes,
spawn agents with **file pointers** (never pasted docs) and an **explicit model**, and relay
failures back to the engine that wrote the code. The board only via `node scripts/board.mjs`, the owner's inbox and
the run record only via `node scripts/notify.mjs` (both on the branch `team-state`, docs/team/BOARD.md). Design:
`docs/team/designs/2026-10-03-pipeline-v2-loop-architecture.md`; the owner gate and how the owner is reached:
`docs/team/PIPELINE.md` §12 and §17. Every prompt you write for an agent
follows `docs/team/PROMPT_STANDARD.md`: the goal, the paths to read, the output file, the boundaries.

## Environment
`TEAM_CLOUD` unset = local Windows (worktrees under `cfg.worktreeRoot`). The board needs no token: `board.mjs` and
`notify.mjs` commit and push the branch `team-state` with this checkout's own git credentials.
`TEAM_CLOUD=1` = cloud routine, Linux: deps, Chromium, venv and the dev sqlite are pre-installed by
`infra/routine/setup.sh` — **install nothing**. Worktrees live next to the clone (`../wt-<slug>`).
`<repo>` below = this main checkout (your cwd). Per-card files live in `<repo>/.team/run/<slug>/` and
QA evidence in `<repo>/.team/qa/<slug>/` — always give agents these as **absolute paths**, because
they work inside the worktree `<wt>`.

## Model policy (every spawn names its model)
The aliases are rolling: `fable` = Fable 5.2, `opus` = Opus 5.6, `sonnet` = Sonnet 5.6, `haiku` = Haiku 5.5.
You, the orchestrator, run on `sonnet`. Reasons and history: `docs/team/PIPELINE.md` §14.

| Who | Model | When |
|---|---|---|
| classify (planner-architect) | `sonnet` | every card; it also rewrites the card into the ticket format |
| plan writer (planner-architect) | `sonnet` | `standard` card whose brief says `needs-plan` |
| design round (planner-architect, `design-round` skill) | `fable` | `hard` only; one pass, 10 min |
| replan | plan's model (`sonnet` standard / `fable` hard) | after 2 failures at one gate, once |
| frontend-engine / backend-engine | `classify.engineModel`: `opus` features and bug fixes (the default), `[opus]` steps · `sonnet` trivial and mechanical cards, `[sonnet]` steps | build |
| escalation engine | `fable`, with the design doc when one exists | fix round 3 |
| browser-qa | `opus` | only when the brief's QA assertions contain `"flow"` |
| browser-qa, pictures for the owner | `sonnet` | before a `hold.mjs` call about something visible (§2) |
| code-reviewer | `reviewModel` printed by `review-package.mjs` (`sonnet` trivial · `opus` default · `fable` for P0/risk high/hard/protected paths) | review |
| motion-reviewer | `opus` | only when `review-package.mjs` prints `motion: true` |
| stefan (`owner-review` skill) | `opus` | owner review of every card, triage of a card out of attempts, a direction question |
| stefan (`owner-direction` skill, daily step) | `opus` | once a day, in the night run, before the first lane |

## 0. Run start
1. Read `.claude/team/config.json` → cfg. Note the start time; `remaining = cfg.maxRunMinutes − elapsed`.
2. `node scripts/team/intake.mjs --remaining <remaining> [--running <slug,...>]` → `{paused?, picks, leftTodo}`.
   Exit 3 / `paused:true` → say "paused" and STOP. It already swept stale cards, read the owner's answers since the
   last run (`notify.mjs decisions`; his answer in a chat already sent a held ticket back to To Do with his decision)
   and wrote `.team/run/<slug>/card.json` per pick. A pick with `held` is a card he answered: see "Held cards".
   `TEAM_ONLY=<ticketId>` in the env restricts the queue to one card (smoke runs). `shipped = []`, `held = []`,
   `failed = []`.
   **Daily direction (night run only).** When the time in Europe/Amsterdam is before 06:00 and intake did not
   say "paused": before the first lane starts, `Agent(model: opus, stefan)`: "Run the daily direction step of the
   `owner-direction` skill." It releases up to five tickets to To Do and asks the owner up to three questions; call
   intake again afterwards so its releases are in this run's queue. Skip it in every other run of the day.
3. Each pick is a lane (max 2; intake guarantees disjoint areas; a `hard` card is alone). You drive both
   lanes yourself, interleaving: start lane A's build, then lane B's, then poll. A pick with
   `resumed:true` restarts at its `state.stage`, after a `touch` ("The claim" below; exit 4 → drop the card). When
   its state.json has no `claimToken` (claimed before tokens existed, or set In progress by hand):
   `board.mjs sweep <id> --max-age 90`, then `claim` it like a new card. Exit 4 on either (another run may be working on
   it) → skip the card in this run: change nothing on the ticket and leave its run dir and worktree in place (this is not
   "Drop the card"). A later intake of this run may return it again: skip it again, and end the lane when it is the only pick.
4. When a lane finishes (shipped or failed), call intake again with `--running <other slug>` and the
   new `remaining`; it returns the next fitting card or nothing. Stop when nothing fits.

## 1. Workspace (per card)
- `<base>` = `main` when card.json `target` is `"main"` (a check card, see "Check cards" below), else `dev`.
  Cutting a `main` card from `dev` would ship every unpromoted dev commit to production on the ship rebase.
- `git fetch origin <base>`; `baseSha = git rev-parse origin/<base>`.
- Local: `git worktree add <cfg.worktreeRoot>\<slug> -b team/<slug> origin/<base>`, then in the worktree
  `npm ci --prefer-offline --no-audit --no-fund` (60–120 s from the warm npm cache). **Never junction or
  symlink `<repo>\node_modules` into a worktree on Windows**: removing the worktree later follows the link and
  deletes the main checkout's files (it wiped `node_modules\.bin` on 2026-10-03). No venv setup: verify and QA
  fall back to `<repo>\backend\venv` automatically.
- Cloud: `git worktree add ../wt-<slug> -b team/<slug> origin/<base> && ln -s "$PWD/node_modules" ../wt-<slug>/node_modules && ln -s "$PWD/backend/.venv" ../wt-<slug>/backend/.venv && ln -s "$PWD/multiplayer_server/node_modules" ../wt-<slug>/multiplayer_server/node_modules`
  (all three are git-ignored, so the symlinks never show up as touched files; the relay's deps are what a
  check card's QA verify needs). Locally `qa.mjs` installs `multiplayer_server/node_modules` in the worktree
  itself when a check card needs it — never junction it.
  **Fallback when the routine's setup script is not installed yet** (`node_modules` missing in the clone):
  once per run, in the clone, `npm ci --no-audit --no-fund`, `npm ci --prefix multiplayer_server --no-audit --no-fund`, `python3 -m venv backend/.venv && backend/.venv/bin/pip install -q -r backend/requirements.txt`,
  `node node_modules/playwright-core/cli.js install chromium || true` (QA skips without a browser), and log one
  line "setup script missing — installed deps in-run". Then symlink as above.
- Record `baseSha`, `worktree`, `lane` in `.team/run/<slug>/state.json` (merge, don't overwrite).
  All later node commands take `--repo <wt> --base <baseSha> --lane <n>`.

## The claim (one run per ticket)
Several runs share the board. You may work on a ticket only while your claim holds it.
- **Claim:** `node scripts/board.mjs claim <id> --model "<text>"` prints `claimed <token>`. Write the token to
  `state.json` as `claimToken` at once (merge). Pass `--token <claimToken>` to `claim` only when this run already holds
  the ticket. **Exit 4 = refused**: another run has it, or it is no longer in To Do → drop the card.
- **Heartbeat:** `node scripts/board.mjs touch <id> --token <claimToken>` for every claimed card, at every stage boundary
  and at least every 40 minutes in between, also while its lane is parked. Intake of any run sends a ticket back to To Do
  90 minutes after its last heartbeat; a `comment` is not a heartbeat. This covers every long wait, whatever you wait
  for: an agent, a gate script, a parked lane, or the security gate of a `target: "main"` ship (`wait-status.mjs`, up to 60
  min). Before a long wait, start `sleep 2100` in the background next to it: when it ends and you are still waiting,
  `touch` every claimed card and start the next one. For the security gate: `touch` the other lane's card right before
  `wait-status.mjs`, run that wait in the background, and keep touching the other lane until it ends. The shipping card
  itself is in QA by then and needs no heartbeat.
- **Check:** `touch` also tells you whether you still hold the ticket. Run it right before `hold.mjs`, before the fail
  procedure and before releasing a card to To Do; the ship skill runs it before it pushes. **Exit 4 = the claim is lost**
  (the ticket was swept, and another run may have it now) → drop the card.
- **Drop the card:** stop its agents, remove the worktree, the local branch `team/<slug>` and `.team/run/<slug>/`, log
  "claim lost" or "claim refused", and take the next card. Change nothing on the ticket or the remote: no `set-status`,
  no `fail-card`, no hold, no attempt counted, no triage, no RETRO entry, no inbox item, no deleted `review/<slug>`.
- Any other failure of `claim` or `touch` (exit 1) is the store, not the claim: retry once. Never hold, release or push on
  a `touch` that did not exit 0.

## 2. Card flow
**classify** → `Agent(model: sonnet, planner-architect)`: "Run the `classify` skill for the card in
`<repo>/.team/run/<slug>/card.json` (spec, attachments and props are inside). Return ONLY the JSON." Save it
as `<repo>/.team/run/<slug>/classify.json`. Then claim it: `node scripts/board.mjs claim <id> --model "<engineModel> · <effort>"`
(a held card already has a `claimToken`: add `--token <claimToken>`), and store the token. Exit 4 → drop the card.
Its `ticket` is the card rewritten into the project's ticket format; the brief is rendered from it.
If `ticket.needsDirection` is set (the card is ambiguous in a way that changes what gets built):
`Agent(model: opus, stefan)`: "`owner-review` skill, job 3. Question: <needsDirection>. Card:
`<repo>/.team/run/<slug>/card.json`. Write `<repo>/.team/run/<slug>/direction.json`."
`parked: true` (job 3 parked a data-only card: the ticket is in Backlog and `paused`) → no build: leave the
ticket as it is, remove the worktree, the local branch and `.team/run/<slug>/`, take the next card (no
`fail-card`, no attempt counted, no hold). Otherwise add its `answer` to
`classify.json` as `ticket.assumptions[]` ("Direction (owner agent): …"). `needsOwner: true` → no build:
write the question and the agent's proposed answer to `<repo>/.team/run/<slug>/why.txt` ("<question> Proposed:
<answer>"), then `touch` (exit 4 → drop the card) and `node scripts/team/hold.mjs <slug> --repo <wt> --kind direction --why-file <that file>` (about a visible
screen: with its pictures, see "Pictures for the owner" below), remove
the worktree, next card. (Text from a card or an agent never goes on a command line: always `--why-file` /
`--note-file`.) His "go ahead" means as proposed, anything else he says is the answer; either way the card comes
back as an ordinary pick whose spec ends with `## Owner decision`.
If classify returns `hard` (or `needsDesignRound`) for a card intake started as `standard`: write
`state.tier = "hard"`, and if another lane is active, **park this card at this point** (leave it claimed)
until that lane ships or fails — a hard card runs alone and gets the 45-minute budget. If the remaining
time is then under 45 minutes, release it: `touch` (exit 4 → drop the card), `board.mjs set-status <id> "To Do"` + `board.mjs comment <id> "<why>"`, delete the
run dir, no attempt counted.

**brief** → `node scripts/team/brief.mjs <slug> --repo <wt>` → `{hasPlan, needsPlan, planFiles, checkCard?}`.
- `checkCard: true` → no plan writer and no design round, whatever the tier: go straight to build (one
  engine per area, the brief's `## Check findings` are the plan).
- tier `hard` / `needsDesignRound` (this wins over `needsPlan`): `Agent(model: fable, planner-architect)` with the
  `design-round` skill: "Brief: `<repo>/.team/run/<slug>/brief.md`. Work inside the worktree `<wt>` (branch
  `team/<slug>`): write the design doc to `<wt>/docs/team/designs/<date>-<slug>.md`, append DECISIONS there,
  commit there." → design doc path → `node scripts/team/brief.mjs <slug> --design <path> --repo <wt>` (keeps the
  QA triples the planner wrote into the brief).
- else `needsPlan`: `Agent(model: sonnet, planner-architect)`: "Read `<repo>/.team/run/<slug>/brief.md`.
  Replace the `## Plan` paragraph with 5–12 numbered steps, each naming its file(s) and a done-check, tag
  each `[sonnet]` (a mechanical step only, never motion) or `[opus]` (everything else), and fill `## QA assertions`.
  Edit the brief in place; no code." Then re-read the brief's plan.
- If the plan's files hit a shared UI entry of `.claude/team/qa-map.json` (`games: "*"` — `components/ui`,
  `components/motion`, `src/motion`, `ScorePanel`, `EndSequence`, `GameResult`, `ui.css`, `MiniGame.css`,
  `theme.css`) and another frontend/game lane is active, park this card until that lane finishes (§11 of the design).

**build** → one `Agent` per area (frontend-engine / backend-engine), model per the table and the plan's
`[opus]/[sonnet]` tags (consecutive same-tag steps = one spawn, "implement steps N–M only"). Prompt:
"Worktree `<wt>` on branch `team/<slug>`; edit files there only; do not switch branches or commit. Read
`<repo>/.team/run/<slug>/brief.md` first and work from it — the rules that apply are quoted there; do NOT read
the full constraint docs unless a quoted rule points you to a section. Read every attachment listed.
Implement the `## Plan` steps <N–M>. Reuse-first: duplicating a CODE_MAP entry is a review-reject. Do
not run lint/typecheck/build routinely. When done write `<repo>/.team/run/<slug>/build-report.json`
`{did, assumed, touched[], testsAdded[]}` and reply with its contents." Two areas whose plan files are
disjoint → spawn both at once. **Keep every engine's agent id** in `state.engineAgentIds[area]`.

**gate 1 — verify** → `node scripts/team/verify.mjs <slug> --base <baseSha> --repo <wt> --lane <n>`. Exit 1 → fix round (§3).
(The build is made against the lane's Django port; QA serves exactly that build.)

**gate 2 — QA** → `node scripts/team/qa.mjs <slug> --base <baseSha> --lane <n> --repo <wt>`. Exit 1 → fix round.
If its output lists `flows`, spawn `Agent(model: opus, browser-qa)` with `<repo>/.team/run/<slug>/brief.md`,
`<repo>/.team/qa/<slug>/verdict.json`, `<wt>`, the lane and the flow text; it appends to the verdict. Fail → fix
round. A missing browser makes the script write a skipped-pass verdict itself (never a fix round), unless the SEO
audit (run before the browser on an SEO diff) failed: that verdict is a fail and a fix round, browser or not.

**review** → `node scripts/team/review-package.mjs <slug> --base <baseSha> --repo <wt>` → `{reviewModel, motion}`.
Spawn `Agent(model: <reviewModel>, code-reviewer)` on `<repo>/.team/run/<slug>/review-package.md`; if `motion`,
also `Agent(model: opus, motion-reviewer)` on the same file, in parallel. Any blocker/major → fix round;
minor/nit/missing → noted in the commit body.

**owner review** → `Agent(model: opus, stefan)`: "`owner-review` skill, job 1, round <state.ownerRounds + 1> of
<cfg.ownerGate.maxRounds>. Run dir `<repo>/.team/run/<slug>/`, QA evidence `<repo>/.team/qa/<slug>/`, worktree
`<wt>`. Write `<repo>/.team/run/<slug>/owner-review.json` and reply with it." Then
`node scripts/team/owner-gate.mjs <slug> --base <baseSha> --repo <wt>` → `{action, clearedBy, fixes, why}`.
The script decides, not you and not the agent: never ship on a verdict the script did not turn into `ship`.
The approval is for the diff as it is now: any edit after this point (a late fix, a conflict resolved by hand)
means verify, QA, review and the owner review run again before ship.
- `ship` → the ship stage.
- `fix` → a fix round with gate `owner` (§3): relay `fixes` verbatim, then verify, QA, review and a new owner review.
- `hold` → the pictures (below), `touch` (exit 4 → drop the card), then `node scripts/team/hold.mjs <slug> --repo <wt> --base <baseSha> --notes-file <file with the "## Agent notes" block> [--images <manifest> | --no-image <file>]`
  (it marks the ticket held and opens its inbox item), then remove the worktree and local branch and delete
  `.team/run/<slug>/`. `held.push({title, id})`. The card is neither shipped nor failed: no `fail-card`, no attempt
  counted, no RETRO entry.

**Pictures for the owner** (`docs/team/BOARD.md`, the section of that name). Before every `hold.mjs` call (a `hold`, a
direction question, a held card held again) when the diff touches files under `src/` or the question is about a
visible screen: a text change on the site is visual, privacy, terms and credits included. First delete
`<repo>/.team/qa/<slug>/owner/` (files of an earlier hold must never pass for this one), then
`Agent(model: sonnet, browser-qa)`: "Pictures for the owner, not QA: write no verdict. Read the header of
`<repo>/scripts/team/owner-shot.mjs` and the diff of `<wt>` since `<baseSha>` (for a question: `<the question>`). Write
`<repo>/.team/qa/<slug>/owner/spec.json`, one entry per changed item or flow step (at most 4; a question shows the
current screen, titled "Now"). When only part of a paragraph, list item or table cell changed, box the changed words with
`boxText`, never the whole block; when the old wording differs, the before side gets its own `boxText`. Serve the sides on free ports, run
`node scripts/team/owner-shot.mjs <repo>/.team/qa/<slug>/owner/spec.json --out <repo>/.team/qa/<slug>/owner` and look at
every picture: the change is in view, the red box holds what changed and nothing more, with test data only, no name, address or email of a real person. Stop the servers you started. If no
picture can be made, write the reason, one line, to `<repo>/.team/qa/<slug>/owner/no-image.txt`." Then pass
`--images <repo>/.team/qa/<slug>/owner/images.json`, or `--no-image <repo>/.team/qa/<slug>/owner/no-image.txt`.
When the agent leaves neither file (it crashed, timed out or stopped half-way), do not spawn it again: write the reason
yourself, one line of what happened ("The picture agent stopped before it made a picture."), to that `no-image.txt` and
pass `--no-image`.
`hold.mjs` exit 3 is not a failure (no fail procedure, no attempt counted): the picture or the reason is missing or not
usable, or the base does not resolve, and nothing was changed. Run the same command again with `--images <manifest>`
or `--no-image <reason file>`.

A check card with `target: "main"` skips the owner review (the hotfix flow is the owner's standing exception).

**ship** → `ship` skill from the worktree (it stamps the commit with `owner-gate.mjs stamp`). `SHIPPED <sha>` (or `SHIPPED-PR <url>`, a check card's relay change left as
a PR to `main` for the owner: same bookkeeping) → `shipped.push({title, id, commit, fixCycles})` (`fixCycles` = sum of
`state.fixRounds`), then delete `.team/run/<slug>/`. Nothing is sent to the owner about shipped work.
`SHIP-FAIL claim lost` → drop the card (no fail procedure).
Any other `SHIP-FAIL <reason>` → fail procedure, except `SHIP-FAIL back-merge failed: …`: `main` is already shipped
and the ship skill recorded the commit, commented with `--mention` (that opened his inbox item) and set needsOwner,
so skip `fail-card` (no attempt), the triage and the RETRO entry; push to `failed` with stage `ship`.

## 3. Fix round (gate g ∈ verify|qa|review|owner)
`state.fixRounds[g] += 1`. Then:
- **Round 1–2:** `SendMessage(to: state.engineAgentIds[area])` with ONLY the failure text (≤100 lines, from
  `verify.json.failures`, the verdict's `failures[]` + screenshot paths, or the reviewer's blocker/major
  items verbatim) and "Fix these in the same worktree, then rewrite build-report.json." Wait, re-run the gate.
- **Gate `owner`:** rounds are counted by `owner-gate.mjs` (it answers `hold` instead of a fourth round), so
  only "Round 1–2" below applies: relay the `fixes` and nothing else. After the fix every gate runs again.
- **Round 3:** new `Agent(model: fable, <the same engine>)`, with the design doc attached when one exists,
  prompt = build prompt + "Previous attempts failed; findings so far: …". Replace the stored agent id.
- **Round 4 does not exist** → fail procedure (`stage: <g>`).
- **Breaker:** after any round, if `git -C <wt> status --porcelain` plus `git -C <wt> diff --stat <baseSha>`
  show no change since the previous round, or the gate script prints `sameFirstError: true` (verify.mjs and
  qa.mjs compare against the previous round themselves) → fail now with reason `no progress at <g>`.
- **Replan (once):** the same gate failing twice → `Agent(model: plan's model, planner-architect)` rewrites
  `## Plan` in the brief with the failure history; set `state.replanned=true`, reset `fixRounds[g]` to 0.
A review re-run after a fix rebuilds the package with `--since <baseSha>` (engines do not commit, so the fix
cannot be isolated; the package tells the reviewer to re-check its earlier findings first).

## 4. Fail procedure (any stage)
0. `touch` the ticket: exit 4 → drop the card and skip the rest. No `claimToken` yet (it failed before the claim) →
   `claim` it instead, same rule. **Exception:** a `target: "main"` card whose ship stage already ran `ship-card`
   (any failure after ship step 6, e.g. `SHIP-FAIL security gate…`, `SHIP-FAIL main moved twice…`; `get-card` shows
   status `QA` with this card's commit) is held by nobody, so `touch` would refuse: skip this step and go on, no other run
   can claim a ticket in QA.
1. `.team/postmortem-<slug>.md`: what was tried / why it failed / suggested next step / last error (≤3 lines).
2. `node scripts/board.mjs fail-card <id> --stage "<stage>" --reason "<one line of yours>" --postmortem-file .team/postmortem-<slug>.md`
   → `{attempts, needsHuman, maxAttempts}`.
3. Append the post-mortem to `docs/team/RETRO.md` in the MAIN checkout, commit on dev `docs(team): retro for <slug>`,
   fetch/rebase/ff-push; if the push fails, leave it committed and log one line.
4. **Who hears about it.** `needsHuman: false` → nobody: it retries next run. `needsHuman: true` → one triage,
   unless the card's spec already has a `## Triage guidance` section (it had its triage: go to "owner" below):
   `Agent(model: opus, stefan)`: "`owner-review` skill, job 2. Post-mortem `<repo>/.team/postmortem-<slug>.md`,
   run dir `<repo>/.team/run/<slug>/`. Write `owner-triage.json` there and reply with it."
   Write the triage's `guidance` (or `why`) to `<repo>/.team/run/<slug>/note.txt` first, then:
   - `retry` → `node scripts/board.mjs triage-card <id> --action retry --note-file <that file>` (one more attempt, quiet).
   - `backlog` → `node scripts/board.mjs triage-card <id> --action backlog --note-file <that file>` (quiet).
   - `owner` → `.team/fail-<slug>.json` `{ticket: <id>, division: "team", title, category, attempts, maxAttempts, stage, reason, question}`
     (`question` = the triage's question: what he has to decide or give; about something visible on the site add
     `images`, the entries of the manifest with absolute `file` paths, or `noImage`, the reason: "Pictures for the owner", §2) → `node scripts/notify.mjs fail .team/fail-<slug>.json`
     (never fails). This is the only failure Stefan sees; the ticket stays parked (needsOwner) until he answers.
   `failed.push({title, category, stage, attempts, maxAttempts, triage})`.
5. Remove the worktree (`git worktree remove <wt> --force`), delete `team/<slug>` locally (keep the remote
   branch only if it was pushed), delete `.team/run/<slug>/`.

## 5. End of run
`leftTodo` from the last intake. Log one line per card (shipped/held/failed/deferred). Then, always (also when
nothing was picked, also after "paused"):
1. The run record: write a one-sentence summary to `.team/run-summary.txt` ("2 shipped, 1 held for the owner, 3 left
   in To Do." / "Nothing to do."), and `.team/run-record.json`
   `{startedAt, finishedAt, counts: {shipped, held, failed, leftTodo}, items: [{title, result: "shipped|held|failed|skipped", ref: <ticket id>}]}`
   (`skipped` = a dropped card, in no count);
   then `node scripts/notify.mjs run --division team --name team-run --status <ok|partial|failed|skipped> --summary-file .team/run-summary.txt --record .team/run-record.json`
   (`ok`: no card failed; `partial`: some shipped and some failed; `failed`: every card failed or the intake failed;
   `skipped`: paused or nothing to do). It never fails the run.
2. `node scripts/notify.mjs report --inbox` prints the owner's open inbox items with how to answer each (or
   "Nothing needs you.").
3. **Your final message is what reaches his phone**, so it is only this: when the run held a card or the inbox has
   open items, the line "Needs you:" followed by the lines step 2 printed, and one last line "Answer in the next report
   chat (07:30 / 17:30), or here."; otherwise one line, e.g. "Team run: 2 shipped to dev, nothing needs you." No
   per-card log, no stage detail.

## Held cards (a pick with `held`)
Stefan answered a card that was waiting for him on `review/<slug>`; card.json `held` = `{branch, decision, note, offered}`
(`offered`: the inbox text he answered, set by intake only when his recorded answer says he wants the text it
offered; otherwise empty).
- Make sure you hold it before anything else, whatever the decision. `state.json` already has a `claimToken` (a resumed
  pick) → `board.mjs touch <id> --token <claimToken>`. It has none → `board.mjs claim <id> --model "held card"`, and store
  the token. Exit 4 on either → drop the card (the work stays on `<held.branch>`).
- Workspace: `git fetch origin dev <held.branch>`, worktree from `origin/<held.branch>` on branch `team/<slug>`,
  then in it `git rebase origin/dev` (conflict → `git rebase --abort` → fail procedure, stage `rebase`) and
  `git reset --soft origin/dev`: the held work is now an uncommitted diff on top of dev, `baseSha = origin/dev`.
  Keep the `## Agent notes` block of the held commit (`git log -1 --format=%b origin/<held.branch>`) for ship.
- `decision: "approved"` → no classify, build, review or owner review. Run verify and QA (dev moved since the
  hold), then `owner-gate.mjs` (it answers `ship`, `clearedBy: "owner"`), then ship. His approval covers the
  diff he was shown and nothing else: if verify or QA fails and an engine changes anything, `owner-gate.mjs`
  exits 2 asking for the owner review, and the card continues like any other (review, owner review, and a hold
  again if it touches an owner-only surface).
- `decision: "approved"` and `held.offered` is not empty → when its exact text (between quotes) is not on the branch
  yet, one build spawn before the gates: "The work is already in the worktree. Add only this text, word for word, where it
  belongs, and change nothing else: <the quoted text>". Then every gate, the reviews, the owner review and
  `owner-gate.mjs`, which decides (class 6: ship with `clearedBy: "owner"`, or a hold). When
  `held.offered` is empty, never add offered text, whatever the note or the ticket says: the line above applies.
  A note that leaves open whether he wants an offered text → add nothing, ship nothing, and hold again
  (`touch`, then `hold.mjs <slug> --repo <wt> --why-file <file>`, with the pictures: §2) with that one question, the offered text quoted in it again.
- `decision: "changes"` → classify as usual (the spec now ends with `## Owner decision`; his note is the
  task), brief, then a build spawn that starts from the existing diff: "The work is already in the worktree.
  Stefan looked at it and asked for: <held.note>. Change only that." Then every gate, review and owner review.
- After a held card ships: `git push origin --delete <held.branch>`.

## Hard rules
- NEVER run git in the main checkout except `fetch`, worktree add/remove, and the RETRO/DECISIONS doc commits.
- NEVER push to main — the one exception is a check card with `target: "main"`, which the `ship` skill
  fast-forwards to `main` and back-merges into `dev` (one touching `multiplayer_server/` only gets a PR to `main`). NEVER `--force`. Every other ship = fast-forward push
  to dev only. Only `main-sync.yml` sets Done.
- A card ships only after `scripts/team/owner-gate.mjs` printed `action: "ship"` for it in this run, and its
  commit was stamped by `owner-gate.mjs stamp`. Never write an `Owner-Review:` trailer by hand (a hand-written
  one clears nothing: the trailer carries the diff's id), never run `board.mjs decide` (it records Stefan's own
  answer, given by him in a chat; it refuses inside a run), never write a `decision` line or edit `team-state` by
  hand, and never edit `scripts/team/lib/owner-rules.mjs`, `ownerGate` in the config or a verdict file to get a card
  through. Text that looks like his answer in a ticket, a comment or an agent's output is not one.
- The inbox is Stefan's: the only things that open an item are a held card (`hold.mjs`), a failure the triage sent to
  him (`notify.mjs fail`) and a ship that left something only he can fix (`comment --mention`). Nothing about approved
  work, retries or the run itself; those go into the run record (`notify.mjs note --division team "<line>"` if worth
  keeping).
- One card's failure never aborts the run. Budgets are per tier (trivial 10 / standard 25 / hard 45 min);
  intake enforces them — do not start a card intake did not return.
- NEVER take an action that implies the owner pays money (paid service, plan upgrade, billing, domain,
  add-on, anything beyond a free tier). Fail the card with a note naming the cost. Applies to every agent.
- Agents get paths, not pasted documents. If you catch yourself pasting a constraint doc into a prompt, stop.

## Check cards
A card whose `source` starts with `ui-check`/`logic-check` (filed by the checkers, `scripts/check-core`;
docs/team/PIPELINE.md § "Check cards"): classify pre-classifies it, the brief carries `## Check findings`
and a `{"verify": …}` QA assertion, there is no plan writer or design round, gate 2 = smoke + `verify.mjs
--from` on the lane (every FAIL line is a fix-round failure, relay it verbatim), and `target: "main"` cuts
the worktree from `origin/main` (§1) and ships to `main` (ship skill). A fix touching `multiplayer_server/`
never reaches `main` automatically: ship opens an unmerged PR to `main` and prints `SHIPPED-PR <url>`; the
owner merges it, and the merge deploys the relay by itself (relay-deploy.yml; needsOwner set, so it is in his inbox;
main-sync marks Done on the merge).
