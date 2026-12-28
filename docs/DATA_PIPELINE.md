# NBA Data Pipeline

How game data is gathered, stored, kept fresh, and served. One **central store**
in Supabase feeds every game (current and future); games never own their own data.

## The store (Supabase Postgres)

`backend/trivia/models.py` — one normalized schema, queried by all games:

| Table | Feeds | Notes |
|---|---|---|
| `Team` | Name→Logo | 30 franchises |
| `Player` | Wordle, All-Players | ~5,100 all-time, from the **live** roster endpoint (fresh after drafts/trades) |
| `PlayoffSeries` | Series-Winner | **full history 1946-47 → present** (912+ series) |
| `Mvp` | Guess-the-MVP | 1955-56 → present (from `utils/nba_mvps.csv`) |
| `StartingFiveGame` | Starting-Five | game + winning team's starters |
| `SyncRun` | — | audit log of every sync (dataset, status, rows, error) |

**Adding a new game later:** add a table (or query existing ones) and a view —
the store is the shared "big data" the brief asked for.

## How it's gathered — `manage.py sync_nba_data`

`backend/trivia/data_pipeline/sources.py` + the command. For each dataset it
**fetches → validates → upserts**, and is built to be autonomous and safe:

- **Retry/backoff** on every NBA-API call (`--timeout` per call).
- **Validation** before the DB is touched (shape, ranges, minimum counts).
- **Non-destructive upsert** — only valid rows are written, and writes are
  upserts, so a bad/partial/throttled fetch can never overwrite or wipe good
  data. Worst case: the previous good data stays. Every run logs a `SyncRun`.
- **Players** come from the live `CommonAllPlayers` endpoint (current rosters),
  not the stale bundled list.
- **Playoff series** are derived by grouping the playoff **game log** into
  team-vs-team matchups, which captures best-of-3/5/7 across every era.

The fetch needs the pipeline dependency set: `pip install -r
backend/requirements-pipeline.txt` (pandas + nba_api on top of `requirements.txt`; the web function
on Vercel installs only `requirements.txt`).

```bash
# Full historical backfill (one-time; playoffs back to 1946-47):
python manage.py sync_nba_data --full
# Routine refresh (what the schedule runs): players + last 2 seasons + teams + mvps
python manage.py sync_nba_data --max-games 20 --timeout 20
# Fill specific gap seasons (e.g. if some timed out):
python manage.py sync_nba_data --datasets playoff --season-list 1994-95,1995-96 --timeout 30
```

## ⚠️ Cloud runs go through the relay

`stats.nba.com` **blocks data-center IPs** (verified: GitHub Actions / Vercel /
Railway all time out). A direct fetch only works from a residential IP; anywhere
else the fetch goes through **`nba-relay`**, a Cloudflare Worker on Stefan's free
Cloudflare account (`infra/nba-relay/`, see its README). It forwards
`GET <base>/stats/<endpoint>?<query>` to `https://stats.nba.com/stats/<endpoint>?<query>`
and needs the header `X-Relay-Key`.

- **Switch:** `backend/trivia/data_pipeline/relay.py`. Every network fetch in
  `sources.py` calls `relay.configure()` first. With `NBA_RELAY_BASE` (the Worker URL,
  `https://nba-relay.stefanroman.workers.dev`) and `NBA_RELAY_KEY` both set, `nba_api`'s
  `NBAStatsHTTP` is pointed at `<base>/stats/{endpoint}` and sends the key; the log says
  `nba_api routed through relay <base>`. With neither set, nothing changes and the fetch
  goes straight to `stats.nba.com`. With only one set, the fetch raises `RuntimeError`
  naming the missing variable instead of trying a direct call that would hang.
- **`Host` caveat:** `nba_api` sends `Host: stats.nba.com`. Cloudflare routes by `Host` and
  answers 403 before the Worker runs, so `configure()` drops that header when the relay is on.
- **Where the secret lives:** the key is the Worker secret `RELAY_KEY` and the GitHub secret
  `NBA_RELAY_KEY` (same value); the URL is the repo variable `NBA_RELAY_BASE`. Never commit the
  key. Rotation steps are in `infra/nba-relay/README.md`.
