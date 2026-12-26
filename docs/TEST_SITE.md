# Test site

A full copy of the app that never touches real accounts: `dev` runs there before it goes live.
**Status (2026-12-26): the code is ready, the site is not switched on. The database (step 1) is the owner's.**

| Part | Live | Test site | Cost |
|---|---|---|---|
| Frontend | `swishquest.com`, branch `main` | `dev.swishquest.com`, branch `dev` | 0: Vercel builds `dev` already |
| Backend | `api.swishquest.com`, branch `main` | `api-dev.swishquest.com`, branch `dev` | 0: Vercel builds `dev` already |
| Database | Supabase | its own Neon project, free plan | 0: no card, writes stop at the limit, it sleeps when unused |
| Game data | `nba-minigames-data` | the same files, read only | 0 |
| Game server (Play Online) | Railway | none yet, see Phase 2 | - |

Why: until now the `dev` address used the live backend and the live database, so new backend code first met real
use on the live site, and playing on `dev` wrote to real accounts. A test build also runs the new migrations on a
Postgres before the live database gets them.

Why not a second Supabase project: the free plan allows two active ones and both are in use.
Why not a copy of the live data: it is personal data. `seed_test_site` makes up players instead.

## Safeguards (code)
- `settings.py`: a Vercel preview that is given the live database refuses to start.
- `TEST_SITE` can't be on in production or with the live database, and `manage.py seed_test_site` does nothing without it.
- Test accounts use `@swishquest.test`, an ending that can't exist. Their password is only in Vercel (`TEST_PLAYER_PASSWORD`).
- `next.config.ts` sends `noindex` for every host except `swishquest.com`.

## Switching it on (Phase 1)
1. **Owner:** Vercel → Storage → Create → Neon → Free plan, region Frankfurt; connect it to the project `backend`
   for **Preview only**, never Production. It adds `DATABASE_URL`.
2. Project `backend`, Preview, branch `dev`: `DJANGO_SECRET_KEY` (a new one), `DJANGO_DEBUG=False`, `TEST_SITE=True`,
   `TEST_PLAYER_PASSWORD`; domain `api-dev.swishquest.com` on branch `dev`.
3. Redeploy `dev`, read the build log (migrate, then `seed_test_site: 6 new`), open `/api/get-users/`.
4. Only then project `nba-minigames`, Preview, branch `dev`: `VITE_BACKEND_URL=https://api-dev.swishquest.com/api`;
   domain `dev.swishquest.com` on branch `dev`; redeploy. Doing this before step 3 breaks the `dev` address.
5. Log in as a test player, finish a game, check the points and the leaderboard. Update `docs/DEPLOYMENT.md`
   "Environments" and `docs/CREDENTIALS.md`.

Undo: remove `VITE_BACKEND_URL` from step 4 and redeploy; `dev` then uses the live backend again.

## Not on the test site
- Play Online: the live game server refuses this address. The checks on GitHub do play every online game.
- Profile photo upload (answers 503: no photo check there) and Google log in, until both get their own settings.

## Phase 2: a test game server, only when needed
Worth it when online play changes often or a bug shows up that the checks missed. Options: Render free (0, sleeps after
15 minutes, about a minute to wake up) or a second, sleeping Railway service (shares the 5 dollar plan's usage,
so it can cost money: owner decision).
