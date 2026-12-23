# Design: accounts — banned players out of friends, photo upload throttle, unban clears the weekly board

Card: `t-20261213-accounts-banned-players-out-of-friends` · slug `accounts-banned-players-out` · areas backend, auth · risk high
Brief: `.team/run/accounts-banned-players-out/brief.md` · written 2026-12-23 against `team/accounts-banned-players-out` (cut from origin/dev `488a78d`)
Owner approved building this on 2026-12-22; the card is still held for his review by design (bans, throttles, a migration file).
Baseline measured before writing: `DATABASE_URL="" python manage.py test users` on the untouched branch = 300 tests, OK, 369 s.

## 1. Decision summary
- **Friends.** A banned account is hidden by a `banned_at IS NULL` filter at each read, never by deleting rows, so an
  unban brings everything back. Accept and decline of a request whose sender is banned answer the same 404 as an
  unknown request id. `search_friends` filters the friend rows (so `total` follows). `friends_overview` filters its
  three queries, and filters a cached payload against banned ids on the way out (one indexed query, none when the
  payload has no rows), so a ban hides the account at once however it was set.
- **Photo throttle.** New `PhotoUploadRateThrottle`, scope `photo-upload`, `10/hour` per account, on `update_profile`.
  It counts only `multipart/form-data` requests, so a username change (JSON) never counts, and DRF runs it before the
  view body, so a throttled upload never reaches `moderate_photo`.
- **Unban.** New `leaderboard.restore(user)` (the counterpart of `remove`): re-record the score, then drop the cached
  guest and weekly boards. `strikes.unban_user` calls it in place of `leaderboard.record_score`, so the Django admin
  action and the admin API both get it.
- **Migration 0016.** A comment only.
- No endpoint, payload field, model, migration or env var is added. No frontend change.
- Engine: mixed

## 2. Interfaces

No request or response shape changes. What changes is when existing answers are given.

| Endpoint (name) | Change |
|---|---|
| `POST /api/accept-friend-request/` (`accept-friend-request`) | sender banned: `404 {"error": "Request not found."}`, the same body and status as an unknown `request_id`. No friendship is made and the request row stays. |
| `POST /api/decline-friend-request/` (`decline-friend-request`) | sender banned: the same 404. The request row stays. |
| `GET /api/search-friends/` (`search-friends`) | banned friends are left out of `results` and of `total`. |
| `GET /api/friends-overview/` (`friends-overview`) | banned accounts are left out of `incoming_requests`, `outgoing_requests` and `blocked_users`, also when the payload comes from the cache. |
| `POST /api/update-profile/` (`update`), `multipart/form-data` | the 11th request in an hour from one account: DRF's `429 {"detail": "Request was throttled. Expected available in N seconds."}` with `Retry-After`. JSON requests are not counted. |
| `GET /api/get-users/` and `?scope=weekly` (`get-users`) | after an unban the next read is rebuilt, not served from the 60 s cache. |

Unchanged on purpose: `search_users` (already hides banned accounts), `send_friend_request` (already 404 for a banned
target), `cancel_friend_request`, `remove_friend`, `block_user`, `unblock_user` (a player can still tidy up a
relationship with an account that was banned later; `_get_target` keeps `include_banned=True` for them).

New names:

| Name | Where | Signature / value |
|---|---|---|
| `_hide_banned` | `backend/users/friends.py` | `_hide_banned(payload: dict) -> dict`; returns `payload` itself when nothing is hidden, else a new dict with the same three keys |
| `PhotoUploadRateThrottle` | `backend/backend/throttles.py` | `UserRateThrottle` subclass, `scope = "photo-upload"`, `allow_request` returns `True` without counting unless `_is_photo_upload(request)` |
| `_is_photo_upload` | `backend/backend/throttles.py` | `_is_photo_upload(request) -> bool`: `(request.content_type or "").startswith("multipart/form-data")` |
| `"photo-upload"` | `backend/backend/settings.py`, `REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]` | `"10/hour"` |
| `restore` | `backend/users/leaderboard.py` | `restore(user) -> None`: `record_score(user)`, then `_drop_cached_boards()` |

## 3. File plan