- **Running a refresh from CI:** give the job both values as environment variables, then run
  the normal commands on a GitHub-hosted runner:

  ```yaml
  env:
    NBA_RELAY_BASE: ${{ vars.NBA_RELAY_BASE }}
    NBA_RELAY_KEY: ${{ secrets.NBA_RELAY_KEY }}
  # then: python manage.py sync_nba_data ... / generate_players_curated ...
  ```

  Locally, leave both unset to call `stats.nba.com` directly from a home connection, or set
  both to test the relay path.

## Cloud refresh (`data-refresh.yml`)

The monthly refresh as a GitHub Actions workflow, through the relay, so no PC is needed
(spec §4.13). Jobs: **sync** (`sync_nba_data --seasons 2 --max-games 20 --timeout 25 --journal`,
journaled as `FactoryRun` kind `refresh`; any dataset failure fails the run and the job) → **curated** (`generate_players_curated
--rewrite-all-players`, built with the workflow's own code; raw cache restored from this month's
workflow cache and also kept 7 days as the `nba-raw-cache` artifact) → **validate**
(`curated_validate.py`, parity included, also the workflow's own code) → **land** (the only job
that checks out `dev`; PR `Data refresh <date>` from `refresh-pr/<date>` to `dev` with
`players_curated.json` + `all-players.json`, merged at once; then `upload_dataset`, only once the
PR is merged — an unmerged PR skips the upload and posts to Slack) → **supply**
(`publish-game-data.yml` with `trigger=data-refresh`, from `main` only). A failure in curated or
validate posts one line to Slack `#agent-backend`; nothing is committed or uploaded before
validation passes, so the previous dataset stays.

- **Supply publishes every game** (no `games=`, the same as the PC task did): the sync refreshed the
  DB tables behind the pool games (playoff series, MVPs, starting five, teams, players) as well as
  the data the question games are built from, so all of them are rebuilt. Publishing uploads only
  what changed, and question games still go through maintenance (re-materialize and retire; no
  new questions are generated, and there is no Checker since 2026-10-30).
- **Triggers:** the 1st of each month 01:00 UTC; Run workflow (inputs `limit`, `full` for a
  `--full` backfill); a push to any `refresh/**` branch, so a change can be tried before promotion.
  **Warning:** a push to a `refresh/**` branch that is not `refresh/test-*` is a **FULL** run: it
  syncs the DB, merges the dataset PR into `dev` and uploads to Storage (only supply is skipped off
  `main`). Use `refresh/test-<something>` for a trial.
- **Smoke mode:** a push to `refresh/test-*` (25 players) or a dispatch with `limit` > 0. Sync takes
  one season and 5 games per season, curated writes the first N players to `build/` (artifact
  `refresh-dataset`), validation is reported only (not enforced), and a **draft** PR
  `[test] data refresh <date>` from `refresh-pr/<date>-test` is opened and never merged (close it).
  No `upload_dataset`, no supply.
- **Re-run:** "Re-run failed jobs" (or a new dispatch the same month) resumes the curated step from
  the cached profiles; a new month starts from an empty cache so every player is fetched fresh.

## How it's served (two paths, both fed by the store)

- **Single-player** reads static `/data/*.json` pools from the Vercel CDN (cheap,
  scales). `manage.py build_pools_from_db` regenerates those pools from the DB.
- **Multiplayer + direct API** hit the Django `/trivia/*` endpoints, which query
  Supabase live (always fresh). Each endpoint falls back to the bundled pool file
  if the DB is ever empty/unreachable, so players never get an error.

**Starting-Five is filtered on the way out** (`data_pipeline/starting_five.py`).
The board is a fixed 2-guard/2-forward/1-center layout, but the box-score feed
regularly reports three guards or no center — those lineups have no winning
assignment, so `playable_lineups()` drops them — and it spells some players
differently from the autocomplete list, so `canonical_lineup_names()` pulls
those to the `all-players` spelling. Both run in `build_pools_from_db`,
`refresh_game_data` and the `/trivia/starting-five/` view, so a re-synced feed
is re-cleaned automatically; the store keeps the raw rows either way.
Rows of the first import carry positions in a fixed order (F, F, G, G, C) that do not match the players;
`validate_pool` rejects them, and `manage.py starting_five_positions` (dry run by default) re-reads each of
those games from its box score.

**Series Winner leaves out the 1953-54 round robin** (`PlayoffSeries.round_robin()`: the loser lost another
series in the same postseason; the stored label is not reliable). Those four rows are meetings in a three-team
group, not series. The table keeps them; every pool and endpoint excludes them.

