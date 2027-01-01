# Credential Registry — what expires, when, and what breaks

Every token/credential the app and pipeline depend on. **Values never appear here** — only
where each lives, when it dies, what stops working, and how to replace it. Update the date
column every time a credential is created or rotated.

## ⏰ Next hard expiry

| Date | Credential | Action before then |
|---|---|---|
| none | | No credential in use has an expiry date set (the report-dispatch PAT was retired 2026-12-07, see #1). |

Everything else either doesn't expire or has no date set — see the table.

## The registry

| # | Credential | Lives in | Used by | Expires | If it expires |
|---|---|---|---|---|---|
| 1 | ~~**GitHub fine-grained PAT**~~ (repo `nba-trivia-minigames`, Actions R/W), **retired 2026-12-07** | Cloudflare Worker secret `GITHUB_TOKEN` on `nba-report-cron` | Nothing: the Worker dispatched `team-reports.yml`, which is gone (the owner's reports are scheduled chat sessions, docs/team/BOARD.md). | Expired 2026-11-28 | Nothing breaks. Delete the Worker `nba-report-cron` in the Cloudflare dashboard and the PAT on GitHub; its code left the repo with this change. |
| 2 | **Cloudflare API token** (`cfat_…`, account-owned) | `.env.team` → `CLOUDFLARE_API_TOKEN` | Manual/agent Cloudflare management from this machine | Set at creation — **check in dash.cloudflare.com → Manage Account → API Tokens and fill in here: `____-__-__`** | Local CF management fails. The deployed Worker keeps running — it doesn't use this token. |
| 3 | **R2 S3-style key pair** | `.env.team` → `ACCESS_KEY` / `SECRET_ACCESS_KEY` | nothing in the repo since `publish_game_data` was removed (2026-10-02); reserved for the `r2` target of `publish-game-data.yml`, not wired yet | Same token as #2 (an R2 token is a CF token; the Access Key ID is its token id) | R2 publishing fails. Not in the serving path — game data ships with the frontend build. |
| 4 | ~~**Slack bot token**~~ (`hoops-24-team` app), **retired 2026-12-07** | `.env.team` and GitHub secret `SLACK_BOT_TOKEN` | Nothing, once the board flow reaches `main`: the scheduled runs write run records and inbox items to the branch `team-state` (`scripts/notify.mjs`, docs/team/BOARD.md) | No expiry | Nothing breaks. After the promotion that brings the board flow to `main` (workflows run from `main`'s copy), delete the GitHub secret and the `.env.team` line, then uninstall the app. |
| 5 | ~~**Notion integration token**~~, **retired 2026-12-07** | `.env.team` and GitHub secret `NOTION_TOKEN` | Nothing, once the board flow reaches `main`: tickets are files on the branch `team-state` (`scripts/board.mjs`) | No expiry | Nothing breaks. After that promotion, delete the GitHub secret and the `.env.team` line, then remove the integration from the old board. |
| 6 | **Claude Code OAuth token** | GitHub secret `CLAUDE_CODE_OAUTH_TOKEN` | `claude.yml` (PR review/mention workflows) | Long-lived, no published date — treat as "until it 401s" | `claude.yml` runs fail on auth. Rotate: run `claude setup-token` locally, paste the new value into the repo secret. |
| 7 | **Supabase DB password** (inside `DATABASE_URL`) | Vercel env (backend project), `backend/.env` locally when needed | Django in production | **No expiry** (until reset in Supabase) | Backend 500s on all DB endpoints AND deploys fail (build runs `migrate`). Reset + rebuild procedure: `docs/DEPLOYMENT.md` → Supabase connection. |
| 8 | **Google OAuth client secret** | Vercel env `CLIENT_SECRET` (Production, + public `CLIENT_ID`) and `backend/.env` locally | "Sign in with Google" | **No expiry** (until rotated in Google Cloud Console). Last rotated 2026-10-20 (secret `…JAQ5`); Google never shows a secret again after creation, so a rotation writes the new value to both places at once | Google sign-in fails; email/password login unaffected. Separately, the consent screen's **Publishing status must be "In production"** (Google Auth Platform → Audience): in "Testing" only listed test users can sign in, and test-mode refresh grants lapse after 7 days. Authorized JavaScript origins must include `https://swishquest.com` and `https://www.swishquest.com` (plus `https://nba-minigames.vercel.app` while it redirects, `https://dev.swishquest.com` for the test site, and `http://localhost:5173` for local). |
| 9 | **`gh` CLI + `wrangler` OAuth** | This machine's keyring / wrangler config | Local dev and agent sessions | Self-refreshing / long-lived | Re-auth interactively (`gh auth login`, `wrangler login`). Account gotcha: `gh` must be on `stefanroman22`, not `jimmedeknatel8`. |
| 10 | **Upstash Redis password** (inside `REDIS_URL`) | Vercel env (backend project) `REDIS_URL` (+ multiplayer host if set) | Django cache tiers (`settings.py` CACHES → throttles + friends cache), `users/leaderboard.py` ZSET, Socket.IO adapter | **Never** (rotate manually). Status: not yet provisioned (2026-09-30) | Reset the password in the Upstash console (Database → Details), update `REDIS_URL`, redeploy. Blast radius: cache contents + leaderboard ZSET (rebuildable via `manage.py sync_leaderboard`), no user data. |
| 11 | **Railway project token** (project `nba-multiplayer`, environment `production`) | GitHub secret `RAILWAY_TOKEN` (+ optional repo variable `RAILWAY_SERVICE` when the project has more than one service) | `relay-deploy.yml`: `railway up` of the relay on every push to `main` that changes `multiplayer_server/` | **No expiry** (until deleted in Railway). Created: `____-__-__` | Relay changes stop deploying: the workflow fails, comments "relay NOT deployed: …" on the card and in #pipeline, and production keeps the previous relay. Rotate: Railway → project → Settings → Tokens → new project token for `production`, `gh secret set RAILWAY_TOKEN`, delete the old token. |
| 12 | **Test site credentials**: password of the database login `swish_test` (inside `DATABASE_URL`), `DJANGO_SECRET_KEY`, `TEST_PLAYER_PASSWORD`, `CLIENT_SECRET` (the second secret of the Google client in row 8; the live site uses the older one, `…JAQ5`) | Vercel env of the project `backend-test` (Preview, branch `dev`); `TEST_PLAYER_PASSWORD` also as a GitHub repository secret (`test-site.yml`) | The test site (docs/TEST_SITE.md) | **No expiry**. Created 2026-12-26 | Only the test site stops; production does not use them. Rotate: `alter role swish_test password …` in the CMS Supabase project, update `DATABASE_URL`, redeploy `backend-test`. A new `TEST_PLAYER_PASSWORD`: change both places, redeploy `backend-test`. |
| 13 | **Social media storage key** (`SOCIAL_STORAGE_KEY`, with `SOCIAL_STORAGE_URL`; a Supabase secret key), **not created yet** | Vercel env of the backend project, server only | `backend/social/media.py`: signs upload and view addresses for the private bucket `social-media` (videos of posts that are not public yet) | **No expiry** | The Social tab can't add or play videos; texts, calendar and statistics keep working. It can read and change everything in that Supabase project, so never give it to the browser. Rotate: Supabase, Project Settings, API Keys: new secret key, update Vercel, redeploy, delete the old one. |
| 14 | **Buffer API key** (`BUFFER_API_KEY`, a personal key of the owner's Buffer account) | Vercel env of the backend project, **Production only**, server only | `backend/social/buffer.py`: puts scheduled social posts online on the accounts connected in Buffer and reads their numbers | **1 year at most**, chosen when it is made; Buffer emails before it ends | Nothing new can be scheduled or taken back from the panel and the numbers stop; what Buffer already has still goes online. Whoever has it can post on our accounts. Rotate: publish.buffer.com/settings/api, Regenerate, update Vercel, redeploy. |
| 15 | **Vercel automation key** (Protection Bypass for Automation, note "Claude thread: record games on dev (2026-12-31)"), created 2026-12-31 | Vercel project `nba-minigames` → Settings → Deployment Protection; the value only in the container of the project thread that records games | Recording games on `dev.swishquest.com`. Opens every deployment of that project past the Vercel login and bot check | **No expiry** (until revoked) | Recordings of the test site stop; nothing else uses it. Revoke it there when recordings are no longer wanted; a new one is made in the same place. |

The board, the inbox and the run records (branch `team-state`) need no credential of their own: a workflow writes them
with its job's `github.token` (as `TEAM_STATE_TOKEN`, with `contents: write`), the owner's PC with git's own credentials.

## Rotation procedures

**#2/#3 —** create the replacement in dash.cloudflare.com → API Tokens, update the values in
`.env.team`, revoke the old one. Keep `.env.team` ASCII `KEY=value` lines only (no quotes —
and note the file is CRLF; scripts strip `\r`, ad-hoc shell `source` does not).

**#4/#5/#6 —** paste the new value into BOTH homes where the table lists two (`.env.team`
AND the GitHub repo secret: `gh secret set <NAME>`); drift between them is the classic
silent failure.

## Habits that keep this working

- **When any credential is created or rotated, update this file in the same commit.**
- The only credential that *can* take the system down on a timer is #1 — and its failure
  mode is "reports go back to being late", not an outage. Everything user-facing (the app,
  the API, sign-in) runs on non-expiring credentials.