| File | Change |
|---|---|
| `backend/users/friends.py` | sender-banned filter in `accept_friend_request` and `decline_friend_request`; `banned_at__isnull=True` in `search_friends`; three filters and `_hide_banned` in `friends_overview` |
| `backend/backend/throttles.py` | `PhotoUploadRateThrottle` and `_is_photo_upload`, placed right after `_is_username_change` |
| `backend/backend/settings.py` | one rate line plus its comment, after `"username-change"` |
| `backend/users/views.py` | import block (lines 16-23) and the `@throttle_classes` line above `update_profile` (line 429). Nothing else in this file |
| `backend/users/leaderboard.py` | `restore(user)` after `remove`; one clause in the module docstring |
| `backend/users/strikes.py` | `unban_user`: `leaderboard.record_score(user)` becomes `leaderboard.restore(user)`. `ban_user` and `record_strike` are not edited |
| `backend/users/migrations/0016_customuser_user_points_desc_idx.py` | a comment above `migrations.AddIndex` |
| `backend/users/test_banned_players_out.py` | new: every test of this card |
| `backend/users/test_photo_moderation.py` | `cache.clear()` in `PhotoHookTests.setUp` (plus the import) |
| `backend/users/test_photos.py` | a `setUp` with `cache.clear()` in `UpdateProfilePhotoTests` (plus the import). Lines 5-7 and 133-135 only |
| `docs/constraints/AUTH_CONSTRAINTS.md` | AUTH-9 scope list, AUTH-13 hidden list |
| `docs/constraints/BACKEND_CONSTRAINTS.md` | BE-19 endpoint list |

Not touched: `backend/users/photos.py`, `user_payload`, `backend/users/tests.py`, `backend/users/friends_cache.py`,
`backend/users/account_data.py`, `backend/users/models.py`, any file under `src/` or `multiplayer_server/`.

## 4. Risks

1. **The new throttle fails tests that exist today.** Measured: SQLite hands out the same primary key again after
   a test's rollback, the throttle bucket is keyed by that key, and the test cache (LocMemCache) lives for the whole
   run. `PhotoHookTests` uploads 9 times and `UpdateProfilePhotoTests` 10 times as the user with pk 1, neither
   clears the cache, and they run back to back, so the 11th upload would answer 429. Step 5 clears the cache in
   both `setUp`s, and the new throttle tests clean the cache up after themselves. `test_photos.py` already notes the
   same effect for `auth-signup` in `make_user`.
2. **Merging with the held sibling `review/online-play-countdown-from`.** Its hunks: `views.py` 85-92
   (`user_payload`), `photos.py` 91-98, `test_photos.py` 176-190, `tests.py` 354-363, the end of `DECISIONS.md`.
   This card's hunks in shared files are `views.py` 16-23 and 429, and `test_photos.py` 5-7 and 133-135: at least
   40 lines from any of the sibling's. The sibling's new test uploads twice in one test, which the new `setUp`
   covers. `DECISIONS.md`: both branches append; dev has already appended after the sibling's anchor, so that file
   conflicts for the sibling whether or not this card exists.
3. **A response that reveals a ban.** Accept and decline answer with the existing "Request not found." line; tests
   F1 and F2 compare status and body with an unknown id. The request row is kept, so nothing changes for the
   banned account either.
4. **Cost of filtering a cached overview.** One query on the unique `public_id` index, only when the cached payload
   has rows; most players have none. Test F8 pins both counts (0 and 1), so a later change cannot quietly add more.
5. **Throttle when the cache is down.** `UserRateThrottle` raises, so the upload answers 500, as a username change
   does today. Left as is: an upload that cannot be counted must not reach the moderation service unbounded.
6. **Cache dropped before the outer commit.** The admin API calls `unban_user` inside `transaction.atomic()`.
   A board read that lands between the drop and the commit can cache the pre-unban board for up to 60 s. `restore`
   drops the cache last, after the Redis write, so the gap is the commit alone. The ban path has the same shape
   today (`leaderboard.remove`). Moving both to `transaction.on_commit` edits the ban path: a follow-up, not here.
7. **`unban_users` in Django admin also runs for an account with strikes that is not banned.** `restore` then
   drops two cache keys for nothing; harmless.
8. **The migration file.** A comment changes no operation; `makemigrations --check --dry-run` proves it.

## 5. Test plan

Gate 1 (verify stage), from `backend/` with `backend/.venv`:

```
DATABASE_URL="" python manage.py check
DATABASE_URL="" python manage.py makemigrations --check --dry-run
DATABASE_URL="" python manage.py test users trivia
```

