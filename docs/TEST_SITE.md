# Test site

A full copy of the app that never touches real accounts: `dev` runs there before it goes live.
**Status: on since 2026-12-26.** Open `https://dev.swishquest.com` (it asks for the owner's Vercel login first) and log in
as `testplayertwo@swishquest.test`; the password is `TEST_PLAYER_PASSWORD` in the Vercel project `backend-test`.

| Part | Live | Test site | Cost |
|---|---|---|---|
| Frontend | `swishquest.com`, branch `main` | `dev.swishquest.com`, branch `dev` | 0: Vercel builds `dev` already |
| Backend | `api.swishquest.com`, project `backend`, branch `main` | `api-dev.swishquest.com`, its own project `backend-test`, branch `dev` only | 0: free plan |
| Database | Supabase project of the game | schema `swish_test` with its own login, inside the owner's CMS Supabase project | 0: free plan, already in use |
| Game data | `nba-minigames-data` | the same files, read only | 0 |
| Game server (Play Online) | Railway | its own Vercel project `relay-test`, branch `dev` only | 0: free plan |

Why: until now the `dev` address used the live backend and the live database, so new backend code first met real
use on the live site, and playing on `dev` wrote to real accounts. A test build also runs the new migrations on a
Postgres before the live database gets them.

Why not its own Supabase project: the free plan allows two active ones and both are in use. The owner chose the schema
inside the CMS project over a Neon database (2026-12-26). The login `swish_test` can't read the CMS tables and holds at
most 10 connections; the two do share that project's free limits (size, connections, traffic).
Why its own Vercel project: a browser can only call the backend when Vercel Authentication is off, and that setting
covers a whole project. `backend-test` has test settings only, so it can be open. **Keep it on for `backend`.**
Why not a copy of the live data: it is personal data. `seed_test_site` makes up players instead.

## Safeguards (code)
- `settings.py`: a Vercel preview that is given the live database refuses to start.
- `TEST_SITE` can't be on in production or with the live database, and `manage.py seed_test_site` does nothing without it.
- Test accounts use `@swishquest.test`, an ending that can't exist. Their password is only in Vercel (`TEST_PLAYER_PASSWORD`).
- `next.config.ts` sends `noindex` for every host except `swishquest.com`.

## How it is set up
1. Database: role and schema `swish_test` (`search_path` set on the role), reached through the transaction pooler (6543).
2. Vercel project `backend-test`: root directory `backend`, builds `dev` only (ignored build step; a working branch creates no deployment at
   all, `docs/DEPLOYMENT.md`, Which branches create Vercel deployments), Vercel Authentication
   off. Preview, branch `dev`: `DATABASE_URL`, `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=False`, `TEST_SITE=True`,
   `TEST_PLAYER_PASSWORD`. Nothing in Production: a production build there stops, by design.
3. Project `nba-minigames`, Preview, branch `dev`: `VITE_BACKEND_URL=https://api-dev.swishquest.com/api`.
4. Project `backend`, Preview, branch `dev`: a throwaway sqlite file. It only proves that the build works.

5. Vercel project `relay-test`: root directory `multiplayer_server`, builds `dev` only (`git.deploymentEnabled` in its
   `vercel.json`), Vercel Authentication off. Preview:
   `API_BASE_URL=https://api-dev.swishquest.com`, `CORS_ORIGINS=https://dev.swishquest.com,http://localhost:5173`,
   `DATA_PUBLIC_BASE=https://nba-minigames-data.vercel.app` (without it Career Path, Wordle and the other question games can't load online; check: `/health/games` on the test game server).
   `multiplayer_server/api/index.js` hands Vercel the server; on Railway nothing changes.
6. Project `nba-minigames`, Preview, branch `dev`:
   `VITE_SOCKET_URL=https://relay-test-git-dev-stefanromanpers-5412s-projects.vercel.app`.
7. Google sign-in: the live OAuth client, which lists `https://dev.swishquest.com` as a JavaScript origin, with a secret of
   its own (owner, 2026-12-29): `CLIENT_ID` and `CLIENT_SECRET` in `backend-test`, Preview, branch `dev`. So the client keeps
   two secrets on purpose, and Google warns about that: never delete the older one, the live site uses it.
   `VITE_GOOGLE_CLIENT_ID` stays unset; it is there for a site that gets a client of its own.
8. Admin: `TEST_ADMIN_EMAIL` in `backend-test` (Preview, branch `dev`; never written in this public repository). Every
   deploy makes that address the only admin of the test site, without a password: it signs in with Google. Take the
   setting out and redeploy, and nobody is admin. The live site ignores it.

The test players are also the ones the automatic checks use: `docs/testers/README.md`, "The test-site checks".

Every push to `dev` migrates and seeds the test database, then serves the new code. A new test-player password: change
the variable and redeploy `backend-test`. After a new database password, the pooler can refuse it for about a minute.

Undo: remove `VITE_BACKEND_URL` (step 3) and redeploy; `dev` then uses the live backend again. To remove everything, also
delete the projects `backend-test` and `relay-test`, remove `VITE_SOCKET_URL` (step 6) and drop the schema and role `swish_test`.

## Not on the test site
- Online play works, with limits: rooms live in the memory of one function instance (players who land on different ones do
  not meet), and a new deployment ends every running match. Vercel ends a connection after 5 minutes and throws the
  rooms away with it, so the server closes each one itself after 4.5 (`CONNECTION_MAX_MS`): the app reconnects within 2 s
  and the match goes on. A random 1v1 pays no points because the
  game server shares no secret with the test backend. Good for tests, not for real traffic.
- Profile photo upload (answers 503: no photo check there), until it gets its own settings.
- Live numbers: the admin panel shows the made-up players and what is done here. Its Social tab has no Buffer key and no
  video storage on purpose: a key would post to the real accounts, and a storage key opens a whole Supabase project.
  Texts, times and the calendar work.
