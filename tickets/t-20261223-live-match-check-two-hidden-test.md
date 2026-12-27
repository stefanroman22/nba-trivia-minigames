---
id: "t-20261223-live-match-check-two-hidden-test"
title: "Live match check: two hidden test players play each other on the live site after every release"
status: "Backlog"
priority: "P1"
category: "fullstack"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: true
attempts: 0
branch: "review/live-match-check-two-hidden"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T13:39:31.364Z"
updatedAt: "2026-12-27T10:50:53.114Z"
doneAt: ""
---
## Goal
Within minutes of every release, and once a day, two test players log in on the live site in real browsers and finish a private-room match against each other, and the owner hears about it only when that fails.

## Context
The owner, 2026-12-23, asked for an automatic version of the check he does by hand (one online match on two devices on the live site):
```
find a way to eprofm an automatci ehck for 1 - brainstom find a way
```
and earlier the same day: test players "do not show up in statistci , tables of players etc".
The `MP-*` checks prove online play on a local copy. Nothing proves it on production, where the site, the API and the relay are three separate deployments; the live probe `LC-LIVE-06` only opens a socket handshake.
What makes a live match safe, read in the code on 2026-12-23:
- `creditRoom` in `multiplayer_server/src/index.js` returns at once for a friend room: no points, no `GameSession`, no streak. The room lives in the relay's memory only.
- `_ranked()` and `_is_ranked()` in `backend/users/leaderboard.py` are the choke point for every board, rank and player total. `admin_users_api.py` counts `User.objects.all()` on its own.
- The other write of a signed-in visit is `POST` activity (`backend/users/activity.py`), sent by the browser, so the test can block it there.
- `ops-manage.yml` already has `DATABASE_URL` and `DJANGO_SECRET_KEY`, so no new secret is needed.
- `guardLive` in `scripts/ui-check/lib/fixtures.mjs` aborts every write and websocket to the live site: this check needs a narrow allow-list, not a switched-off guard.

## Scope
1. **Two hidden accounts.** A boolean `is_test` on the user (default false, not in any public API). Accounts with it are left out of the boards (all scopes), ranks, the ladder, player totals, the Redis set, the admin statistics and lists (or shown there with a "test" label, never counted), friend search and matchmaking with strangers. The rule sits in one place that these callers share. Age, legal and retention code treat them like any account.
2. **No stored password.** A management command creates the two accounts if missing and gives them a new random password on every run. It refuses any account without `is_test`. A workflow step runs it, masks the value, and hands it to the browser step; the browser step itself never gets the database secret. At the end of the job the passwords are made unusable.
3. **The live match**, a new `MP-LIVE-01`: both log in through the real login form; reload, still signed in; the host creates a private room; the joiner enters the code; one full round of a quick game; both see the right result; a rematch or a second game; both leave; both log out. Never `findMatch`: a test player must never meet a real one. Requests other than login, refresh, logout and reads are blocked and fail the check, activity and guess logging included (those two are blocked quietly).
4. **The relay refuses** `findMatch` from an `is_test` account, so even a broken test cannot reach a real player.
5. **When it runs:** after each release, once the site and the API are live and after the relay deploy when there is one; once a day; and by hand. It joins the after-release checks of the ticket "Every release also updates the online-play server and runs the after-release checks".
6. **When it fails:** one retry with fresh browsers. Failing twice opens one inbox item in plain words (which step failed, the screenshot, which release it followed, how to go back to the previous one). The next pass closes it.

## Constraints
- No bypass in production sign-in or in the relay's token check: the test players log in like everyone else.
- The accounts are created in production only after the owner released this and only by the command above. Nothing in this ticket touches production while it is being built.
- Screenshots and logs are public on Actions: no password, token or email in them.
- No paid service. The run takes 5 minutes or less.
- Migration: `users` app, one column with a default, safe while old and new code run together.

## Done when
- `MP-LIVE-01` passes against a local stack that stands in for production, with the guard and its allow-list on, and it fails when the relay is stopped, when login is broken and when the relay still runs a version that does not accept the site's messages.
- Tests: an `is_test` account with the highest score is on no board, in no total, rank or statistic, and cannot be found by friend search; the command refuses a normal account; the relay refuses `findMatch` for a test account.
- After a run, the database holds no new `GameSession`, `DailyActivity` or `GuessLog` row.
- `docs/testers/README.md` says what it covers, and that a random 1v1 match is only tested on the copy.