Gate 2 (QA assertions, copied into the brief). Smoke only: the landing page reads `get-users`, which goes through
the edited `leaderboard.py`. Nothing else is listed: every other change sits behind sign-in, a ban or an hourly
limit, which the QA script cannot drive; the tests below are the proof.

```json
[
  { "route": "/", "selector": ".app-shell", "expect": "visible" },
  { "route": "/", "selector": ".games-grid3 .gtile", "expect": "count>=5" }
]
```

New tests the engine adds, all in `backend/users/test_banned_players_out.py`. Every class carries
`@override_settings(CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "banned-players-out-tests"}})`
and calls `cache.clear()` first in `setUp`. Signed-in calls use `APIClient` with `force_authenticate`. "Ban X" means
`strikes.ban_user(x, strikes.BAN_REASON_ADMIN)` unless the row says otherwise.

`BannedFriendsTests`

| Id | Test | Asserts |
|---|---|---|
| F1 | accept from a sender banned after sending | request from Other to Me, ban Other, accept: 404, status and body equal to accept of `request_id` 999999; no `Friendship`; the `FriendRequest` row still exists |
| F2 | decline from a banned sender | the same 404 and body as an unknown id; the row still exists |
| F3 | unban restores the request | after F1's setup, `strikes.unban_user(other)`, accept: 200 and the `Friendship` exists |
| F4 | banned friend absent from friend search | Me is friends with Other and Third, ban Other: `search-friends` returns only Third and `total == 1`; with `q` = Other's name, `results == []` and `total == 0` |
| F5 | banned account absent from player search | `search-users` with `q` = Other's name: `results == []` |
| F6 | banned accounts absent from every overview list | incoming from A, outgoing to B, C blocked, incoming from D; ban A, B, C; overview read fresh: only D's row is left, in `incoming_requests` |
| F7 | overview cached before the ban | F6's rows; read the overview once and assert the cache key `friends_cache.overview_key(me.pk)` is set and holds A; ban A with `User.objects.filter(pk=a.pk).update(banned_at=timezone.now())` (nothing invalidates); read again: A is gone, D is still there, and the cache key is still set |
| F8 | what the cached read costs | cached overview with no rows: `assertNumQueries(0)`; cached overview with one row: `assertNumQueries(1)` |
| F9 | tidy-up still works | banned friend: `remove-friend` 200; outgoing request to a banned receiver: `cancel-friend-request` 200 |

`PhotoUploadThrottleTests` (class also carries `@override_settings(MODERATION_REQUIRED=False, IMAGE_MODERATION_URL=None)`;
`setUp` adds `self.addCleanup(cache.clear)`; uploads are a 16x16 PNG in a fresh `SimpleUploadedFile` per request;
`users.photo_moderation.moderate_photo` is patched with `return_value=None` to count calls)

| Id | Test | Asserts |
|---|---|---|
| P1 | the 11th upload in an hour | 10 uploads answer 200, the 11th 429; `profile_photo_version == 10`; the moderation mock was called 10 times, not 11; `settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["photo-upload"] == "10/hour"` |
| P2 | username changes are not counted | 3 renames (JSON) answer 200, then 10 uploads still answer 200, the 11th 429, and a rename after that answers 200 |
| P3 | per account | with the first account at 429, a second account's upload answers 200 |
| P4 | a refused upload counts | 10 multipart requests without a file answer 400, the 11th 429 |

`UnbanBoardCacheTests` (`setUp`: Ann with `points=500` and `GameSession.objects.create(user=ann, game="wordle", score=200, awarded=300)`)

| Id | Test | Asserts |
|---|---|---|
| U1 | unban clears the cached boards | ban Ann; read `get-users` and `get-users?scope=weekly` (both empty, both now cached); `strikes.unban_user(ann)`; the weekly read has Ann's row and `number_users == 1`; the guest read has Ann's row |
| U2 | the admin API path | same as U1 with the unban sent as `POST reverse("admin-user-ban", args=[ann.public_id])` `{"action": "unban"}` by a staff `APIClient`: 200, then the weekly read has Ann's row |
| U3 | the score is still re-recorded | with `mock.patch("users.leaderboard._redis", return_value=FakeRedis())` (`FakeRedis` from `users.test_leaderboard`, as `test_strikes.py` imports it): ban, unban, then `fake.z[leaderboard.ZKEY]` holds Ann's `public_id` |

