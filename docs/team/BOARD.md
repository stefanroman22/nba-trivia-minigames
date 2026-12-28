# The board, the inbox and run records

The pipelines keep their working state on the branch `team-state` of this repository, as plain files.
It replaces the Notion board and the Slack channel (owner, 2026-12-07): tickets come from the owner in
a chat or from the owner agent, and the owner is told what needs him in a chat session, not in Slack.
Never merge `team-state` into `dev` or `main` (same rule as `checks-state` and `security-state`).
Every commit of a state branch carries `vercel.json` and `backend/vercel.json` with `git.deploymentEnabled: false`
(the store adds them): without them each write is a deployment attempt on both Vercel projects and a day of writes
uses up the plan's deployment allowance.

The repository is public, so this branch is too. Nothing private goes on it: no Search Console queries,
no personal data, no secret, and no step-by-step description of an unfixed security hole (a ticket for
one says what to fix and where, not how to abuse it).

## Files on `team-state`

```
tickets/<id>.md            one ticket: front matter + the ticket text (docs/team/PROMPT_STANDARD.md)
tickets/<id>.log.jsonl     its history, one JSON object per line (what Notion comments were)
tickets/<id>.files/<name>  files attached to it (a checker's findings.json), at most 1 MB each
tickets/index.json         { "updatedAt": ISO, "tickets": [front matter] }, rebuilt on each write: every ticket that is
                           not Done (oldest first), then the 200 most recently done by doneAt (newest first). It is
                           for the admin page; the commands read the ticket files, never this index
inbox/<id>.json            one thing that needs the owner
inbox/index.json           { "updatedAt": ISO, "items": [open items, plus the last 30 answered] }
inbox/feedback.json        { "cursor": ISO, "rules": [the last 100 filed], "drops": [rules he dropped] }: which of
                           his answers became guideline rules (scripts/team/owner-feedback.mjs, the daily step of
                           the owner-direction skill; shape below)
runs/<division>/<id>.json  one run of one division
runs/index.json            the latest 30 runs per division, newest first
```

### Ticket

`<id>` is `t-<yyyymmdd>-<slug, at most 40 chars>`; a clash gets `-2`, `-3`. Front matter keys:

| Key | Values |
|---|---|
| `id`, `title` | text |
| `status` | `Backlog`, `To Do`, `In progress`, `QA`, `Done` (the names the pipeline already uses; `QA` + `needsOwner: true` is a held ticket) |
| `priority` | `P0`, `P1`, `P2` |
| `category` | `frontend`, `backend`, `fullstack`, `CI/CD`, `pipeline`, `AI`, `docs`, `multiplayer` |
| `difficulty` | `trivial`, `standard`, `hard`, or empty |
| `target` | `dev` (default) or `main` (checker findings) |
| `source` | who filed it: `owner chat <date>`, `owner agent <date>`, `marketing <ticket id>`, `ui-check <run>`, ... |
| `needsOwner` | `true` or `false` |
| `paused` | `true` or `false` |
| `attempts` | number |
| `branch`, `commit`, `model` | text, empty until known |
| `holder` | the token of the claim that holds the ticket; only while it is `In progress` (any other status removes it) |
| `heartbeatAt` | ISO 8601 UTC, the holder's last sign of life (`claim`, then `touch`); kept and removed with `holder` |
| `createdAt`, `updatedAt` | ISO 8601 UTC |
| `doneAt` | ISO 8601 UTC, set when the status becomes `Done` (shipped), empty before |

Log line: `{ "at": ISO, "by": "pipeline|owner|owner-agent|<division>", "kind": "comment|claim|ship|fail|hold|decision|triage", "text": "...", ...extra }`.
The owner's answer is the log line with `kind: "decision"` (`decision: "approved"|"changes"|"answer"|"dropped"`, `note`),
written only by `board.mjs decide`. On a held ticket it counts only when newer than the last `hold` line, and only
`approved` or `changes`: a `dropped` line is never an answer to resume, and an earlier answer does not count after it.
`get-spec` shows each decision as `## Owner decision`, except a `dropped` one (why it was parked, not an instruction).
A `comment` is never written as `by: "owner"` (`--by owner` is refused): only `decide` speaks for him.

### Inbox item

