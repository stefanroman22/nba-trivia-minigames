---
name: checks-sync
description: Bring the release checks in step with the app - write checks for what is new on dev, take out checks of what was removed, update scripts/check-coverage/map.json - and propose it as one pull request into dev, never merged. Use for the nightly run, when a release stopped because something new has no check (SRC-COVERAGE), or when Stefan asks "are the checks up to date?".
---

# Checks in step with the app

Background and the format of the map: `docs/testers/CHECK_COVERAGE.md`. Work on `origin/dev`.

## 1. Is there anything to do?

```
git fetch -q origin main dev
node scripts/check-coverage/run.mjs changed      # exit 3 = no app or check file changed since the last look
node scripts/check-coverage/run.mjs --base origin/main
```

Exit 3 and no "not covered" in the second: stop, one line. This is most nights, and it must stay cheap.
A pull request of an earlier run still open (branch `checks-sync/…`)? Continue on that branch with `dev` merged in; never open a second.

## 2. What changed for a player?

Read `git diff <reviewed.commit>..origin/dev` for `src/`, `backend/`, `multiplayer_server/src/`, with the commit messages. Sort it:

| Found | Do |
|---|---|
| a new page, game, address, game server event, admin tab, or a new feature inside an existing page | a check, and a line (or a part) in the map |
| a feature that works differently on purpose (the commit or its PR says so) | change its check to the new behaviour |
| a feature that is gone | take out its checks and its map line; each removed id in `retired` with the reason |
| a note `gap` whose "waits for …" is now there | write that check, drop the gap |
| only looks, texts, refactoring | nothing: the checks cover every size already |

The comparison only sees new parts the code lists. A feature inside an existing page is found by reading the diff, so read it.

## 3. Write the check

- Where: UI in `scripts/ui-check/specs/<suite>/`, API and game server in `scripts/logic-check/specs/`, plain logic as `scripts/test-*.mjs`
  with an npm script `test:*`, `multiplayer_server/test/` or `backend/**/tests/`. Smallest one that proves the feature works for a player.
- What it proves: the action and its result (points counted, text saved after a reload), not only that the page opens.
- A row in that checker's `CHECKS.md` with its services; `node scripts/ui-check/catalog.mjs` finds a missing one.
- Run it, on a phone and a computer size, and see it fail once with the feature broken in your checkout (then put it back).
- `npm run test:check-coverage` and `npm run test:check-parallel` pass (every check in exactly one lane).

## 4. Never

- Never change the app (`src/`, `backend/` and `multiplayer_server/src/` outside tests). A check that fails on `dev` may be a real bug: say so in the pull request.
- Never loosen, skip or remove a check because it fails. Remove only when the feature is gone from the code, and say why.
- Never write a `gap` to get past a check you could write. A gap says what is not checked and what it waits for.
- Never touch `stopRelease`, start `dev-ci.yml`, or merge.
- The repository is public: no keys, no addresses of people.

## 5. Hand over

Set `reviewed` in the map to the `origin/dev` commit you read and today's date. One branch `checks-sync/<date>`, one pull request into
`dev`. Its text, in plain words for someone who does not read code: which features got a check, which checks went and why, what is still
not checked, what failed and may be a bug. Merging waits for Stefan.