**Question index levels (`bands`).** A question game's index (`publish_game_data_v3`,
`trivia/data_pipeline/publish_v3.py`; also the `maintain_questions` snapshot) may carry an optional
`bands` map, `{qid: "easy" | "medium" | "hard"}`: the level a player can choose, the same key for
every game, so `items[n][1]` need not be read (in Career Path it is the pick weight). Tic-Tac-Toe
lists every board (unlabeled = `"hard"`) and, for one release, keeps the level in `item[1]` too, for
cached indexes and older clients. Other games list only questions that have a `QuestionLabel`; a game
with no level has no `bands` key. A level with no published question is never filled from another
level. The level is never written into a question file, so relabeling renames no question file.

## The schedule (autonomous)

**The monthly refresh runs in the cloud** (`data-refresh.yml`, above); the PC is not required for
any data refresh. The Windows task **"NBA Data Refresh"** was **disabled on 2026-10-16**
(`schtasks /Change /TN "NBA Data Refresh" /DISABLE`). It is kept, not deleted, as a manual
fallback: `schtasks /Change /TN "NBA Data Refresh" /ENABLE` turns it back on. What follows
describes that fallback.

Windows Task **"NBA Data Refresh"** runs `backend/scripts/refresh_nba_data.cmd`
monthly (1st, 04:00). It: sync → `upload_dataset` → `gh workflow run
publish-game-data.yml` (the "Publish game data" workflow builds the files from the DB,
runs the question maintenance for the four public question games, and uploads only what
changed to the data host; nothing is committed and the website is not redeployed).
`upload_dataset` now only feeds `maintain_questions` (the Supabase snapshot the hidden games
and the fallback read); the publish workflow reads the committed `players_curated.json`. `gh` must be logged in as `stefanroman22`; if it is missing or
logged out the script logs an ERROR line and exits non-zero. (A `.ps1`
equivalent exists too, but the task uses the `.cmd` — more reliable under Task
Scheduler. Verified end-to-end on 2026-06-22.)

`DATABASE_URL` is read from the gitignored `backend/.env` (no secret in the repo).

```powershell
# Run it on demand:
backend\scripts\refresh_nba_data.cmd
# Inspect / change / remove the schedule:
schtasks /Query  /TN "NBA Data Refresh" /V /FO LIST
schtasks /Change /TN "NBA Data Refresh" /SC WEEKLY /D MON     # e.g. weekly instead
schtasks /Delete /TN "NBA Data Refresh" /F
```

## Monitoring

- Actions → **Data refresh** — the run summary, the run record of the `data` division (admin page →
  Divisions) and, on a curated/validate/land failure, an inbox item for the owner; the `FactoryRun`
  (kind `refresh`) journal.
- `SyncRun` table — one row per dataset per run (status/rows/error).
- `backend/scripts/last_refresh.log` — transcript of the latest run of the PC fallback only.

## Cloudflare R2 (second data-host target)

The old `publish_game_data` command (whole pools to R2 under `v/<version>/`) was removed in
phase 6 of `docs/team/designs/2026-10-02-independent-game-data-publishing.md`: it was never
used. R2 is now a **target** of the manifest-v3 publisher instead: the same deploy folder
`publish_game_data_v3` writes (`_headers.json` carries the per-object cache headers and the
bucket CORS block) is uploaded by the `target: r2` branch of `publish-game-data.yml`, which is
not wired yet. Moving to R2 is an owner decision (Cloudflare account, custom domain; see the
design's hosting table).

## Authoring seed content — quality guidelines

- Source of truth: every player named in a seed must resolve to a `players_curated.json` row by exact
  `full_name` or a listed alias (accent-folded); write the curated spelling (`Nikola Jokić`), never a
  nickname. Team-seasons resolve against `trivia/data/playoff.json`; franchise names against
  `trivia/data/name-logo.json`.
- Only author claims the data can prove: criteria from the shared vocabulary (team/award/country/
  draft/college/stat/era), draft years, birthplaces, colleges, rings + stints for "YYYY <Team>
  champions", award years for "<decade> <award>" groups. No records ("72-10"), no scoring titles, no
  dunk contests, no "greatest" lists unless the group is an explicit opinion prompt.
- Depth floors: tictactoe and nba-grid need at least 3 playable solvers per cell (validator enforces 1
  and 3 respectively — author to 3), bingo at least 4 dealable (fame <= 3) per cell, heatmap at least 2
  per closed neighbourhood (generator + validator), fan-favorites at least 6 answers from a computed
  candidate list.
- Variety over volume: a new board must differ from every existing board in at least 3 of 6 criteria
  (grid/tictactoe) or share at most 10 of 16 cells (bingo); spread franchises, decades and criterion
  types; never reuse a four-member group; one label kind per group on connections boards.
- Seeds are append-only with sequential qids (`ttt-NNN`, `grid-NNN`, `bingo-NNN`, `cn-NNN`,
  `www-NNN`, `ff-NNN`, `hm-board-N`); published pools come only from `build_pools_from_db`; bump the
  count pin in the game's test in the same change.
- Run the game's validator (table in `docs/team/designs/2026-09-30-expand-question-pools.md`
  "Interfaces") before rebuilding; reject and regenerate on any problem line.