```json
{ "id": "i-20261207-<slug>", "kind": "held|failed|question|decision", "ticket": "<ticket id or null>",
  "division": "team", "title": "...", "why": "one or two plain sentences", "look": "branch or URL, or null",
  "askedAt": "ISO", "state": "open|answered", "answer": null }
```
`answer` becomes `{ "decision": "approved|changes|answer|dropped", "note": "...", "at": "ISO" }`; when `decide` closes it,
the same decision word as the ticket's log line.

### Rules from his answers (`inbox/feedback.json`)

`{ "cursor": ISO, "rules": [{ "at", "rule", "file", "ticket", "ref" }], "drops": [{ "ref", "rule", "file", "at", "note", "ticket" }] }`.
`ref` is the answer the rule came from: `<ticket id>@<ISO>` or an inbox id. A drop's `ticket` is the rules ticket that
removes it, `"none"` when the rule is in no doc on `dev` (or its ticket never shipped), `null` while pending. The rules ticket carries `guidelines.json`
(`[{ rule, file, confidence, date, id, ref, replaces?, removes?, drop? }]`; `drop: true` marks a removal), which the
owner gate reads for class `owner-rules` (`docs/team/PIPELINE.md` §17).

### Run record

```json
{ "id": "team-20261207T0200Z", "division": "team|marketing|testers|checks|seo|security|data",
  "name": "team-run", "startedAt": "ISO", "finishedAt": "ISO",
  "status": "ok|partial|failed|skipped", "summary": "one plain sentence",
  "counts": { "shipped": 2, "held": 1, "failed": 0 },
  "items": [ { "title": "...", "result": "shipped|held|failed|filed|passed|skipped", "ref": "ticket id, commit or check id" } ],
  "needsOwner": 1, "url": "Actions run URL, or null" }
```
`items` holds at most 40 entries. `runs/index.json` is `{ "updatedAt": ISO, "divisions": { "<division>": [records] } }`.

### One run per ticket

Every run writes as `pipeline`, so a run is known by its claim token, not by its name.

