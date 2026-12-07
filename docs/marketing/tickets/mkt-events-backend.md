---
id: mkt-events-backend
title: First-party event table and a throttled collection endpoint
rank: 6
gate: owner
decision: D2
kind: tracking
effect: medium
category: backend
priority: P2
difficulty: hard
measure: the analyst verifies the events arrive in the expected proportions (marketing run, verify.json)
after: mkt-events-privacy@Done
---
## Goal
The backend stores a small set of game events first-party, so the team can measure activation, games per session, share rate, abandonment and the sign-up funnel without any third-party analytics. These are the numbers that say which change grew the site and which did not; today only finished plays are known.

## Context
- Existing data to build next to, not replace: `GameSession` and the nightly `GameDailyStats` (`backend/trivia/models.py`, `log_session` in `backend/trivia/views.py`), `DailyActivity` for signed-in players (`backend/users/activity.py`), retention constants in `backend/users/retention.py`, the weekly prune (`prune_personal_data`).
- The weekly marketing run reads the table read-only as `analytics_event` with columns `name`, `sid`, `created_at` (`scripts/marketing/product_stats.py`); keep that table name and those columns.
- Event list (research section 2, `docs/marketing/research/2026-12-07-analytics-growth-ads.md`): page_landed, game_opened, game_started, question_answered (milestones only), game_finished, game_abandoned, game_replayed, next_game_clicked, daily_completed, daily_locked_seen, share_clicked, share_landed, signup_prompt_seen, signup_started, signup_completed, login_completed, streak_extended, room_created, room_invite_shared, room_joined, room_match_finished, leaderboard_viewed. Common fields: game, mode (single, match, friend), surface (home, game, profile, room), is_guest, sid, country, ref_class (search, direct, social, share, internal), a small props object of the per-event keys in that table.
- Owner decision D2 approved the processing; mkt-events-privacy put it in the policy first.

## Scope
- A model with `db_table = "analytics_event"`: name (choices: the list above), sid (short random string), game, mode, surface, is_guest, user (nullable foreign key, set server-side from the session only), country (from `x-vercel-ip-country`, as `users/activity.py` does), ref_class, props (JSON, validated per event: only the known keys, numbers and short enums), created_at (indexed). Migration.
- `POST /api/events/`: accepts a batch of up to 20 events, validates and drops unknown names or keys, returns 204; anonymous allowed; throttled per IP with DRF throttling; CSRF-exempt like the other public POSTs only if they are (check `log_session`).
- Retention: raw events deleted after 13 months by the existing prune command (a constant next to the others in `retention.py`).
- Tests: validation (unknown names and keys dropped, oversize batches refused, no free text accepted), throttling, retention prune, user attached only when signed in.

## Constraints
- Store no IP address, user agent, raw URL, referrer URL or free text; the sid must never be derived from anything stored on the device.
- Read-only consumers only: no admin UI here (a later ticket if the owner asks).
- No third-party library for analytics.
- Models and migrations cannot be checked by reading: run the backend tests before handing over.

## Done when
- `cd backend && python manage.py test` passes, including the new event tests.
- `cd backend && python manage.py makemigrations --check --dry-run` reports no missing migration.
- `cd backend && python ../scripts/marketing/product_stats.py --now 2026-12-07T10:00:00Z` prints a document whose `events` field is not null on a database with the migration applied.
