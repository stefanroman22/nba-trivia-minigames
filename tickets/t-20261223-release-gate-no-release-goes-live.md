---
id: "t-20261223-release-gate-no-release-goes-live"
title: "Release gate: no release goes live unless login, games and online play pass"
status: "Backlog"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: true
attempts: 0
branch: "review/release-gate-no-release-goes"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T13:02:39.254Z"
updatedAt: "2026-12-27T10:50:50.637Z"
doneAt: ""
---
## Goal
A release to production is refused when a player could not log in, stay logged in, play any game, edit the profile or play online on exactly the commit being released.

## Context
The owner, 2026-12-23:
```
for the onlien chekc you should have a pipelin that does it - have some tets uers in databse, logg both in in app in a browser somehow, play onlin couple games, epxlore eahc edge case, play multipleyr betwene themeslevd only somwho, play with code and room and test this thes eplayers do not show up in statistci , tables of players etc , are purely in the test enviroment - find best system to do theis stuff such that any push to prod is surely not breaking anything and eveyrhing is cheked before a breakage can affect isers. This app will srve million and we cnanot allow any features not wrikg, players beieng signed out, not beig able to sign in, play online etc
```
Today `.github/workflows/dev-ci.yml` lets `promote` push to `main` after lint, gitleaks and the security gate only. No functional check blocks a release, by hand or automatic (`auto-promote.yml`). The checks exist: Logic Check (`scripts/logic-check/CHECKS.md`), UI check (`scripts/ui-check/CHECKS.md`, suites account, games, multiplayer with two logged-in browsers) and the runner `scripts/smoke/run.mjs`, but they run daily or weekly on `origin/main`, after players have the release (`docs/testers/README.md`). Test users (testuser1 to testuser6, `scripts/check-core/lib/accounts.mjs`) live only in each run's own database, so they can never reach production's tables or statistics. A smoke of 24 checks took about 6 minutes on Actions on 2026-12-23.

## Scope
1. A reusable job in `dev-ci.yml` that runs on `workflow_dispatch` and that `promote` needs. It tests the exact commit the security gate scanned (`needs.security-gate.outputs.sha`), as a production build on a local stack, not `origin/main` and not whatever dev has become.
2. What it runs: every `LC-AUTH-`, `LC-SIGNUP-`, `LC-PROFILE-`, `LC-GAMEDATA-` and `LC-ROOMS-` check; `AC-LOGIN-01`, `AC-LOGIN-02`, `AC-SIGNUP-02`, `AC-PROFILE-01`, `AC-GOOGLE-01`; `GM-*-perfect` on one phone and one desktop; every `MP-*` check on pair A. Keep the list in one selection file next to the smoke's. Split it over parallel jobs.
3. A failure is retried once, on its own. Failing twice blocks the release. A check that passes only on the retry is listed as flaky in the summary and never hidden.
4. A blocked release names the failing checks in plain words in the job summary and opens one inbox item for the owner (`scripts/notify.mjs needs-you`), deduplicated per commit.
5. The same gate for the other way to `main`: the ship skill's `Target = main` flow (`.claude/skills/ship/SKILL.md`) needs a green result for the commit before it pushes.
6. An emergency input `skip_functional_gate` with a required reason, for a manual run by the owner only. `auto-promote.yml` can never set it, and its use is written to the run record.
7. `docs/testers/README.md`, `docs/DEPLOYMENT.md` and the promote-to-prod skill describe the gate.

## Constraints
- Reuse the existing checks and runner. Do not weaken, skip or quarantine a check to get the gate green: a check that is wrong gets fixed.
- No production secret, database or relay in the job. No paid service: GitHub-hosted runners on a public repository are free.
- Target: 25 minutes or less from dispatch to the push. Say in the ticket what it really takes.

## Done when
- A run on a test branch with login deliberately broken ends with `promote` not started and `AC-LOGIN-01` named in the summary; the same for a relay change that breaks `MP-RESULT-01`. Link both runs.
- A run on healthy dev passes every selected check in a dry mode that does not push. Link it and give its duration.
- `node --test` on the new selection and gate scripts passes.
