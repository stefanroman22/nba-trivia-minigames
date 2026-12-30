---
name: checks-sync
description: Bring the release checks in step with the app - write checks for what is new on dev, take out checks of what was removed, update scripts/check-coverage/map.json - and merge it into dev without the owner once the guard, a second reader and CI agree. Use before every release, for the nightly run, when a release stopped because something new has no check (SRC-COVERAGE), or when Stefan asks "are the checks up to date?".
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
- The admin panel (`/admin`): only whether it works, on one size. No layout, look or motion checks (owner, 2026-12-30).
- A row in that checker's `CHECKS.md` with its services; `node scripts/ui-check/catalog.mjs` finds a missing one.
- Run it, on a phone and a computer size (admin: computer only), and see it fail once with the feature broken in your checkout (then put it back).
- `npm run test:check-coverage` and `npm run test:check-parallel` pass (every check in exactly one lane).

## 4. Never

- Never change the app (`src/`, `backend/` and `multiplayer_server/src/` outside tests).
- Never loosen, skip or remove a check because it fails. Remove only when the feature is gone from the code, and say why.
- Never write a `gap` instead of a check you could write. A gap says what is not checked and what it waits for.
- Never touch `stopRelease`, the lanes, the detectors or the guard, and never start `dev-ci.yml`.
- The repository is public: no keys, no addresses of people.

**A new check that fails on `dev`** is read twice: wrong check → fix it; the app does something wrong → leave that check out of the update and report the bug (step 6).

## 5. Merge it yourself

The owner does not read code and gave this standing approval (2026-12-30): "No human approval needed". It covers an update of the checks
into `dev` that passes ALL of these, and nothing else:

1. Set `reviewed` in the map to the `origin/dev` commit you read and today's date. Commit on `checks-sync/<date>`, with `origin/dev` merged in.
2. Every new or changed check ran and passed, on the sizes it is for. A check that cannot run here (a blocked host) stays out.
3. `node scripts/check-coverage/guard.mjs` says "May be merged". It refuses app code, easier or removed checks, and exceptions written instead of a check.
4. A second reader: one fresh `code-reviewer` agent with only the diff and the question "does each check prove what its title says, and does
   anything here make a check easier?". A real finding is fixed, then 2 to 4 again.
5. Push, open the pull request into `dev`, CI is green on its head.
6. No release is running: no `dev-ci.yml` run started by hand that is queued or in progress. One is → wait for it, then `origin/dev` again.

Then merge it. **Guard or reader still says no after two tries: do not merge and do not argue with it.** Take that part out, merge the rest, and report the part.

## 6. What the owner hears

Nothing on a normal night. An inbox item (`node scripts/notify.mjs needs-you <file>`, docs/team/BOARD.md) only for: a bug in the app a new
check found (what a player sees, in plain words), or a part that stayed without a check for a second night. Never a question about code.