Done-when lines of the brief and the tests that prove them: accept fails (F1) · absent from friend search and the
overview (F4, F5, F6) · absent even when cached before the ban (F7) · upload past the throttle gets 429 (P1) ·
throttled upload never calls moderation (P1) · username change not counted (P2) · unban clears the cached weekly
board (U1, U2).

## Implementation plan

Run every command from `backend/` with `backend/.venv` and `DATABASE_URL=""`. Tests go in
`backend/users/test_banned_players_out.py` as each step names them; create the file in step 1 with the module
docstring "Accounts follow-ups (t-20261213): banned players out of friends, photo upload throttle, unban clears the
cached boards."

1. **[opus] `backend/users/friends.py`: a request from a banned sender answers like an unknown one.** In
   `accept_friend_request` and in `decline_friend_request`, add `sender__banned_at__isnull=True` to the existing
   `FriendRequest.objects.filter(pk=req_id, receiver=request.user)` lookup, with one comment on the accept line:
   the sender is hidden while banned, the row is kept so an unban restores it, and the answer is the unknown-id 404
   so it is no ban oracle. Do not edit `cancel_friend_request`, `remove_friend`, `unblock_user` or `_get_target`.
   Add tests F1, F2, F3, F9. Done: `python manage.py test users.test_banned_players_out.BannedFriendsTests` passes
   with those four tests.
2. **[opus] `backend/users/friends.py`: hide banned accounts in `search_friends` and `friends_overview`.**
   `search_friends`: `User.objects.filter(pk__in=friend_ids, banned_at__isnull=True)` (the count already comes from
   the same queryset). `friends_overview`: add `sender__banned_at__isnull=True` to `incoming`,
   `receiver__banned_at__isnull=True` to `outgoing`, `blocked__banned_at__isnull=True` to `blocked`. Add
   `_hide_banned(payload)` above `friends_overview`: collect the `id` of every row in the payload's lists; no ids,
   return `payload`; read `User.objects.filter(public_id__in=ids, banned_at__isnull=False).values_list("public_id", flat=True)`;
   none banned, return `payload`; else return a new dict with the same keys and the banned rows left out. On a
   cache hit return `Response(_hide_banned(cached))`; do not write the filtered payload back to the cache. Extend
   the view's docstring with one sentence: a ban invalidates nobody's cache, so a cached payload is filtered
   against banned ids on the way out. Add tests F4 to F8. Done: `BannedFriendsTests` passes with all nine tests.
3. **[sonnet] `backend/backend/throttles.py`, `backend/backend/settings.py`: the throttle.** After
   `_is_username_change`, add `class PhotoUploadRateThrottle(UserRateThrottle)` with `scope = "photo-upload"`, a
   docstring (photo uploads on update-profile; each one calls the moderation service; a person changes a photo a
   few times, not dozens; only a multipart request counts, a username change does not) and
   `allow_request` returning `True` when `not _is_photo_upload(request)`, else `super().allow_request(request, view)`.
   Add `_is_photo_upload(request)` as in section 2. In `settings.py`, after the `"username-change"` line, add
   `"photo-upload": "10/hour"` with a one-line comment (each upload calls the moderation service; far above real
   use). Done: `python manage.py check` passes and
   `python -c "import django,os;os.environ['DJANGO_SETTINGS_MODULE']='backend.settings';django.setup();from backend.throttles import PhotoUploadRateThrottle as T;print(T().rate)"`
   prints `10/hour`.
4. **[sonnet] `backend/users/views.py`: apply it.** Add `PhotoUploadRateThrottle,` to the `backend.throttles`
   import block in alphabetical place (after `NameCheckRateThrottle`). Change the decorator above `update_profile`
   to `@throttle_classes([UsernameChangeRateThrottle, PhotoUploadRateThrottle])` and its comment to say each class
   counts only its own kind of request. Edit no other line of the file. Done: `git diff backend/users/views.py`
   shows exactly those two hunks.
5. **[sonnet] `backend/users/test_photo_moderation.py`, `backend/users/test_photos.py`: stop existing upload tests
   sharing one bucket.** In both files add `from django.core.cache import cache` in the import block (after the
   `django.contrib.auth` import). `PhotoHookTests.setUp`: `cache.clear()` as its first line.
   `UpdateProfilePhotoTests`: a new `setUp` directly under the class line, `cache.clear()` with the comment "the
   photo-upload throttle counts per account in the cache, and SQLite reuses pks across tests". In `test_photos.py`
   touch nothing below line 140. Done: `python manage.py test users.test_photo_moderation users.test_photos users.tests users.test_account_data_photo`
   passes.
