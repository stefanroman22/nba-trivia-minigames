# Do the checks match the app?

The release checks are code. They do not know by themselves that a page was added or a feature removed. Three things keep them in step
(owner's request, 2026-12-30). None of them runs on a push to `dev`.

| | When | What it does |
|---|---|---|
| **The comparison** (`scripts/check-coverage/run.mjs`) | every release, in the lane "Small tests, and whether the checks match the app" | reads what the app has now and stops the release when a part has no check and no written gap |
| **The small tests** (`scripts/check-parallel/small.mjs`) | the same lane | every `scripts/test-*.mjs`, the game server's tests and Django's. Found by looking: a new one joins by itself |
| **The skill `checks-sync`** (Claude) | before every release (first step of `promote-to-prod`), every night, or on request | reads what changed on `dev`, writes and removes checks, and merges that into `dev` by itself when the guard agrees |

The update before a release is finished and merged before the checks start; from then on no AI changes a check to get that release through.
A release started with the button on GitHub skips the update (no Claude runs there): the comparison still stops it when something new has no check.
The nightly run keeps the update before a release short.

## What the comparison knows

It lists from the code: pages (`src/app`), games (the catalogue), API addresses (`urls.py`), game server events (`socket.on`), admin tabs. Each
must be in `scripts/check-coverage/map.json`.

**Stops the release**
- a part that is in no feature of the map
- a feature with no check, no test and no gap
- a feature that counts on a check or test that does not exist
- a check the live version had that is gone without a reason in `retired`

**Only named in the summary**: written gaps, checks removed with a reason, checks that assert less than in the live version, features that are gone
(their checks can go), source files added since the last look.

**What it cannot see.** A new feature inside a page that exists already, unless it brought a new address, event or tab. It names new source files, no
more; the night job reads the changes for those. And it proves that a check exists, not that it is a good one.

## The map

```json
{"name": "Friends", "parts": ["api:/api/send-friend-request/"], "files": ["src/…"], "checks": ["AC-FRIENDS-*"], "tests": ["backend/…"], "gap": "…"}
```

- `parts`: as `node scripts/check-coverage/run.mjs parts` prints them. `files`: for a feature the code does not list.
- `checks`: ids of `CHECKS.md`, `*` allowed. `tests`: files of small tests.
- `gap`: what is not checked and why. **This is the exception that lets a release go on**; it is shown at every release.
- `retired`: `{ "check": "G-OLD-01", "why": "the page is gone" }`. Can go once the live version no longer has the check.
- `reviewed`: the `dev` commit the map was last looked through for.

**`stopRelease`** is the one setting: `true` stops the release, `false` turns all of it into a warning in the summary. The small tests always count.

## Without approval

The owner cannot judge test code, so nobody asks him (his decision, 2026-12-30). `scripts/check-coverage/guard.mjs` decides instead. It refuses an
update that touches anything but checks, removes a check of something the app still has, makes one easier (fewer assertions, a skip), writes
an exception instead of a check, or changes `stopRelease`. Next to it: the checks ran and passed, a second reader looked, and CI is green.

It counts assertions, it does not understand them: a check rewritten with as many but weaker assertions gets past it. That is the second
reader's job, and the risk that is left. A merge into `dev` never releases anything.

## By hand

```
npm run check:coverage -- --base origin/main
node scripts/check-parallel/run.mjs lane small
node scripts/check-coverage/guard.mjs
```
