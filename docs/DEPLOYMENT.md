# Deployment & Scaling Runbook

This is the single checklist to take the app from "works locally" to "scales to lots of
users." Everything below is **optional and incremental** — the app runs today with none of
it (sqlite, in-memory cache, static `/data/` pools, single multiplayer instance). Each step
"lights up" a piece of the scalable architecture by adding an account + a few env vars.

Design background: `docs/superpowers/specs/2026-06-21-nba-data-architecture-design.md`.

## Current live state

| Piece | Status | Where |
|---|---|---|
| Django API (auth, leaderboard, game data) | **LIVE** | Vercel serverless — `https://backend-kappa-one-42.vercel.app` |
| User database | **LIVE** | Supabase Postgres (migrated; signup/login/leaderboard verified) |
| Frontend + game content | **LIVE** | Vercel CDN (`/data/` pools) |
| Multiplayer ("Play Online") | **LIVE** since 2026-10-09 | Railway project `nba-multiplayer`, Hobby plan, EU West (Amsterdam), 1 replica — `https://nba-multiplayer-production.up.railway.app` |

**Supabase connection (important):** the project's *direct* host `db.<ref>.supabase.co` is
**IPv6-only and unreachable from Vercel (IPv4)**. You must use the **transaction pooler** (port
`6543`, not the session pooler's `5432` — see `settings.py`'s `conn_max_age=0` /
`DISABLE_SERVER_SIDE_CURSORS` comments for why):
```
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-1-eu-central-1.pooler.supabase.com:6543/postgres
```
(region `eu-central-1`, `aws-1` prefix, user `postgres.<ref>` — the `.` suffix is how Supavisor
identifies the tenant; without it you get `ENOIDENTIFIER`). Copy it from the Supabase dashboard's
**Connect → Direct → Transaction pooler**, and percent-encode special characters in the password.
This URL is set on the backend Vercel project; `vercel.json`'s `buildCommand` runs `migrate` on
each deploy — so **a database outage fails the build**, and no backend deploy can ship while the
DB is unreachable.

**Reading Supavisor's error codes** (they name the fault precisely, so don't guess):

| Code | Means |
|---|---|
| `ENOIDENTIFIER` | user is missing the `.{project-ref}` suffix |
| `ENOTFOUND` | tenant/project ref doesn't exist |
| `password authentication failed` | right tenant, wrong password |
| `EAUTHQUERY` | pooler can't resolve the role or reach the tenant's database |

**Multiplayer note:** Vercel serverless functions are short-lived and can't hold the persistent
WebSocket connections / in-memory room state Socket.IO needs, so the multiplayer server in
`multiplayer_server/` must run on a small always-on Node host (Railway/Render/Fly). Once deployed,
set `VITE_SOCKET_URL` on the frontend (+ `API_BASE_URL`/`CORS_ORIGINS` on the host) and redeploy.

## The two lanes (why this scales)

- **Game content** — tiny (<1 MB), identical for everyone, changes weekly. Built off-cloud,
  served as static JSON. Scales to millions for ~$0.
- **User data** — accounts, points, leaderboard; per-user, changes constantly. The only part
  that needs a server + database + cache.

## Services

| Service | Runs on | Repo location |
|---|---|---|
| Frontend + game content | **Vercel** (serves the app *and* the game-data JSON at `/data/` from its CDN) | repo root `src/` |
| Django API | **Vercel** (serverless, Django auto-detected) | `backend/` |
| Photo moderation | **Vercel** (separate Python project `nba-minigames-moderation`, called server-to-server by Django) | `moderation_service/` |
| Multiplayer (Socket.IO) | small always-on Node host (Railway/Render/Fly — **not** Vercel) | `multiplayer_server/` |
| Data refresh | **GitHub Actions** (`data-refresh.yml`, monthly, through the `nba-relay` Cloudflare Worker) | `backend/` management commands |

> The NBA blocks data-center IPs, so the refresh reaches it through the free `nba-relay`
> Worker (`infra/nba-relay`). No PC is needed; the cloud serves pre-built data.

### How each service ships

| Service | Trigger | Notes |
|---|---|---|
| Frontend | push to `main` → production; push to `dev` → dev alias | Vercel git integration; `vercel.json` selects the Next.js preset |
| Django API | push to `main` → production; push to `dev` → the test site's backend (project `backend-test`) and a throwaway preview | Vercel git integration with Root Directory `backend` (verified 2026-10-15: deploys in lockstep with the frontend on every push, alias `backend-git-main-…`, runs as a PR check) |
| Multiplayer | push to `main` that changes `multiplayer_server/` → production, after the frontend (`.github/workflows/relay-deploy.yml`, since 2026-10-25); by hand: `cd multiplayer_server && railway up`, or run the workflow | Railway, not git-connected: the workflow runs `railway up` with the project token secret `RAILWAY_TOKEN`; env vars set with `railway variable set` |