- `claim <id> [--model <text>] [--token <token>]` takes a ticket from `To Do` to `In progress` and prints
  `claimed <token>`. The run keeps the token (team-run: `claimToken` in the card's `state.json`). In any other status it is
  refused, except with `--token` of the claim that already holds the ticket (a run resuming its own card).
- `touch <id> --token <token>` is the heartbeat: it sets `heartbeatAt`. It is refused when the ticket is not `In progress` or
  another claim holds it, so it is also the check a run makes before it ships, holds, fails or releases the ticket.
- `sweep <id> --max-age <minutes>` puts a dead run's ticket back in `To Do` with a log line. It is refused unless the
  ticket is `In progress` and `heartbeatAt` (`updatedAt` on a ticket without one) is older than that.
  `scripts/team/intake.mjs` runs it on every ticket older than `maxRunMinutes`.
- Only `claim` and `touch` with the token count as a sign of life. A `comment`, `set-props` or anything else, by anyone,
  does not keep a dead run's ticket alive.
- Refused means exit 4 and nothing written. The check runs on the freshly fetched board inside the compare-and-swap
  loop, again after every rejected push, so of two claims at the same moment one wins and the other gets exit 4.
- The token is not a secret (this branch is public): it tells runs apart, it does not keep anyone out.
- `list-in-progress` prints `holder` and, as `lastEditedTime`, the time the sweep looks at.

## Commands

`node scripts/board.mjs <command>` replaces `scripts/notion.mjs`. Same commands, arguments and printed
JSON as before, with a ticket id where a Notion page id was: `list-todo`, `list-qa`, `list-needs-human`,
`list-in-progress`, `list-done-since <iso>`, `check-pause`, `get-spec <id>`, `get-card <id>`, `claim <id>`,
`ship-card <id>`, `fail-card <id>`, `hold-card <id>`, `triage-card <id>`, `held-decision <id>`, `mark-done <id>`,
`set-status <id> <status>`, `set-props <id> ...`, `comment <id> <text>`, `list-comments <id>`,
`create-card "<title>" ...`, `archive-card <id>`, `find-cards ...`, `find-by-commit ...`. New:

- `touch <id> --token <token>` and `sweep <id> --max-age <minutes>`, and `claim` prints a token and can be refused: see
  "One run per ticket" above.
- `create-card` takes the ticket text with `--body-file <file>` (never on the command line) and prints `{ id }`.
  Every front matter key is also a flag (`--status`, `--priority`, `--category`, `--difficulty`, `--target`,
  `--source`, `--needs-owner`, `--paused`, `--attempts`, `--branch`, `--commit`, `--model`, `--created-at`,
  `--updated-at`, `--done-at`), so a ticket can be filed in any state; `--attach <file>` (repeatable) attaches
  files in the same write. A `Done` ticket without `--done-at` gets its `createdAt`.
- `decide <ticket or inbox id> approved|changes|answer --note-file <file> [--backlog]`: the owner's answer,
  given in a chat. Writes the `decision` log line, returns a held ticket to `To Do` with `attempts: 0` (what
  `release-card` did) and closes its inbox items with the same decision word. On a held ticket `answer` is
  recorded as `changes` (his words are the change to make). A ticket waiting in `Backlog` with
  `needsOwner: true` (a question the owner agent filed there) goes to `To Do` on any of the three, with
  `needsOwner` and `paused` false and `attempts: 0`; with `changes` or `answer` his words are its decision line.
  `--backlog` means he dropped it ("drop it", "not now"), whatever the decision word: the line is recorded as
  `dropped` with his note, the ticket goes to `Backlog` with `paused: true` and `needsOwner: false`, its
  attempts stay as they are, and its inbox items close as `dropped`. A later `decide` without `--backlog` on a
  dropped ticket releases it to `To Do` the same way. `changes` or `answer` on a ticket already in `QA` or
  `Done` files a follow-up ticket with his words and prints its id as `followUp`. An inbox id with no ticket
  just closes that item (as `dropped` with `--backlog`). `--note-file` is required for `changes` and `answer`.
  It is refused inside a pipeline run (`TEAM_PIPELINE_RUN=1`, which `scripts/team-run.ps1` sets).
- `decide <rules ticket id> answer --note-file <file> --drop-rule <ref>`: he drops one guideline rule. `<ref>` must
  stand in `inbox/feedback.json` `rules` for that ticket, else exit 1 and nothing is written. Writes a `decision` line
  with `dropRule` and adds the drop. It changes no status, closes no inbox item and files no follow-up ticket; that
  line is neither an answer to the ticket nor one to read rules from. Refused inside a pipeline run like every
  `decide`; not with `--backlog`.
- `inbox [--all]`: the open inbox items as JSON.
- `pause [--note-file <file>]` / `resume`: the global pause, kept in `control.json` (`{ paused, at, note }`);
  `check-pause` prints `PAUSED` and exits 3 while it is set. A ticket with `paused: true` is left out of
  `list-todo`.
- `find-cards --source-fp <fp> | --title <text> | --status <status> | --releasable`. `--releasable`: the
  `Backlog` tickets the owner agent may release by itself, oldest first: `paused` and `needsOwner` false,
  `attempts` 0, a title that starts with neither `[owner ·` nor `[declined]`, and no `decision`, `triage`, `fail`
  or `hold` line in the ticket's log.
- `comment <id> (<text> | --note-file <file>) [--by <who>]
  [--mention]` (`--by owner` is refused, exit 2; `owner-agent` and division names are fine. `--mention` also
  opens an inbox item of kind `failed`: it was the owner @-mention),
  `hold-card <id> (--note-file <file> | --reason <text>) [--kind held|direction]` (opens the inbox item in the
  same commit as the status change, after the hold log line). `set-props --needs-human` opens an inbox item,
  `--no-needs-human` closes it.
- Dropped with Notion and Slack: `release-card` (now `decide`), `list-awaiting-feedback`, `clear-slack-ts`,
  `setup`, `migrate`.
- Exit codes: 0 done, 1 store error or not found, 2 usage error, 3 paused, 4 refused (`claim`, `touch`, `sweep`: nothing
  was written).
- `attach <id> <file>`: copies a file into `tickets/<id>.files/`; `get-card` lists them as `files`, and
  `get-spec` copies them next to the brief (what the Notion `Attachments` property was). A ticket that must not
  exist without its file (a checker ticket and its findings.json) is filed with `create-card --attach` instead,
  one write: `scripts/check-core/lib/team-state.mjs` `boardClient().createCard` does that.

`node scripts/notify.mjs <command>` replaces `scripts/slack.mjs`. It needs no token and never fails a run:

- `needs-you <json file>`: an inbox item (a held ticket, a question). This is what reaches the owner.
- `fail <json file>`: a failure the triage could not resolve; an inbox item of kind `failed`.
- `run --division <d> --name <n> --status <s> --summary-file <file> [--record <json file>]`: a run record.
- `note --division <d> (<text> | --note-file <file>)`: goes into the division's current run record (its
  `notes` list); never reaches the owner.
