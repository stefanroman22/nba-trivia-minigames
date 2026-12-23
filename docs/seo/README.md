# SEO agent

The SEO agent keeps swishquest.com indexed. Scripts measure: a deterministic audit of the live site (the IX checks,
GET/HEAD only), the Search Console pull and the per-URL ledger. The agent judges: it reads only their digests and
summaries and decides, for every failure or verdict that is not `PASS`, on a card, an owner action, a resubmit the run
does itself, or a reasoned wait. Cards carry code changes: the agent never edits `src/`, it files board tickets (`scripts/board.mjs`,
docs/team/BOARD.md) that the team pipeline builds, and clicks only the owner can do go to `docs/seo/owner-actions.md`.

Design: `docs/superpowers/specs/2026-10-25-seo-agent-design.md`. Catalogue: `scripts/seo/CHECKS.md`. The owner's study
the playbook follows: `docs/seo/indexing-guide.md`. Config: `scripts/seo/config.json`.

## Where things are

| Part | Where | Role |
|---|---|---|
| `seo` agent | `.claude/agents/seo.md` (model `fable`, effort high) | judges the audit digest and the Search Console data, decides, plans, writes cards and the owner list. Never edits `src/`. |
| `seo` skill | `.claude/skills/seo/SKILL.md` | hub: the areas (indexing now; queries, performance later), the state rules, token rules, which area skill to load. |
| `seo-indexing` skill | `.claude/skills/seo-indexing/SKILL.md` + `references/` | the 11-step playbook (one section per step: what, how, verify, Google likes / dislikes), the IX check catalogue, the card template, the owner-actions template. References are read per step, not whole. |
| `seo-research` skill | `.claude/skills/seo-research/SKILL.md` | the weekly SEO and GEO research, every run after the area skills: opportunities in the run's data, 3-5 comparable sites from `docs/marketing/competitors.md`, current guidance (Google Search Central first, with dates), brainstorm then check, survivors filed as `RS` findings. |
| scripts | `scripts/seo/` | measure and move data: audit, Search Console pull, ledger, IndexNow, board tickets (`board-push.mjs`), the run orchestrator, the one-time auth. Node 22, `node --test`, no new npm dependencies (fetch + OAuth token refresh by hand). |
| knowledge base | `docs/seo/` | `indexing-guide.md` (the owner's study, markdown), `owner-actions.md` (what only the owner can click, kept current by the run), `research.md` (what the research step already checked, with dates and verdicts; no query or number; committed by the run), `README.md` (how the system runs, like `docs/logic-check/README.md`). |
| state | branch `checks-state`, `seo/ledger.json` | the per-URL ledger, written through `check-core/lib/state-store.mjs`. |
| workflows | `.github/workflows/seo-audit.yml`, `seo-weekly.yml` | post-deploy audit on every push to `main`; the weekly run. |

## How it runs

| trigger | what | why |
|---|---|---|
| push to `main` (`seo-audit.yml`) | wait until the two Vercel commit statuses (`Vercel – nba-minigames`, `Vercel – backend`) are `success` (poll `gh api …/commits/<sha>/statuses`, 15 min, as the `ship` skill); `audit.mjs --baseline <store's last results>`; on exit 3 (regression) a **P0 ticket, Target `dev`** through `board-push.mjs --priority P0` (the pipeline lets only check tickets ship to `main`; an indexing regression is never a minutes-matter emergency because Google re-crawls over days, so the owner promotes dev as usual); the new results become the baseline on the store; one run record (division `seo`, name `seo-audit`): "The SEO check after the production deploy found nothing that broke.", or names the broken IX ids and the tickets filed. No agent, ~2 min, no tokens. | the only thing worth checking after every deploy is "did we break something that was fine"; Search Console moves on a scale of days. |
| Monday 06:00 Europe/Paris (`seo-weekly.yml`, crons `0 4 * * 1` and `0 5 * * 1`, the second skipped when the store says this week ran) | `scripts/seo/run.mjs`: full audit, Search Console pull, ledger, agent (the judgement, then the SEO and GEO research), tickets, IndexNow, the commit of `owner-actions.md` and `research.md`, the run record. ubuntu-latest, ~25 min (the agent's web research is most of it), `claude` through `CLAUDE_CODE_OAUTH_TOKEN` as `checks-weekly.yml` (preflight; without it, no judgement and the run record is `partial`). | Google's Search Console data is final with a 2–3 day lag; Monday morning gives the owner the week's list. |
| on demand | `/seo` (hub) or `/seo indexing` locally: the same `run.mjs` steps with `--board dry` unless asked, the agent in this session instead of `claude -p`; `node scripts/seo/audit.mjs --site http://localhost:5173` for a dev build. | look now. |

Both workflows are `workflow_dispatch`-able; their knobs are under "The two workflows" below. GitHub runs schedules
and `push: main` workflows only from `main`: both files are inert until dev is promoted (as `checks-weekly.yml`).

## Before dev

The audits above run after a deploy to `main`. The same rules are checked earlier, before work lands on `dev`, in three
layers (design `docs/superpowers/specs/2026-10-26-seo-dev-gate-design.md`). The files that trigger them are one list,
`scripts/seo/lib/seo-paths.mjs` (pages, layouts, sitemap, robots, manifest, share images, `site.ts`, `GameUtils.tsx`,
`JsonLd.tsx`, `MiniGame.tsx`, `scripts/seo/config.json`, `keyword-map.json`).

| layer | what | where it runs | blocks |
|---|---|---|---|
| 1. rules | `docs/constraints/SEO_CONSTRAINTS.md` (`SEO-1` … `SEO-9`, each naming the check that proves it) | quoted in the team brief when a plan file is an SEO path; read by humans | no |
| 2. static check | `npm run check:seo` (`scripts/check-seo.mjs`, part of `npm run lint`): the source only, no build | pipeline gate 1 (verify: `npm run lint` for frontend changes, `check:seo` alone for an SEO-only config change); `dev-ci` lint job | yes |
| 3. built-page check | `audit.mjs` (IX) and `onpage.mjs` (OP) against the locally served production build, judged as swishquest.com | pipeline gate 2 (QA, `scripts/team/lib/seo-gate.mjs`, before the browser starts); `dev-ci` job `seo-pages` (push and PR to `dev`) | IX failures only; OP results are warnings |

Commands, locally (a production build: `npm run build`, then `next start -p 5400`; without `--run-dir` the files go
to `<home>/seo/runs/<runId>/`, `seo-pages` passes `--run-dir seo-gate/audit` and `seo-gate/onpage`):

```
npm run check:seo
node scripts/seo/audit.mjs  --site http://localhost:5400 --as https://swishquest.com
node scripts/seo/onpage.mjs --site http://localhost:5400 --as https://swishquest.com
```

**`--as <origin>`.** A local build names `https://swishquest.com` in its canonicals, sitemap and `og:image`. With
`--as`, every URL on that origin is read on `--site` and compared modulo the origin, so nothing leaves the local
server. The `X-Robots-Tag` response header is not judged: `next.config.ts` sends `X-Robots-Tag: noindex` to every host
that is not swishquest.com (previews stay out of Google), so a local build always carries it; the digest lists it
under Coverage gaps, and the post-deploy audit judges the header on production. The page's `<meta name="robots">` is
still judged. On a local host IX-01 (robots.txt disallows everything off production) and the IX-02 `http`/`www`
variants are skipped as well.

**What blocks.** `check:seo` violations (`SEO-n <file>: …`) fail gate 1 and the lint job. IX failures fail gate 2,
one QA failure per id (`seo IX-nn: <evidence>`, up to three evidence lines), and fail `seo-pages` (a non-zero audit
exit; an exit 1 is run once more and fails only if the second run fails too). In QA a transient result (a request that failed after retries), an infra exit (2) or a timeout is a note, and
a diff touching no SEO path, or a build served by `next dev`, runs no audit. OP failures never block: QA lists them as
`seo warning OP-nn …` notes, `seo-pages` as warnings in the job summary. The QA verdict notes carry one line
`seo: IX pass|FAIL … · on-page <n> warning(s)`; `seo-pages` uploads `digest.md` and `onpage-summary.md` (7 days) and is
not a promotion prerequisite.

## The weekly run, step by step

`node scripts/seo/run.mjs [--dry-run] [--gsc on|off] [--board live|dry] [--record on|off] [--agents on|off]
[--agent-model fable] [--agent-timeout-sec 1800] [--holder <id>] [--state-branch checks-state] [--no-state]
[--areas indexing|indexing,onpage]` (header of `scripts/seo/run.mjs`). One run, in this order (step 3b only with
`--areas indexing,onpage`, see "Phase 2: on-page" below):

| # | step | writes | skipped when |
|---|---|---|---|
| 0 | lock `<home>/seo/run.lock`, then the SEO lease `seo/lease.json` on the store (90 min) | the lease | another live run (lock) or holder (lease): exit 0 |
| 1 | pull the store's ledger | `ledger-previous.json` | `--no-state`: the home's ledger only |
| 2 | full audit of the site with the previous run's baseline | `digest.md`, `results.json`, `baseline.json` | never |
| 3 | Search Console: inspections of the audited URLs, the sitemaps | `gsc.json`, `gsc-summary.md` (counts only); with `--areas indexing,onpage` also `gsc-analytics-pq.json` (page × query, private) and `gsc-analytics-genai.json` (scope generativeAi by page, private; a failed pull is `generative AI: failed (<first line>)` and does not fail the run) | `--gsc off`, or no Google credentials (then the owner action "Set up Search Console access" is filed) |
| 3b | on-page checks (`onpage.mjs`) in the run dir; with `--areas indexing,onpage` step 3 also pulls Search Analytics page × query | `onpage.json`, `onpage-summary.md` (per page `AI features: shown` or `not shown`, never a figure); `gsc-analytics-pq.json`, `gsc-analytics-genai.json` and `queries-summary.md` (private) | without `--areas indexing,onpage` (the default) |
| 4 | ledger merge (audit + inspections) | `ledger-summary.md` | never |
| 5 | the `seo` agent (`claude -p --model <agent-model>`, killed after `--agent-timeout-sec`): the judgement, then the weekly research (`seo-research`, on every run, never skipped by a "nothing to judge" gate) | `findings.json` (with `RS` research ideas), `REPORT.md` (with `## Research`), `docs/seo/owner-actions.md` and `docs/seo/research.md` (both copied into the run dir; the changed ones committed and pushed to `dev` in one commit; `research.md` not when it holds a run query or a `<n> impressions\|clicks` figure) | `--agents off` or a failed preflight: a placeholder `REPORT.md`, the run record is `partial` (judgement needed) |
| 6 | board tickets from `findings.json` (deduped by Source; a ticket that would hold Search Console query data is refused) → decisions into the ledger | tickets, comments | no `findings.json`; `--board dry` reads the board and writes nothing |
| 7 | IndexNow: until IndexNow accepts a ping, every sitemap URL; then only the URLs whose audit result changed | `indexnow.json` | no `indexNowKey`, or its key file not live |
| 8 | the history entry (`ok` or `failed`), push the store | `seo/ledger.json` on `checks-state` | `--dry-run` |
| 9 | the technical line to the log, the run record (division `seo`, name `seo-weekly`), release the lease; an owner-actions change also opens one inbox item | the record | `--dry-run` / `--record off` / `--board dry`: the line only |

`--dry-run` measures everything and keeps it on the machine: no lease or ledger push, no ticket, no ping, no commit,
no run record. A step that fails is named in the run record (status `partial`, `failed` when nothing was measured) and
the run goes on. In a normal week the record reads "The weekly SEO check looked at 40 pages (38 indexed by Google, 2
not) and found no problem …", with counts of pages, indexed, problems, tickets filed, owner actions and research ideas
proposed (`counts.ideas`; the technical line's `· ideas <n>`).

**The research step.** After the judgement, the agent loads `seo-research` and looks for ways to grow traffic from
search and from AI answers (GEO): opportunities in the run's data, what 3-5 sites of `docs/marketing/competitors.md`
do, and current guidance (Google Search Central first, every source with its date). Each idea that survives checking
is a finding with check `RS` (not an audit check: `scripts/seo/CHECKS.md` "RS: research ideas"), a `topic` slug and
`sources` (URL and date) or site `evidence`; its fingerprint family is `RS|<topic>`, one ticket per idea. `card` ideas
become P2 tickets, `owner` ideas (anything paid, or a sign-in only the owner has) go to `owner-actions.md`; "ideas
proposed" counts both. The rest are listed under `### Considered, not now` in `REPORT.md`, and every topic checked
lands in `docs/seo/research.md`, so the next week builds on it.

## Exit codes

| script | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| `run.mjs` | the run did its job (findings are not failures), or skipped (lock / lease) | an infra failure in a step | bad arguments | |
| `audit.mjs` | every check passed | a check failed | infra: site unreachable, bad arguments | a regression against the baseline |
| `onpage.mjs` | every OP check passed | an OP check failed | infra: sitemap unreachable, bad arguments, an unreadable `--analytics` file | |
| `ledger.mjs` | ok | a store or file error | bad arguments (also a `--run` without `results.json`) | |
| `board-push.mjs` | done (`--validate-only`: `findings: valid (<n>)`) | a finding failed, or no `findings.json` | `findings.json` invalid, bad arguments | |
| `indexnow.mjs` | pinged, skipped or dry | the ping failed or was refused | bad arguments | |

## How to read a run

The run dir is `<home>/seo/runs/<runId>/` (`<home>` = `%LOCALAPPDATA%\nba-ui-check` on the owner's PC, `.ui-check/` in
a checkout elsewhere, so `.ui-check/seo/runs/` on GitHub's runner); the log is `<home>/seo/logs/run-<ts>.log`. The
console's second line names both: `seo-run: run <runId> · site <site> · <runDir>`.

1. `REPORT.md`: start here. The agent's summary, what it decided for every non-pass and why, and `## Research`: the
   ideas filed this week with their sources, and what was considered but not filed.
2. `owner-actions.md` (or `docs/seo/owner-actions.md` in the repo): what only you can click.
3. `digest.md`: the audit's failing IX checks with evidence, `## Regressions`, `## Coverage gaps`.
4. `gsc-summary.md` and `ledger-summary.md`: counts by verdict and coverage state, the data ages, what changed since
   the previous inspection, the URLs with failing IX checks.
5. The log: every step's line, the agent's exit, push results. Search Analytics numbers are never in any of these;
   the agent never stores them except phase 2's private run-dir files `gsc-analytics-pq.json`/`gsc-analytics-genai.json`/`queries-summary.md`
   (the board is public: `board-push.mjs` refuses a ticket whose text holds one of the run's queries).

On GitHub: the job's artifact `seo-weekly-<run id>-<attempt>` holds the log, `digest.md`, `REPORT.md`,
`ledger-summary.md`, `owner-actions.md` and, with phase 2, `onpage-summary.md` (never `gsc.json`,
`gsc-analytics-pq.json`, `gsc-analytics-genai.json` or `queries-summary.md`: the repo is public);
`seo-audit-<run id>-<attempt>` holds `digest.md` and `results.json`, and the job summary shows the digest.

## The owner loop

1. Open `docs/seo/owner-actions.md` on `dev` (or the run artifact's copy, when the push was rejected). It lists "Do
   now" (e.g. "Request indexing" for a URL in Search Console, with the click path) and "Setup (once)".
2. Do the clicks.
3. Report each "Request indexing" click: `node scripts/seo/ledger.mjs requested <url>` (default note
   `URL Inspection → Request indexing`; `--note "…"` for another action). It pulls, appends to the URL's `requests[]`
   and pushes the store; the next run then waits 14 days before it asks for that URL again. In a Claude session, say
   you clicked and it runs the command for you.
4. Monday's run rewrites the file: done items disappear, new ones appear. Ticking boxes is only your own note.

## The two workflows

| | `seo-audit.yml` (post-deploy) | `seo-weekly.yml` (weekly) |
|---|---|---|
| triggers | `push` to `main`; `workflow_dispatch` | crons `0 4 * * 1` and `0 5 * * 1` (UTC; the second only a backup); `workflow_dispatch` |
| knobs (`workflow_dispatch`) | `site` (default `https://swishquest.com`), `record` `on`/`off`, `board` `live`/`dry` | `gsc` `on`/`off`, `board` `live`/`dry`, `record` `on`/`off`, `agents` `on`/`off`, `dry_run` (boolean), `agent_model` (default `fable`), `areas` `indexing`/`indexing,onpage` (default `indexing,onpage`, also what the schedule runs) |
| gate | waits for the two Vercel statuses of the pushed commit (30 s polls, 15 min); `failure`/`error` or a timeout → a `::warning::` and no audit | `ledger.mjs weekly-status --github-output` on a scheduled trigger: `done` (an `ok` run since Monday 00:00 Paris) or `busy` (another holder's lease) → skipped; a dispatch always runs |
| job | dev checkout (tooling), node 22, `npm ci`; `ledger.mjs baseline` → `audit.mjs --findings`; exit 3 → `board-push.mjs --priority P0 --regressions-only`; always `ledger.mjs record-audit`; the run record (also when the job broke early: `failed`); the ticket, the baseline and the run record only for the default `site` (a dispatch on another origin is an audit and its artifact alone); exit 2 fails the job | dev checkout, node 22, `npm ci`, the Claude Code preflight (`claude -p --model <agent_model>`; a failure means `--agents off`), `run.mjs --holder cloud-<run id> --agent-model <agent_model> …knobs` |
| secrets | none of its own; `CHECKS_STATE_TOKEN`, `TEAM_STATE_TOKEN` and `GH_TOKEN` = the job's `github.token` | `GOOGLE_SEO_CLIENT_ID`, `GOOGLE_SEO_CLIENT_SECRET`, `GOOGLE_SEO_REFRESH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `PSI_API_KEY` (optional, phase 2); `CHECKS_STATE_TOKEN` (also the board's token) = `github.token` |
| permissions | `contents: write` (the `checks-state` and `team-state` branches) | `contents: write` (`checks-state`, `team-state` and the owner-actions commit to `dev`) |
| artifact (14 days) | `digest.md`, `results.json` | the log, `digest.md`, `REPORT.md`, `ledger-summary.md`, `owner-actions.md`, `onpage-summary.md` (phase 2) |

**Inert until promoted.** GitHub runs `schedule` and `push: main` workflows only from the default branch's copy of the
file, so neither workflow does anything until the next dev → main promotion. The first live test after it: a
`workflow_dispatch` of each (Actions → the workflow → Run workflow, branch `main`); `seo-weekly` first with
`dry_run` on, then with the defaults.

The weekly run's owner-actions commit is a plain push to `dev` with the job's `github.token`. It is not force, and a
push made with that token starts no other workflow. If `dev` ever gets branch protection that rejects it, every week's
push fails: the run logs `owner actions: push rejected, file left in the run artifact` and carries on, and the file is
then only in the artifact.

## Phase 2: on-page

Phase 1 gets the pages indexed; phase 2 makes them rank and get clicked. `scripts/seo/onpage.mjs` measures, GET only,
the home page and every sitemap URL against the keyword map `scripts/seo/keyword-map.json`: the keyword map (title and
H1 carry the page's primary query), the title, the description, the headings, the unique content and a how-to-play
section, the internal links between games, the URL shape, the images and their alt text, the structured data
(BreadcrumbList, VideoGame), page experience (HTML size, PageSpeed Insights when there is a key) and, with Search
Analytics page × query data, per-page query flags (`low-ctr`, `striking`, `mismatch`). The checks are the OP table
in `scripts/seo/CHECKS.md` ("On-page (phase 2)"); the agent's rules for them are the `seo-onpage` skill.

- On its own: `node scripts/seo/onpage.mjs --site https://swishquest.com [--run-dir <dir>] [--analytics <gsc-analytics-pq.json>] [--genai <gsc-analytics-genai.json>] [--psi]`
  → `onpage.json`, `onpage-summary.md` (header `# seo-onpage: run … · <f> failing checks`, one `## FAIL OP-nn` per
  failing check, `## Coverage gaps`) and, with `--analytics`, `queries-summary.md`. Exit 0 all pass, 1 a check
  failed, 2 infra.
- In the weekly run: `node scripts/seo/run.mjs --areas indexing,onpage` (opt-in; the default `--areas indexing` is
  phase 1 exactly as before; `--areas onpage` alone is refused with exit 2: phase 2 runs on top of phase 1). The Search
  Console step then also pulls page × query (90 days) into `gsc-analytics-pq.json` and, with scope `generativeAi` by page only, into `gsc-analytics-genai.json` (whether a page is shown in AI Overviews or AI Mode; `onpage-summary.md` gets one `AI features: shown | not shown` line per page, no figure), the on-page step runs after it in
  the same run dir, the agent loads `seo`, `seo-indexing` and `seo-onpage`, and the technical line gets `· onpage fails <n>`
  (the failing OP checks that can be a ticket: never OP-07 or OP-11).
- On GitHub: `seo-weekly.yml` → Run workflow → `areas`: `indexing,onpage` is the default and what the schedule runs
  every week (owner decision D4, 2026-12-08); `indexing` alone is phase 1.
- Cards: an OP finding is a card like an IX one (Target `dev`, category `frontend`), one per OP check (fingerprint
  `OP-nn|onpage`, the URLs in the body), P1 for OP-01, OP-02 and OP-05, P2 for the others; an OP check failing again
  after its card was Done is ordinary work, never the P0 of an IX regression. OP-07 (URL, existing URLs are never renamed) and OP-11 (measurement) are never a card.
- **Privacy.** Query strings and Search Analytics numbers (clicks, impressions, CTR, positions) live only in
  `gsc-analytics-pq.json`, `gsc-analytics-genai.json` and `queries-summary.md` (first line `PRIVATE: …`) in the run dir. They never reach a ticket
  (the board is public; `board-push.mjs` refuses one that holds a query), the console, the log, the run record,
  `REPORT.md`, `owner-actions.md`, the store or ledger or the workflow artifact (`onpage-summary.md`, uploaded, holds counts, page evidence and per page whether it is shown in AI features, yes/no).
- `PSI_API_KEY` (optional; a free Google Cloud API key with the PageSpeed Insights API enabled, as a repo secret or a
  local env var): with it the on-page step passes `--psi` and OP-10 checks the mobile lab and field numbers of the
  home page and up to 3 game pages; without it, or on a 429/403, OP-10 checks the HTML size only and `onpage-summary.md`
  says so under Coverage gaps. The agent's env never gets the key.

## Owner setup

Once; it blocks the Search Console part, the audit works without it.

1. Google Cloud: a project, enable **Search Console API**, an OAuth client of type
   **Desktop app**, consent screen **published to Production** (a Testing app's refresh token dies after 7 days) with
   the owner as the only user.
2. `node scripts/seo/auth.mjs` locally, sign in as the Search Console owner account.
3. `gh secret set` the three Google secrets from the file it wrote, and keep
   `CLAUDE_CODE_OAUTH_TOKEN` as it is (the IndexNow key is committed config).
4. Later, optional: Bing Webmaster Tools API key (`BING_WEBMASTER_KEY`) for URL submission beyond IndexNow.

The run degrades on purpose: no Google secrets → `--gsc off` behaviour and an owner action "set up Search Console
access"; the IndexNow key file not live → IndexNow skipped. The key (`indexNowKey` in `scripts/seo/config.json`) is
public by protocol and committed with its key file `public/<indexNowKey>.txt`; the file goes live with the next
production deploy, and until then every run prints `indexnow: skipped (key file … not live)`.

## Search Console in a chat session (MCP)

`.mcp.json` starts the server `search-console` (`scripts/seo/gsc-mcp.mjs` → the open-source `mcp-search-console`, version
and dependency date pinned there; its code was read at that version: it calls Google only). It asks Google for the
read-only scope, so its add, delete and submit tools do not work. It gives a chat what the weekly run reads, plus period
comparison, drop diagnosis and the AI Overviews / AI Mode report. The weekly run does not use it.

- **Key:** a Google service account JSON key, added in Search Console → Settings → Users and permissions, saved as base64
  in the env var `GSC_CREDENTIALS` of the SEO cloud environment (docs/CREDENTIALS.md). A new session reads it.
- **No key** (every other session): the server starts and its tools answer "Authentication failed". That is expected.
- **Privacy:** what it returns is Search Console data. It stays in the chat: never in the repo, a ticket, a log or a web search.

## Troubleshooting

| symptom | cause | fix |
|---|---|---|
| `gsc: skipped (no Google credentials)`, owner action "Set up Search Console access" | the three `GOOGLE_SEO_*` secrets are not set (or, locally, `auth.mjs` was never run) | Owner setup above. The audit, ledger, cards and IndexNow work without them. |
| `gsc:` errors `429` (or `403`) on the inspections, some URLs not inspected | the URL Inspection quota (2,000 a day, 600 a minute per property; `inspectBudget` 200 per run): the client stops at the first 429/403 and the rest of the URLs get `budget` | nothing; the ledger keeps their last inspection and the next run inspects again. A 403 on the first inspection, week after week, instead means the signed-in account is not an owner/user of `sc-domain:swishquest.com`: re-run `auth.mjs` with the right account. A refresh token that stops working after 7 days means the consent screen is still in Testing: publish it to Production and re-run `auth.mjs`. |
| `seo-run: skipped, another run holds the SEO lease (seo/lease.json)`, or the gate says `seo-weekly busy` | another run (the cloud job, a PC run, a session) holds the lease; a killed run leaves it until its `until` (90 min after it started) | wait for the other run, or for the lease to expire; never delete `seo/lease.json` by hand while a run is live. A second local run on the same machine prints `seo-run already running (pid …)` (the lock file) and exits 0. |
| `indexnow: 403 key invalid` (or `indexnow: skipped (key file … not live)`) | the key file `https://swishquest.com/<indexNowKey>.txt` is missing, not deployed yet, or its body is not exactly the key | the file is `public/<indexNowKey>.txt` in the repo: promote dev so production serves it (or restore it, its body exactly the key); the ping resumes on the next run. |
| `owner actions: push rejected, file left in the run artifact` | the push to `dev` was refused: branch protection on `dev`, or `dev` moved again between the fast-forward and the push (a `dev` that moved during the run is fast-forwarded first) | read `owner-actions.md` from the run artifact this week; for good, allow the Actions token to push `dev` (or drop the protection rule). `the fast-forward to origin/dev failed` and `the tooling checkout is not at origin/dev` mean the same: nothing was committed. |
| a `partial` run record that says the judgement is missing | the agent did not run: `agents` off, the Claude preflight failed (`CLAUDE_CODE_OAUTH_TOKEN` expired), or the agent timed out | renew the token (`claude setup-token`, `gh secret set CLAUDE_CODE_OAUTH_TOKEN`), or judge the run in a session (`.claude/skills/seo/SKILL.md` §3). |
| the post-deploy job ends with `Vercel … SEO audit skipped` | a deploy of that commit failed, or did not finish within 15 min | fix the deploy; then run `seo-audit.yml` by hand (`workflow_dispatch`) once production is green. |