So a push to `main` — the manual dev→main promotion, or a checker hotfix shipped with `Target = main` —
deploys the frontend AND the backend to production. A push to `main` that changes `multiplayer_server/**` deploys the relay through `relay-deploy.yml`, except a push made with `GITHUB_TOKEN` (the dev-ci promotion): after a promotion, dispatch it by hand (`gh workflow run relay-deploy.yml --ref main`).

### Which branches create Vercel deployments (2026-12-28)

The Hobby plan allows 100 deployments a day for the whole account, all projects together
([limits](https://vercel.com/docs/limits)). Four projects are connected to this repository, so an unfiltered push costs
four. Each `vercel.json` therefore names the branches that deploy (`git.deploymentEnabled`):

| Project | Config file | Deploys on | A push to any other branch |
|---|---|---|---|
| `nba-minigames` | `vercel.json` | `main`, `dev` | nothing is created |
| `backend` | `backend/vercel.json` | `main`, `dev` | nothing is created |
| `backend-test` | `backend/vercel.json` (same file, same root directory) | `main`, `dev`; its Ignored Build Step then cancels `main` | nothing is created |
| `relay-test` | `multiplayer_server/vercel.json` | `dev` | nothing is created |

So a push to `dev` costs 4 deployments, a push to `main` 3 (one of them cancelled), and a working branch 0.

- **Why not the Ignored Build Step alone.** It cancels the build, but the deployment is already created and counts:
  "Canceled builds are counted as full deployments" ([Vercel docs](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)).
  Measured 2026-12-19 to 12-28: 295 of 428 deployments were working branches "Canceled by Ignored Build Step", and Vercel
  refused deployments on 12-23 and 12-27 ("Deployment rate limited"), each time after about 110 in 24 hours.
- **The pattern.** Keys are [minimatch](https://github.com/isaacs/minimatch) patterns. `**` matches every branch name,
  slashes included (`*` does not match `claude/x`); a branch that matches several rules deploys when one of them is `true`
  ([Vercel docs](https://vercel.com/docs/project-configuration/git-configuration)).
- **Vercel reads the file from the pushed commit.** A branch cut before this change keeps costing four deployments a push
  until it merges `dev`. A hotfix branch is cut from `main`, so the rule works there once it has been promoted.
- **A branch switched off by mistake fails silently**: no deployment and no error. After any change to a `git` block, the
  next `dev` commit must show all four `Vercel – …` statuses, and the next `main` commit `nba-minigames` and `backend`:
  `gh api repos/stefanroman22/nba-trivia-minigames/commits/dev/statuses --jq '.[] | select(.context | startswith("Vercel")) | [.context, .state, .description] | @tsv'`
- **To look at a working branch**, run it locally. No workflow or script uses a preview of one, and the state branches
  switch deployments off in their own commits (`docs/team/BOARD.md`).
- **What still adds up:** pushes to `dev`. 25 of them in 24 hours use the whole day. The team pipeline ships each card
  with its own push (37 on 2026-12-23).

**What a push to `dev` runs:** lint, the secret scan and the Vercel builds. No SEO, UI, Logic or test-site check:
the owner looks at it on the test site first (owner, 2026-12-27).

**What a promotion goes through** (`gh workflow run dev-ci.yml --ref dev`, on the owner's word): lint, gitleaks and the SEO page check → the
promotion PR → the security gate (may auto-fix `dev`) → a stop when anything under `src/` or `public/` changed since the start →
the **release gate** on exactly the commit that was scanned → the push to `main`. The release gate is the checks side by side
(`docs/testers/PARALLEL_CHECKS.md`) for what changed since the live version (`docs/testers/RELEASE_SELECTION.md`), plus the test
players on the test site. How it decides: docs/testers/README.md "Release gate". Anything but a full pass leaves `main` as it is
and opens one inbox item. When `main` holds a change `dev` lacks (a hotfix not merged back), the promotion stops as well,
because the merge would not be what was tested: merge `main` into `dev` and promote again.

- **Skip, emergencies only.** The owner can dispatch with `skip_functional_gate` = true and a `skip_reason` (at least 10
  characters, written to the public run record). Refused for anyone else, for an automatic promotion, and when the
  run record cannot be read back from the board.
- **Owner action, once: make it a rule.** GitHub → Settings → Rules → the ruleset on `main` → required status checks → add
  `release-gate/functional` next to `security/pr-scan`, after the first promotion that carries the gate. Until then only
  the promotion is stopped by code: the hotfix flows wait for the status by procedure, and a push or merge made by hand is
  not stopped. With the rule on, a promotion with the skip also needs the ruleset's bypass.
- **What it cannot see:** production's settings and Postgres, real Google sign-in, the relay as deployed (the live probes
  look at those after the deploy, read-only), game data published without a commit, and a Vercel rollback. A PR is tested at its head
  commit, not merged with a `main` that moved since, and a commit is tested with its own copy of the checks.

A manual CLI deploy uploads the **local working tree**, not a commit — such deployments show
`gitDirty: 1` and can silently pin production to code matching no branch. Production once ran a
weeks-old commit this way while `dev` moved on.

**Keep the backend's Root Directory at `backend` — read before changing it or reconnecting.** The
git connection is only safe while the Vercel project's **Root Directory** is set to `backend`. Without that, Vercel
builds from the repo root, applies the root `.vercelignore` (which exists to strip `backend/`
from the *frontend* build), deletes every Django source file, and builds the Next.js frontend
instead — then promotes that onto `backend-kappa-one-42.vercel.app`. **The build succeeds**, so
nothing fails loudly; the API just starts returning HTML. This happened on 2026-08-29.

Verify the Root Directory takes effect before trusting production to it:

1. Set Root Directory to `backend` (Settings → Build and Deployment) and save.
2. `cd backend && vercel git connect https://github.com/stefanroman22/nba-trivia-minigames`
3. Push a throwaway branch (not `main`, which deploys to production). Any other branch produces a
   preview build only; dev→main promotion is manual (`gh workflow run dev-ci.yml`), never automatic.
4. Read that build's log. It must clone and run `pip`/`manage.py migrate`. If it says
   `Removed N ignored files` listing `/backend/...`, or installs npm packages, the Root
   Directory is not applied — `vercel git disconnect` immediately.
5. Only then push `dev` and promote to `main` as usual.

Preview URLs are SSO-protected, so verify from the **build log**, not by curling the preview.

**`vercel rollback` pins the production domain.** After a rollback, later git deploys build,
go READY, and never serve traffic — the alias keeps pointing at the rolled-back deployment, with
no warning. `latestDeployment` in the API shows the new one, so it looks shipped. Health checks
can't tell you either: the pinned deployment is also healthy Django. Confirm what is actually
serving with

```bash
vercel inspect backend-kappa-one-42.vercel.app   # prints the serving deployment id
```

and clear the pin with `vercel promote <deployment-url>`. On 2026-08-29 this silently held
production on a two-hour-old build across several "successful" deploys.

**After promoting the progression backend to prod, recount once.** Dev and prod share one database,
so the old `main` backend keeps logging plays during the window after the dev backend migrates
(`users` 0013), and those plays never count as active days. Once the new backend serves prod, run
`python manage.py recount_progression` once (from `backend/`, against the production `DATABASE_URL`)
so they count. It is safe to re-run: it recounts active days, rank and Founding Member from the
`GameSession` history and never shortens a running streak (`users/progression_recount.py`).

## One-time accounts (create as you need each phase)

1. **GitHub** — already done (repo pushed).
2. **Vercel** (Phase 2 — hosts the frontend, which also serves the game-data JSON from its CDN;
   the data ships with the build, so **no separate object store is needed**). Cloudflare R2 stays
   an optional alternative for a dedicated data domain — see the R2 note under "Home machine".
3. **Supabase Postgres** (Phase 4 — user DB).
4. **Upstash Redis** (Phase 5 — leaderboard + multiplayer scaling).

## Environment variables by service

### Django API (Vercel) — see `backend/.env.example`
```
DJANGO_SECRET_KEY=<long random secret>
DJANGO_DEBUG=False
DJANGO_ALLOWED_HOSTS=<your-backend>.vercel.app         # *.vercel.app + VERCEL_URL are auto-trusted
CORS_ALLOWED_ORIGINS=https://<extra-origin>              # ADDITIVE — merged onto settings.FRONTEND_ORIGINS, never replaces it. Leave unset unless adding a domain.
CSRF_TRUSTED_ORIGINS=https://<extra-origin>              # same; *.vercel.app is auto-trusted for CSRF regardless
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-1-eu-central-1.pooler.supabase.com:6543/postgres   # MUST be the Supabase POOLER (transaction, 6543), not the IPv6 direct host (unset -> sqlite)
REDIS_URL=rediss://...                                       # Upstash (see "Redis (Upstash) — setup" below). Unset -> Postgres leaderboard AND DatabaseCache for rate limiting + friends cache
CLIENT_ID=...            # Google OAuth (existing)
CLIENT_SECRET=...
IMAGE_MODERATION_URL=https://<moderation-project>.vercel.app/api/classify   # photo moderation, see "Moderation service" below; unset in production = uploads answer 503
MODERATION_SHARED_SECRET=<same random value as the moderation project>
# optional: MODERATION_REQUIRED (default true when DATABASE_URL is set), PHOTO_BLOCK_THRESHOLD (0.85), PHOTO_REVIEW_THRESHOLD (0.50)
# optional: TEAM_STATE_REPO (default stefanroman22/nba-trivia-minigames) and TEAM_STATE_BRANCH (default team-state) — where
#   GET /api/admin/divisions/ reads the automated divisions' state (public branch, docs/team/BOARD.md). Leave unset.
# optional: SOCIAL_STORAGE_URL (https://<ref>.supabase.co), SOCIAL_STORAGE_KEY (secret) and SOCIAL_STORAGE_BUCKET (default social-media):
#   the PRIVATE bucket with the videos of the admin panel's Social tab. Unset = no videos there, the rest of the tab works.
# optional: BUFFER_API_KEY (secret): scheduled social posts and their numbers. Production only: the test site must not post. Unset = posting by hand.
```
The `SUPABASE_S3_*` / `SUPABASE_STORAGE_BUCKET` / `QUESTIONS_PUBLIC_BASE` set (see `backend/.env.example`) is for the old questions pipeline only (`maintain_questions`, `upload_dataset`: hidden games + the fallback snapshot) — not needed on Vercel, nor by `publish_game_data_v3`.
`DATA_PUBLIC_BASE` (the static game-data host's public URL) is read only by `manage.py publish_game_data_v3`, which runs in the manual `publish-game-data.yml` workflow (repo variable `vars.DATA_PUBLIC_BASE`) — not needed on Vercel either.

### Multiplayer server (Railway)
```
NODE_ENV=production                                  # REQUIRED: the server refuses to start without CORS_ORIGINS
API_BASE_URL=https://backend-kappa-one-42.vercel.app    # REQUIRED in prod (else it tries localhost). NO /api suffix: the relay calls <base>/api/me/ (login check) and <base>/trivia/...
CORS_ORIGINS=https://swishquest.com,https://www.swishquest.com,https://nba-minigames-git-dev-stefanromanpers-5412s-projects.vercel.app   # deployed site origins ONLY — never localhost, that is what keeps local dev off this server
DATA_PUBLIC_BASE=https://nba-minigames-data.vercel.app   # game-data host: pool games + published question games (unset = backend endpoints / questions store)
QUESTIONS_PUBLIC_BASE=https://<project-ref>.supabase.co/storage/v1/object/public/<bucket>   # questions store: hidden games + fallback for the question games
REDIS_URL=rediss://...                               # optional: enables the Socket.IO adapter
MULTIPLAYER_SHARED_SECRET=<same random value as Django's>  # 1v1 points, and the name check of guests; unset = no points, and guest names share the public check's limit
GUEST_PLAY=off                                       # optional: stops play without an account at once (the site then shows "Log in to play online")
STANDIN=off                                          # optional: no bot (Guest9917) when nobody is waiting; the search then runs 30 s
STANDIN_WAIT_MS=1000                                 # optional: how long a search waits for a person before the bot sits down
LEVEL_PICK_MS=5000                                   # optional: how long the level can change before a round starts
SERIES_HOLD_MS=11000                                 # optional: result and standings between two games of a series
GUEST_LIVE_PER_ADDRESS=60                            # optional: guests online at the same time from one network address (60 is the default)
PORT=4000
```
Deploy order for guest play, the bot, random games and series: Django and the site first (a promotion), then the relay. The site works with the older relay: it
answers a guest with `invalid_token`, and the card falls back to the log-in button.

### Frontend build (Vercel project env)
```
VITE_BACKEND_URL=https://backend-kappa-one-42.vercel.app/api
VITE_SOCKET_URL=https://nba-multiplayer-production.up.railway.app   # set in .env.production
# VITE_DATA_BASE is optional — defaults to /data (the build bundles the pools there).
# Set it only to serve pools from an external CDN/domain instead.
# NEXT_PUBLIC_SITE_URL is optional and for local QA only — canonical/OG/sitemap/robots/llms.txt URLs default to https://swishquest.com (src/configurations/site.ts).
# Ads (src/configurations/ads.ts) — both UNSET in every environment until the owner sets the ads launch day:
# NEXT_PUBLIC_ADS_ENABLED=true            # only "true" switches on the AdSense tag (non-personalised for everyone) and the footer "Privacy and cookie settings" button; unset/anything else = off
# NEXT_PUBLIC_ADSENSE_PUB_ID=ca-pub-...   # publisher id: unset = /ads.txt is 404 and no google-adsense-account meta; the AdSense tag also needs it
# NEXT_PUBLIC_ADSENSE_SLOT_LANDING=...    # ad unit id of the home page slot (components/ads/AdSlot.tsx); unset = the slot reserves its space but asks for no ad
# NEXT_PUBLIC_ADSENSE_SLOT_GAME=...       # ad unit id of the game page slot; same rule
# Page views (src/app/layout.tsx) — UNSET until the owner switches it on (docs/marketing/README.md "Owner to-dos"):
# NEXT_PUBLIC_VERCEL_ANALYTICS=1          # only "1" mounts Vercel Web Analytics (cookieless page views); unset/anything else = off
```
Both ads variables are read at build time (the footer and `<head>` are final on the server), so changing them needs a
redeploy. Keep them unset in production until launch: the Privacy Policy describes ads as "not live yet" (docs/legal/OPEN_ITEMS.md "Before ads go live").
`NEXT_PUBLIC_VERCEL_ANALYTICS` is also read at build time, so setting or removing it takes effect only after a redeploy.
Set it only after a home-page notice about page views has been up for 14 days (docs/legal/OPEN_ITEMS.md A3) and Web Analytics is enabled on the frontend project.
It is free on the Hobby plan, which pauses collection at its monthly cap instead of charging; a paid plan or add-on is an
owner money decision.
The `VITE_*` names predate the Next.js migration and are kept on purpose: `next.config.ts`
inlines these three into the browser bundle (Next only exposes `NEXT_PUBLIC_*` by itself).

### Home machine (data refresh) — see [DATA_PIPELINE.md](DATA_PIPELINE.md)
No env vars needed for the default Vercel path — the data ships with the frontend build.
R2 env vars (optional CDN alternative) are documented there, not repeated here.

## Redis (Upstash) — setup

**Provider decision (2026-09-30, `docs/team/designs/2026-09-30-redis-friends-cache.md`):**
Upstash Redis. Free tier, TLS `rediss://` endpoint that Django's built-in `RedisCache` +
`redis-py` speak with no extra package, per-lambda connections that need no pooler, and the
same instance serves the leaderboard ZSET (`users/leaderboard.py`), the friends cache
(`users/friends_cache.py`) and the multiplayer Socket.IO adapter. Its REST API is **not** used —
Django's cache framework has no REST backend. Alternatives: Redis Cloud free tier (30 MB, no
Vercel integration), "Vercel KV" (is Upstash via the Marketplace), Railway/Render (usage-billed).

**Steps (owner only — creating the account is a money decision even on the free tier):**
1. Sign up at upstash.com (GitHub login is fine) — or, from the Vercel dashboard, *Storage →
   Create → Upstash Redis* (Marketplace). Either way pick the **Free** plan; no card should be
   requested — if it is, stop.
2. Create a database: type **Regional** (not Global — Global replicates and costs more per
   command, verify on signup), region **eu-central-1 / Frankfurt** to sit next to the backend
   (`backend/vercel.json` `regions: ["fra1"]`) and Supabase (`aws-1-eu-central-1`). TLS on
   (default). **Eviction: off** (default) — with eviction on, the leaderboard ZSET could be
   evicted and `leaderboard.top()` would return an empty board until `manage.py sync_leaderboard`
   re-backfills. The friends-cache keys expire on their own (60 s).
3. Copy the **Redis (TLS) URL** from the database's *Details* tab. It looks like
   `rediss://default:<password>@<name>-<id>.upstash.io:6379`. Free-tier limits to note (verify on
   signup; they change): ~256 MB, ~500K commands/month, ~100 concurrent connections — far above
   this app's traffic; the cache issues 1-2 commands per Friends-modal open.
4. Set `REDIS_URL` to that value on the Vercel **backend** project (Production and Preview) — the
   Marketplace integration injects its own names (`KV_URL`, `KV_REST_API_URL`, …; verify on
   signup); `settings.py` and `leaderboard.py` read **only `REDIS_URL`**, so add it explicitly if
   the integration did not. Then redeploy the backend (`vercel --prod` or push to `main`).
5. Backfill the leaderboard once: `cd backend && python manage.py sync_leaderboard` with
   `REDIS_URL` and `DATABASE_URL` exported locally (Phase 5b).
6. Verify: `GET /api/friends-overview/` twice with the same token — the second should be
   visibly faster in the Vercel function log; `GET /api/get-users/` still returns the board.
7. Optional: set the same `REDIS_URL` on the multiplayer host to enable the Socket.IO adapter.
8. Record the credential in `docs/CREDENTIALS.md` (a row is pre-filled) — rotation is
   *Database → Details → Reset password* in the Upstash console, then update `REDIS_URL`.

## Data workflow (home machine)

The scheduled refresh (`sync_nba_data` → `upload_dataset` → `gh workflow run publish-game-data.yml`)
is fully documented in [DATA_PIPELINE.md](DATA_PIPELINE.md) — that's the single source of truth
for how, how often, and how it's monitored. It no longer commits pools or runs `vercel deploy`
(that redeployed the website from the PC's working tree).

## Data publishing (game-data host)

Pool games, and (from the first question publish on) the question games, read manifest-v3
files from the data host `vars.DATA_PUBLIC_BASE` (`https://nba-minigames-data.vercel.app`,
Vercel project `nba-minigames-data`), published independently of the website and backend.
Design: `docs/team/designs/2026-10-02-independent-game-data-publishing.md`.

One button publishes all nine file-based games: playoff, name-logo, mvps, starting-five,
fan-favorites (+ the all-players `names` list) and career-path, who-are-ya, tictactoe,
contexto (+ their `question_names` list). For the question games the run first does the
question maintenance (re-materialize, retire, top up, minimum gate) against the committed
`players_curated.json`, in the same DB transaction as the build, so a failed gate publishes
nothing and rolls the maintenance back.
Each question is its own content-addressed file (`<game>/<qid>.<sha12>.json`), listed by a
content-addressed index, so an unchanged question is never re-uploaded or re-downloaded.
A dry run rolls every DB write back (`--no-commit`). `manage.py publish_game_data_v3
--skip-maintain` publishes the current questions without maintenance.

The site (`src/utils/questions.ts`) and the relay (`multiplayer_server/src/questions.js`,
also behind `turnGames.js`) read a question game from the data host when its manifest has it
(`"kind": "questions"`), else from the old Supabase Storage questions store, logged once per
game. The hidden games (superdraft, imposter) stay on the store until they return. The store
is retired 30 days after the switch (steps in the design doc, phase 6).

| What | Where | When |
|---|---|---|
| **Publish button** | Actions → **Publish game data** (`publish-game-data.yml`): `games` empty = all (or e.g. `career-path,contexto`), `target` vercel, untick `dry_run`. Files a publish only carries over are read from the saved copy of the game data (`.github/actions/game-data`, `GAME_DATA_COPY`), not from the host | manually, or triggered by the monthly data refresh |
| **Questions (hidden games only)** | No workflow: the Supabase snapshot of superdraft/imposter, which is also the site/relay fallback read (above), was last written by `manage.py maintain_questions`, which no workflow or script runs any more. Questions are written only through the question writer (`.claude/skills/nba-question-writer`) in a session the owner starts (CLAUDE.md "Game data"), and it has no superdraft/imposter guide yet, so bringing these games back is an owner decision | never while the games are hidden (nothing runs the old command) |
| **Freshness alert** | `game-data-freshness.yml` runs `manage.py publish_game_data_v3 --check-only` (no DB writes; question games are materialized from their current rows, no maintenance) and posts one message to Slack `#agent-backend` naming games whose DB data isn't published yet, with a link to the button | Mondays 06:30 UTC, backup 12:30 UTC + manual; silent when everything is fresh |
| **Usage report** | `game-data-usage.yml` runs `backend/scripts/vercel_usage_report.py` and posts to `#agent-backend`: live data version, size of the published set (raw and gzip'd), data deployments this week, link to the Vercel usage dashboard. The sizes are measured on the saved copy of the game data (`.github/actions/game-data`), not by asking the host for every file | Mondays 07:00 UTC + manual |
| **Data refresh** | `data-refresh.yml` (sync → curated → validate → land → supply; see `docs/DATA_PIPELINE.md` "Cloud refresh"), dispatches `publish-game-data.yml` itself | 1st of the month 01:00 UTC + manual |
| **PC refresh (fallback)** | `backend/scripts/refresh_nba_data.cmd` (Task Scheduler "NBA Data Refresh"): **disabled on 2026-10-16**, kept as a manual fallback (re-enable with `schtasks /Change /TN "NBA Data Refresh" /ENABLE`); needs `gh` logged in as `stefanroman22` | off |

The usage report **cannot show bandwidth served or a % of the free allowance**: Vercel's only
usage endpoint (`GET /v1/billing/charges`) needs the `billing` scope, "only available to Pro and
Enterprise teams", and this team is on Hobby (100 GB Fast Data Transfer/month, shared with the
website). Check that number on the Vercel usage dashboard; Vercel also emails when a Hobby limit
is near.

Rollback = republish an older manifest from `manifest-history.json`; never `vercel rollback` the
data project (it pins the domain, see above).

## Moderation service (profile photos)

Every profile photo upload is classified before it is saved. The classifier is a small open-source
ONNX model (`OwenElliott/image-safety-classifier-xs`, MIT, classes NSFW / NSFL / SFW) that runs in its
own tiny Vercel Python project, `nba-minigames-moderation` (`moderation_service/`), not inside the
main Django function: `backend/requirements.txt` is unchanged and `onnxruntime` never loads at Django
startup (`trivia/tests/test_startup.py` guards it). Django calls `POST /api/classify` with the 256x256
JPEG from `normalize_profile_photo` (`users/photo_moderation.py`, 4 s timeout, one retry). Design:
`docs/team/designs/2026-10-07-photo-moderation-with-a-small.md`; why: `docs/team/DECISIONS.md`.

Policy: `score = max(nsfw, nsfl)`. At or above `PHOTO_BLOCK_THRESHOLD` the upload is refused (422
`photo_rejected`), nothing is saved, and it counts as a strike through `users.strikes.record_strike`
(the 3rd bans, 403 `account_banned`). Between `PHOTO_REVIEW_THRESHOLD` and block it is allowed and
logged as a `ModerationEvent` (`kind=photo`, `tier=mild`, `reason=uncertain`) for owner review. If the
service is down, times out or is misconfigured the upload answers 503 `moderation_unavailable` and
nothing is saved (fail closed). Only when `MODERATION_REQUIRED` is false (default: false without
`DATABASE_URL`, i.e. local sqlite) and `IMAGE_MODERATION_URL` is unset is the check skipped, with a
warning in the log.

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `MODERATION_SHARED_SECRET` | **both** Vercel projects (`backend` and `nba-minigames-moderation`), same value | sent by Django as `X-Moderation-Key`, compared in constant time; unset on the service = every request 401 |
| `IMAGE_MODERATION_URL` | `backend` | full URL of the service's `/api/classify` |
| `MODERATION_REQUIRED` | `backend` (optional) | default true when `DATABASE_URL` is set; true + no URL = 503 on every upload |
| `PHOTO_BLOCK_THRESHOLD` | `backend` (optional) | default `0.85` (placeholder) |
| `PHOTO_REVIEW_THRESHOLD` | `backend` (optional) | default `0.50` (placeholder) |
| `MODERATION_MODEL_PATH` | moderation project (optional) | default `model/image-safety-classifier-xs.onnx` |
| `MODERATION_MODEL_SHA256` | moderation project (optional) | overrides `model/model.sha256` |
| `MODERATION_CLASS_ORDER` | moderation project (optional) | default `nsfw,nsfl,sfw` |
| `MODERATION_SECOND_MODEL_PATH` | moderation project (optional) | second-opinion hook, read and logged only, never loaded |

GitHub repository secrets for the deploy workflow: `VERCEL_TOKEN` and `VERCEL_ORG_ID` (reused),
`VERCEL_MODERATION_PROJECT_ID` and `MODERATION_SHARED_SECRET` (new; the smoke test sends the shared secret
as `X-Moderation-Key`, so it must also be a repository secret, same value as on the two Vercel projects).
The workflow is manual only (`workflow_dispatch`, boolean input `deploy`; unticked = evaluation-only run).

### Owner steps (the pipeline cannot do these)

0. **Pin the model checksum.** The model file is not committed. Run Actions -> **Deploy moderation
   service** once with `deploy` unticked: it downloads the model, prints its SHA-256 and fails because
   `moderation_service/model/model.sha256` is `UNPINNED`. Commit the printed hash there (an unpinned
   model can never deploy or load) and confirm the MIT licence text in `moderation_service/model/README.md`.
1. Create the project (free Hobby): `vercel project add nba-minigames-moderation --scope stefanromanpers-5412s-projects`.
2. Add the GitHub secrets `VERCEL_MODERATION_PROJECT_ID` and `MODERATION_SHARED_SECRET` (the same random value as in step 3).
3. Set `MODERATION_SHARED_SECRET` (the same random value) on the moderation project and on `backend`,
   and `IMAGE_MODERATION_URL` on `backend`.
4. Run the workflow with `deploy` ticked (it ends with a smoke test), then run the private recall check
   locally and confirm the thresholds: put real benign photos in `moderation_service/eval/private/benign/`
   and your own NSFW samples in `moderation_service/eval/private/nsfw/` (gitignored, never commit explicit
   imagery), then `python moderation_service/eval/run_eval.py --dir moderation_service/eval/private`.
   Thresholds are env-tunable on `backend` without a redeploy of the service.

The committed benign set (`moderation_service/eval/benign/`, 60 generated images) is synthetic: it catches
gross failures (wrong class order, broken preprocessing) but is not production accuracy. CI runs only the
false-block check on it (`--max-false-block 0`).

### Measured numbers

Thresholds `0.85` (block) and `0.50` (review) are **placeholders** until owner step 4. The model could not
be fetched from the build sandbox, so nothing below is measured yet; the first workflow run prints these in
its job summary.

| Measurement | Value |
|---|---|
| False-block rate on the committed benign set at 0.50 / 0.70 / 0.85 / 0.95 | pending first workflow run |
| Precision / recall on the owner's private NSFW set | pending owner step 4 |
| Classifier latency p50 / p95, cold | pending first workflow run |
| Classifier latency p50 / p95, warm | pending first workflow run |
| Moderation service bundle size | pending first workflow run |
| Main Django bundle size before / after | `backend/requirements.txt` unchanged, so no change expected |

## Recommended activation order

1. **Now / no accounts:** app serves pools as static `/data/` files (bundled at build) + samples
   client-side; single multiplayer instance; sqlite; Postgres leaderboard. Fully working.
2. **CDN content (Phase 2 + 3):** deploy the frontend to **Vercel** — the build bundles the game
   data into `/data/` and `pool.ts` reads it from there, so content is served by Vercel's CDN
   automatically. No object store or extra account. (Superseded by the game-data host, see
   "Data publishing" above; R2 is that publisher's second target.)
3. **Harden prod (Phase 4) — DONE:** Supabase `DATABASE_URL` (pooler) + `DJANGO_*` / CORS vars are
   set on the Vercel backend project; `migrate` runs in the build. Auth + leaderboard verified live.
4. **Fix prod multiplayer (Phase 5a) — DONE 2026-10-09:** `multiplayer_server/` runs on Railway (EU West);
   `API_BASE_URL`, `CORS_ORIGINS`, `DATA_PUBLIC_BASE`, `QUESTIONS_PUBLIC_BASE`, `NODE_ENV` set there.
   `GET /health/games` on the server deals every online game once and names the ones it can't (503): four games can't start
   when `DATA_PUBLIC_BASE` and `QUESTIONS_PUBLIC_BASE` are both missing. `relay-deploy.yml` asks it after every deploy.
5. **Scale the leaderboard + realtime (Phase 5b):** set `REDIS_URL` (Upstash) on Django + the
   multiplayer host; run `manage.py sync_leaderboard` once to backfill. Also enables the friends-overview
   cache (`users/friends_cache.py`).

## Alerts (the owner's phone)

UptimeRobot (free plan, outside Vercel and Railway on purpose: on 2027-01-02 Vercel paused every project) checks these
and pushes to the owner's phone. GitHub's scheduled runs start hours late here, so they are no alarm.

| Monitor | URL | Every |
|---|---|---|
| Site | `https://swishquest.com` | 5 min |
| Game data | `https://nba-minigames-data.vercel.app/manifest.json` | 5 min |
| Backend and database | `https://backend-kappa-one-42.vercel.app/api/get-users/` (503 when the database fails) | 5 min |
| Google sign-in | `https://backend-kappa-one-42.vercel.app/api/health/google/` (503 when Google refuses our client) | 5 min |
| Games and game server | `https://nba-multiplayer-production.up.railway.app/health/games` (503 when a game can't be dealt) | 15 min |

The games check makes about 9 Vercel requests each time, hence 15 minutes; all five together are about 60,000 a month.

## Verification

- Backend tests: `cd backend && venv/Scripts/python.exe manage.py test trivia users`
- Frontend: `npm run lint && npm run build`
- Multiplayer syntax: `node --check multiplayer_server/src/index.js`
- Lockfile changes: write them with npm 10 (`npx -y npm@10 install …` when the local npm is 11); CI runs `npm ci` on npm 10, and npm 11 re-resolves the lock and prunes nested deps, which makes `npm ci` fail with `Missing: … from lock file`.
- After setting prod env: `manage.py check --deploy` should report no security warnings.
- Load behavior: content reads hit the CDN/edge (≈unbounded); the origin only handles
  writes/leaderboard/auth, which scale with active engagement, not raw audience.

## Known follow-ups (documented in the phase plans under `docs/superpowers/plans/`)

- Real verification of R2 upload / Postgres connection / Redis requires the live accounts.
- Full multi-instance multiplayer matchmaking needs the in-memory match state moved into Redis.
- Mobile app: point it at the same CDN pools + API; not yet in this repo.

## Environments (local / dev / production)

Design background: `docs/superpowers/specs/2026-08-29-three-environment-strategy-design.md`.

| | Frontend | Backend | Socket | Database |
|---|---|---|---|---|
| **local** | Next `:5173` | local `:8000`, else **prod fallback** | **always local `:4000`** (started by `npm run dev`; never the deployed one) | sqlite (default) or local Postgres |
| **dev** (the test site, [TEST_SITE.md](TEST_SITE.md)) | `https://dev.swishquest.com` (the dev-branch Vercel URL serves the same build, but a login does not survive a reload there) | `https://api-dev.swishquest.com/api` (project `backend-test`) | its own free Vercel project `relay-test` (limits: [TEST_SITE.md](TEST_SITE.md)); never the production socket | schema `swish_test`, made-up players only |
| **production** | `https://swishquest.com` (the old `nba-minigames.vercel.app` 301-redirects here) | `https://backend-kappa-one-42.vercel.app/api` | production socket | production Supabase |

Since 2026-12-26 `dev` has its own backend and database and never touches real accounts. It costs nothing extra.

**Note on the socket row:** the production socket accepts only the origins in its Railway `CORS_ORIGINS`:
swishquest.com, www.swishquest.com and the dev-branch URL above (never localhost).

`npm run dev` runs `scripts/dev-env.mjs` first (via the `predev` hook), which TCP-probes
`localhost:8000` and writes the result to a gitignored `.env.local` — local backend if it answers,
the deployed production one otherwise. The terminal prints a banner naming the mode; whenever the
*backend* resolves to the deployed one, a `PROD DATA` badge also appears in the running app (dev-only).

**Multiplayer never leaves your machine in local runs.** The socket is billed by usage, so
`.env.local` always sets `VITE_SOCKET_URL=http://localhost:4000`, and `scripts/dev.mjs` (the `dev`
script) starts `multiplayer_server/` there unless something already listens, then stops it with the
dev server. Three layers keep it that way: `src/socket.ts` ignores any non-local `VITE_SOCKET_URL`
outside production builds; a production build has no localhost fallback; and the deployed server
refuses browsers whose origin is not in its `CORS_ORIGINS` (localhost is never listed). The local
server verifies players against whichever backend the site uses, so sign in works either way.
`NBA_DEV_ENV_SKIP=1` (pipeline QA) runs plain `next dev` and starts nothing extra.

**Why local runs fall back to the production backend and there is no Supabase project just for tests:** there is no
second Supabase project for the game. Decision, not oversight — an extra free-tier project can auto-pause
itself or start costing money, and this design adds no such surface. Local writes made against
the production fallback can reach real production data; the badge and banner exist to make that
impossible to miss, not to block it.

**Local Postgres (optional, parity only):** sqlite remains the default and nothing requires
Docker. To use Postgres instead, for parity when a task touches models or migrations:
```bash
docker compose up -d db
```
then set in `backend/.env`:
```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres
```
and run `python manage.py migrate`. Unset `DATABASE_URL` to return to sqlite.