- `report [--window morning|evening] [--inbox] [--now <iso>] [--no-git]`: prints the owner's overview as
  Markdown (what shipped, what ran, what is open in the inbox and how to answer each item). Without
  `--window` the slot is taken from config `report.at` (15 minutes' grace). `--inbox` prints only the open
  inbox lines (the end of a pipeline session). `--no-git` skips the `git log` of `origin/main`.
- `decisions [--division <d>|all] [--peek]`: prints inbox items the owner answered since the last call, then
  moves the division's cursor (`inbox/cursor.json`, `{ "<division>": ISO }`); `--peek` and `all` do not move it.
- Routine or not: a `needs-you` or `fail` item whose title (and why) matches a rule of config `notify.mute`,
  and not its `unless`, is recorded as a note instead of an inbox item.

An inbox item also carries `updatedAt`, and `answer.by`; extra fields the caller sends (`branch`, `commit`)
are kept. A run record also carries `notes: [{ at, text }]`.

Both read and write through one store, `scripts/lib/board-store.mjs`. It uses git plumbing against the
remote branch, not a checkout: a read fetches `team-state`, a write builds the commit from the fetched tip
(blobs, a temporary index, `commit-tree`) and pushes it. A rejected push is fetched and re-applied, the same
compare-and-swap as `scripts/check-core/lib/state-store.mjs`. No working tree is touched, and the first
write creates the branch. Any number of processes may write at once from one checkout and its worktrees (two
lanes and the orchestrator share one `.git`): the fetch reads the tip with `ls-remote` and writes no ref (no
`FETCH_HEAD`, no remote-tracking ref), so no process waits on a ref lock another holds, and the local ref
`refs/nba-checks/<branch>` is only moved best-effort. A push that reports an error but whose commit is the
remote head now counts as written, never re-applied (no doubled log line, no attempt counted twice). Environment: `TEAM_STATE_BRANCH` (default config `board.branch`, then `team-state`;
`main` and `dev` are refused), `TEAM_STATE_REMOTE` (default `origin`), `TEAM_STATE_TOKEN` (a token sent as
the auth header, for a runner whose remote has no write credentials). `TEAM_ATTACH_DIR` overrides where
`get-spec` copies attachments (default `.team/attachments/<id>/`). `BOARD_DIR=<directory>` uses a plain
directory instead, with no git: tests and dry runs.

## Pictures for the owner

The rule (owner, 2026-12-22): when an item asks him to judge something visible on the site, he sees it.

- Any hold, question or proposal about something visible under `src/` carries 1 to 4 pictures. A text change on the
  site is visual, the privacy, terms and credits pages included.
- One picture per changed item or flow step: panels at phone width 390 (viewport 390x844), before and after side by
  side in the same picture when both exist, a short title over each panel, a thin red box around what changed, the
  exact changed section scrolled into view. When only part of a paragraph, list item or table cell changed, the box goes
  around the changed words (`boxText`), never around the whole block. A new screen has the single "After" panel.
- A proposal with nothing built yet shows the current screen it would change.
- No picture can be made: the item states why.
- The board is public: test accounts and test data only, no admin page, no Search Console figures. Never picture
  the operator's name, address or email block (/privacy, /terms): scroll to another section, or state why there is
  no picture.
- Each picture is under 300 KB (300,000 bytes), png or jpg.
- Every image file of a ticket is deleted from the board when the ticket is Done. Git history keeps it, so the
  public-board limit applies to every picture.

**Manifest.** Every command below takes the same JSON list, 1 to 4 entries:
`[{ "file": "<path; a relative one starts at the manifest's directory>", "caption": "<one line>" }]`. Each file must be a real png or jpg, not a link, and inside that
directory (for the `needs-you` and `fail` JSON: inside the directory of the JSON file).

**Making a picture.** `node scripts/team/owner-shot.mjs <spec.json> --out <dir>` captures the section, draws the
titles and the box, keeps the file under the limit and writes the manifest `<dir>/images.json`. Spec, one entry per
changed item or flow step (at most 4):
`[{ name, caption, section, box, boxText?, before?: { url, section?, box?, boxText?, steps?, title? }, after: { url, section?, box?, boxText?, steps?, title? } }]`,
`boxText` is the exact changed words inside `box`: the red box goes around the lines they stand on (words that are not on
the before side get no box there; old wording goes in the before side's own `boxText`),
`title` replaces the panel title (a proposal's current screen is titled "Now"),
`steps` = `[{ click: selector } | { fill: selector, value }]`. "After" is a dev server in the worktree, "before" one
in the main checkout on `dev`, each on its own port (`next dev --webpack` in a worktree with linked
`node_modules`). It exits 1 when the section is missing, the "after" box or its `boxText` matches
nothing or is out of view, the `boxText` occurs twice in the box, an email address or the operator's address is in view, the page reads a deployed API, or
the picture cannot get under the limit; 2 when a URL is not `http` on this machine or its path holds `/admin`.

**Attaching.** Pictures need a ticket: they are stored in `tickets/<id>.files/`. File the ticket first.

- `node scripts/team/hold.mjs ... --images <manifest>` or `--no-image <reason file>`, with `--base <ref>` for the
  diff (default: the run's base commit, else `origin/dev`). A visual hold with neither exits 3 before anything is
  committed, pushed or written, and so does a base that does not resolve. A review hold is visual when its diff
  touches `src/` (tests and `.d.ts` files aside); a direction question (`--kind direction`) when the card is
  `frontend` or `fullstack`, or classify names the area `frontend`, `ui` or `games`.
- `board.mjs hold-card <id> ... --images <manifest>` or `--no-image-file <file>` (what `hold.mjs` calls): files and
  inbox item go in the same commit as the hold.
- The `needs-you` and `fail` JSON of `notify.mjs` take `images` (the manifest entries, with `ticket`) or `noImage`
  (the reason). A bad picture is a warning and the item still opens without it.

The inbox item then carries `images: [{ name, caption }]`, `noImage: "<reason>"` and `imagesSent: [name]`.

**Sending.** `notify.mjs report` copies each open item's pictures to `.team/attachments/<ticket>/` (or
`TEAM_ATTACH_DIR`) and prints under the item `Images (N, new):` with one path and caption per line,
`Images (N, already sent)`, or `No image: <reason>`; `--inbox` prints the count only. The `team-report` chat sends
the new ones to him and then runs `node scripts/notify.mjs images-sent <item id>...`; `report` itself writes nothing.

## How the owner is reached

- Two scheduled messages a day, for 07:30 and 17:30 Europe/Amsterdam, arrive in one standing chat
  ("Swish Quest reports", which has push access to this branch) and run the `team-report` skill: the
  overview, then the open inbox. The chat notifies his phone only when something needs him. He answers in that chat in his own words; the
  session records each answer with `board.mjs decide`.
- A pipeline run that holds a ticket ends its own session with the same inbox lines, so that session
  notifies him too.
- Anything he corrects about work a pipeline did is also written into `docs/team/OWNER_PROFILE.md` once he
  confirms the result (the `owner-feedback` skill), so the owner agent decides the same way next time.

## How the admin page reads it

`GET /api/admin/divisions/` (admin only) returns
`{ "fetchedAt": ISO, "stale": bool, "runs": <runs/index.json>, "tickets": <tickets/index.json>, "inbox": <inbox/index.json> }`,
read from `https://raw.githubusercontent.com/<owner>/<repo>/team-state/<path>` and cached for 5 minutes.
A file that cannot be read comes back as `null` with `stale: true`; the page says so instead of failing.
When an earlier good copy is cached, that copy is returned instead of `null` (still with `stale: true`).
`fetchedAt` is when the oldest file in the response was read from GitHub (now, when none could be read).
Configuration: `TEAM_STATE_REPO` (default `stefanroman22/nba-trivia-minigames`) and `TEAM_STATE_BRANCH`
(default `team-state`), both optional; see `docs/DEPLOYMENT.md`.
