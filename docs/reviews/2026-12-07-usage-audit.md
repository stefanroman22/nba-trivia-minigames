# Usage audit, 2026-12-07

What the app's hosting and automation use against their free allowances, what was changed, and what is
the owner's to decide. Read-only audit of Vercel, Supabase, GitHub Actions, the relay and model use;
windows: Vercel deployments 2026-11-10 to 12-07, Actions 2026-11-07 to 12-07.

## Bottom line

Nothing is billed on Vercel or Supabase today. Two things already cost or will cost money, and one
thing is broken:

1. **Ads need a paid Vercel plan.** Vercel's Hobby plan is for non-commercial use; serving ads on it is
   against its terms, so switching ads on means Vercel Pro (about $20 per member per month at the time of
   writing; check the current price). That is a money decision and part of the ads switch-on, not a
   detail.
2. **The relay is already on a paid plan** (Railway Hobby, a monthly minimum with included usage). Its
   usage was not measured here; the Railway dashboard shows whether it stays inside the included amount.
3. **The 30-day answer cleanup has stopped.** `prune_personal_data` deletes answer rows only up to the
   roll-up watermark, and `rollup_answers` ran only in `factory-nightly.yml`, which has been disabled
   since 2026-10-30. Answer rows written since then are not deleted at 30 days, and the table grows
   without bound toward the database's free size limit. Restarting it deletes data, so it waits for the
   owner (ticket on the board).

## Measured

| Item | Measured | Allowance |
|---|---|---|
| Vercel billing charges | none found | Hobby |
| Vercel invocations, edge requests, bandwidth | not available on Hobby (no usage API; observability needs a paid add-on) | read them on the Vercel usage page |
| Vercel image optimisations | 0 (no `next/image` in `src/`) | 5,000 a month |
| Vercel deployments | 15 in 27 days across the four projects | 100 a day |
| GitHub Actions | 297 runs, about 711 wall-clock minutes in 30 days | free (public repository) |
| Supabase plan | free; the organisation is at its limit of two active projects | 500 MB database, 5 GB egress |
| Supabase database size, connections, largest tables | not measured (needs an approved read-only query) | |
| Relay (Railway) | not measured (no access from the audit) | Hobby: included usage, then billed |

Most page traffic is CDN hits: the landing page and every game page are statically generated. The
backend functions serve the API only. Production has no `REDIS_URL`, so every cache operation (rate
limits, the weekly board, the friends cache, the ladder) is a Postgres read or write.

Actions, by cost: weekly checks 371 min; game data freshness 172 min (daily, about 5.7 min); logic live
probes 51 min (every 6 h); game data usage 41 min (3 of 4 runs cancelled at the time limit).

## Changed in this pass

| Change | Where | Effect |
|---|---|---|
| Vercel no longer builds the state branches | every commit of `team-state`, `checks-state` and `security-state` carries its own `vercel.json` and `backend/vercel.json` with `git.deploymentEnabled: false` (`NO_DEPLOY` in `scripts/check-core/lib/state-store.mjs`) | each push to a state branch was a deployment attempt on both projects. On 2026-12-07 the first 67 board writes used up the plan's 100 deployments a day and blocked deploys for 24 hours. A rule in `main`'s `vercel.json` does not help: Vercel reads the file from the commit it would deploy |
| The game-data usage report fetches in parallel with a 20-minute limit | `backend/scripts/vercel_usage_report.py`, `game-data-usage.yml` | the report finishes every week instead of one week in four |
| The landing leaderboard does not refresh in a hidden tab | `src/hooks/useLeaderboard.ts` | a tab left open no longer calls the API every 30 s for nobody |
| The SEO run's token check uses the smallest model | `seo-weekly.yml` | one large-model call a week saved |
| Notion and Slack calls are gone from every workflow | all scheduled workflows | two secrets to delete, no third-party API calls |
| Three unused packages removed | `package.json` | smaller install |

## For the owner to decide

1. **Restart the answer roll-up** so the 30-day retention holds again (it deletes old answer rows).
2. **Redis on Upstash's free tier**: moves every cache operation off the database. One more account and
   a free quota to watch. `docs/CACHING_SCALING_PLAN.md` already says the real gain needs it.
3. **Game data freshness daily → weekly** (or only after a publish): 30 runs a month become 4. Questions
   only change in owner sessions now, so little is lost; a stale-data alert arrives later.
4. **The SEO agent runs on the largest model every week whether or not there is anything to judge.**
   Gate it on "judgement needed", as marketing and the checks already do.
5. **Relay heartbeat 10 s → 25 s**, and connect only on pages that need online play (review row P-8).
   The money effect is probably nil unless relay usage is above the included amount.
6. **Logic live probes 4 a day → 2.**

Model use is otherwise lean: engines on the mid model at medium effort, checker judges only on a new
failure, the smoke run capped at the small models in code, marketing gated by scripts.