6. **[sonnet] `backend/users/test_banned_players_out.py`: throttle tests.** Add `PhotoUploadThrottleTests` with P1
   to P4 as in section 5, at the real rate (no patched rate). Done:
   `python manage.py test users.test_banned_players_out.PhotoUploadThrottleTests` passes with four tests.
7. **[sonnet] `backend/users/leaderboard.py`, `backend/users/strikes.py`: unban drops the cached boards.** In
   `leaderboard.py`, after `remove`, add `restore(user)`: docstring (put an unbanned account back: re-record the
   score in the ZSET and drop the cached boards, so the weekly and guest boards show it at once; the drop comes
   last so the gap before the caller's commit is as short as it can be), body `record_score(user)` then
   `_drop_cached_boards()`. In the module docstring's last sentence add that `restore()` drops both at unban. In
   `strikes.unban_user` replace `leaderboard.record_score(user)` with `leaderboard.restore(user)`. Do not edit
   `ban_user` or `record_strike`. Add `UnbanBoardCacheTests` with U1 to U3. Done:
   `python manage.py test users.test_banned_players_out.UnbanBoardCacheTests users.test_strikes users.test_admin_users users.test_site_review_fixes`
   passes.
8. **[sonnet] `backend/users/migrations/0016_customuser_user_points_desc_idx.py`: the note.** Above
   `migrations.AddIndex(` add a comment: the index is built with a plain `CREATE INDEX`, not `CONCURRENTLY`, which
   blocks writes to the table while it builds; that is fine at today's table size (a few thousand accounts, well
   under a second); on a much larger table use `AddIndexConcurrently` in a non-atomic migration instead. Change
   nothing else in the file. Done: `python manage.py makemigrations --check --dry-run` prints "No changes detected".
9. **[sonnet] `docs/constraints/AUTH_CONSTRAINTS.md`, `docs/constraints/BACKEND_CONSTRAINTS.md`: keep the rules
   true.** AUTH-9: after the `username-change` scope add `photo-upload` 10/h (`update_profile`, only a multipart
   request). AUTH-13, the "Banned accounts are hidden, not deleted" sentence: add `search_friends`,
   `friends_overview` (a cached payload is filtered too) and accept/decline of a banned sender's request (the
   unknown-request 404) to the list, and say `unban_user` also drops the cached boards. BE-19: add "photo uploads
   in `update_profile`" to the endpoint list. Done: `grep -n "photo-upload" docs/constraints/AUTH_CONSTRAINTS.md`
   finds the scope, and no other rule text changed (`git diff --stat docs/constraints` shows two files, under 10
   lines).
10. **[sonnet] Final check and report.** Run the three gate-1 commands of section 5; all pass, and the `users`
    count is 316 (300 today plus 16). Write `.team/run/accounts-banned-players-out/build-report.json` with these
    follow-ups in `assumed`: (a) the ban and unban cache drops run before the admin API's transaction commits
    (risk 6), fix for both paths is `transaction.on_commit`; (b) after an unban, other players' cached overviews
    show the restored rows within 60 s, not at once; (c) a banned friend is hidden from the friend list, so it can
    only be removed through the API until the unban; (d) a 429 on upload shows the generic "Photo upload failed"
    alert, a clearer message is a frontend card; (e) `account_data._counterpart_pks` leaves out players who blocked
    the account, so their cached overview can list a deleted account for up to 60 s (found while reading, not
    changed); (f) decline of a banned sender's request answers 404 like accept, which the card did not spell out.

Choices where the card could be read two ways:
- "Friend search" is `search_friends`; `search_users` already hides banned accounts and gets a test only (F5).
- "Fails" for accept means the unknown-request 404, and decline gets the same answer, so the two actions a
  receiver has cannot be compared to detect a ban. Cancel (the sender's own outgoing request) is left working.
- The throttle counts every multipart request, also one refused before moderation (no file, too large,
  unreadable): the limit is on uploads, and counting only accepted ones would need a second code path.
- "Clears the cached weekly board" also clears the guest board, as the ban path already does for both.
