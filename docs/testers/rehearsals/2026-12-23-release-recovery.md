# Rehearsal: a release that breaks login (2026-12-23)

The path of `docs/testers/README.md`, "After a release fails a check", run once from start to end by
`scripts/release-recovery/rehearse.mjs` on a cloud machine (Linux, Node 22). It passed: every step below went as expected. This is the run on the final order of the restore (`dev` first, then `main`);
it replaces the record of an earlier run the same day.

**No production access.** The only git remote was a bare repository in the work directory, filled with `origin/main`
(8099a09) and `origin/dev` (4df2f87). The board and the emergency record were on that same repository. The app was a
clone of it, on a local stack (Django 8130, relay 4130, web 5303) that every check started fresh and stopped.

## Repeat it

```bash
python3 -m venv <venv> && <venv>/bin/pip install -r backend/requirements.txt    # once, outside the repo
npm ci && (cd multiplayer_server && npm ci)                                      # once, in the checkout --from names
node scripts/release-recovery/rehearse.mjs --work <new dir> --venv <venv> [--from <checkout>]
```

`--from` (default: this checkout) needs `origin/main`, `origin/dev` and real `node_modules` directories. The script
exits 1 at the first step that does not go as expected. Each step's full output is `<work>/<n>-<step>.log`.

## What happened

The release changed one line of `login_view` (`backend/users/views.py`: `is None` became `is not None`) and added one
file, `docs/rehearsal-released-work.md`, that stands for the other work in a release.

| Step | Result | Time |
|---|---|---|
| Set up: bare repository with main and dev, a clone of it | ready | 3 s |
| Before the release | LC-AUTH-01 passed | 20 s |
| The release, on main and dev | pushed | 1 s |
| Detected: the check after the release | **LC-AUTH-01 failed** (first time) | 16 s |
| The path in a dry run (no apply flags) | exit 0, no ref of the repository changed | 16 s |
| The path: retry, restore, ticket, owner told | **LC-AUTH-01 failed** again; dev updated, then main has the last good files; exit 1 | 16 s |
| After the restore | **LC-AUTH-01 passed** | 15 s |
| The fix: `reapply`, one line, push to main, back-merge into dev | on main and dev | 1 s |
| `recheck`: the failed check and two neighbours | **LC-AUTH-01 passed**, LC-AUTH-02 and LC-AUTH-04 passed; ticket Done | 31 s |
| What is left | the released file on main and dev, the break on neither, main's history kept, emergency `fixed` | 0 s |

What the failing check said: `POST /api/login/ username, correct password: HTTP 401 "Incorrect email, username or
password." (expected HTTP 200)`, and three more like it. The dry run ran the check once more as well, so it failed three
times in all.

Exit 1 of the path is right here: `users/views.py` is an owner-only surface, so the owner is told at once that the fix
waits for him. The message at the end: "After release 7f8bdb7 players cannot log in (LC-AUTH-01). Players were back on the last good
version after 1 min. Fixed by 67b90a8. The next promotion is yours to start."

## Stand-ins: what this does not prove

| Real step | In the rehearsal |
|---|---|
| The security gate on the restore commit (`security/pr-scan`, at most 20 min) | `--gate none`; the wait and its failure are covered by a unit test with a replaced gate |
| The Vercel deploy after a push to main | the local stack runs the checkout of the bare main; a real restore takes the gate and the deploy on top of these times |
| The team run that builds the fix, its QA and review | a scripted one-line commit |
| The owner's OK on the held fix | none was asked; the script pushed the fix |
| The neighbours that release-select picks (a login fix is a full run) | two named by hand with `--neighbours` |
| The live site and the relay | not touched |
| `main` moving on during the fix, a refused push to `dev` or `main` | not rehearsed; covered by tests on local repositories |