- Known limits recorded 2026-09-30: connections' validator skips tiles it cannot resolve (fold-aware
  index + unknown-tile failure is a follow-up); wordle draws only from known players (fame band 3 or better,
  about 128 surnames, `trivia/wordle_daily.py`); who-are-ya / imposter / contexto grow only by re-tiering players to
  fame tier 1-2 in the generated dataset; contexto's 99 secrets vs `NO_REPEAT_DAYS = 365` will exhaust
  ~99 days after the first run.

## Tic-Tac-Toe difficulty boards (`manage.py tictactoe_difficulty`)

`backend/trivia/management/commands/tictactoe_difficulty.py` (rules in
`trivia/questions/games/tictactoe_difficulty.py`, design
`docs/superpowers/specs/2026-10-25-tictactoe-difficulty-design.md`) labels the active boards easy / medium / hard by
the owner's rules (`--label-rules`; a `QuestionLabel` with `source = owner` is never touched, and only active boards
are relabeled) and generates new boards per band (`--generate-easy|medium|hard N`), stored as `Question` rows with
`created_by "<band>-rules"`, a rule label, and `--status pending` (the default; pass `--status active` for boards
that should go live — the Checker that reviewed pending boards was removed on 2026-10-30, and new boards now come
through the question writer, `.claude/skills/nba-question-writer`). `--dry-run` writes nothing and prints what it
would make.

**Production run (once, after the promotion that brings the command to `main`).** The boards made on 2026-10-26
live only in the owner's local sqlite; production gets its own, made against the production database from
`ops-manage.yml` (the only command there that takes dispatch `args`; the input is limited to letters, digits,
`_=.,:-` and spaces and is refused for every other command). Run it AFTER the promotion and AFTER `db-migrate.yml`
has applied trivia 0016–0019 (`question_label`, `question_label_source`, the two correction seeds):

```bash
# optional but recommended first: the same generate line with --dry-run (writes nothing, prints the counts)
gh workflow run ops-manage.yml -f command=tictactoe_difficulty -f args="--generate-easy 1200 --generate-medium 1200 --generate-hard 220 --status pending --seed 2026 --dry-run"
# (a) generate the boards as pending
gh workflow run ops-manage.yml -f command=tictactoe_difficulty -f args="--generate-easy 1200 --generate-medium 1200 --generate-hard 220 --status pending --seed 2026"
# (b) label the existing active boards by the rules (owner labels kept)
gh workflow run ops-manage.yml -f command=tictactoe_difficulty -f args="--label-rules"
```

History: this production run was done on 2026-10-27; the Question Checker drained the pending boards on
2026-10-29/30 and the owner put the last 278 live unchecked on 2026-10-30 (2,898 live boards, 0 pending).

The counts come from the 2026-10-26 local run (1,200 easy, 1,200 medium, 600 hard, where 600 hard = the existing
hard boards + 220 generated). Each run prints what it made (`generate-<band>: N <band> board(s) as pending · M
skipped`, `label-rules: hard … · owner labels kept …`); read it with `gh run view <id> --log`. Run (a) once: a second
run adds another N boards per band (it never duplicates an existing board, so it does not stop at the count).

## Superseded command (do not use)

`manage.py refresh_game_data` and `backend/scripts/refresh_game_data.ps1` predate `sync_nba_data` /
`build_pools_from_db` and are **not** what the scheduled task runs (see `refresh_nba_data.cmd`/`.ps1`
above). Left in the codebase but undocumented elsewhere; use `sync_nba_data` for anything new.
