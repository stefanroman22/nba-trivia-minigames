---
id: "t-20261223-small-releases-run-only-the-affected"
title: "Small releases run only the affected checks, big ones run everything"
status: "Done"
priority: "P1"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: false
paused: false
attempts: 0
branch: "team/small-releases-run-only-the"
commit: "06f50a0550902ed946d805c812209fd549593b68"
model: "opus · medium"
createdAt: "2026-12-23T13:49:55.718Z"
updatedAt: "2026-12-26T10:11:39.765Z"
doneAt: "2026-12-26T10:11:39.765Z"
---
## Goal
A small, isolated release runs only the checks its changes can affect; a big or hard-to-trace release runs everything.

## Context
The owner, 2026-12-23:
```
if any of the piepleine fails for a thing post relase from any hekc a ticket is generated, solved on the sprot - not waitng for nex flow and pushe and then tets gain. also lets have some optimziation for these checks: if the promotion to pod and relase are s,all isolated no need to run all posisble checks, if the ppormotion is big hard to trakc in terms of depecneides then its safe to check all stf, when smalelr chekc only what code might be affcetd
```
This builds on the ticket "Release gate: no release goes live unless login, games and online play pass", which runs the full list every time. The checks already carry `services` tags (`scripts/ui-check/CHECKS.md`, `scripts/logic-check/CHECKS.md`: auth, profile, rooms, relay, games.<game>, game-data and so on).

## Scope
1. One script that takes the range `main..candidate` and prints the checks to run with the reason for each, used by the release gate, the after-release checks and the hotfix path.
2. It maps changed files to services by following imports from the changed file to the pages and games that use it, not by folder names alone. The API side maps by app and URL; the relay counts as rooms, matchmaking and every online game.
3. **Always run, whatever changed:** log in and stay signed in, one game played to the end, one private-room match, every page opens. Target: 6 minutes or less.
4. **Run everything** when any of these is true: a changed file has no clear mapping; a shared piece changed (the game shell `MiniGame.tsx`, the API client, the store, sign-in, the socket protocol, shared styles, dependencies, build or framework config, settings, a migration, a workflow); more than a set number of services is affected; more than a set number of commits; the last full run on this line failed or is older than 7 days. Put the numbers in config with the reason for them.
5. Documentation, agent and pipeline files alone run only the always-run set.
6. The job summary and the promote report say in one line: small or full, why, and what was left out.
7. The Sunday run stays complete, so a wrong mapping is found within a week. A check that was left out before a release and fails afterwards is reported as a hole in the mapping, and the mapping is fixed in the same ticket.

## Constraints
- When unsure, run more. The script may never return an empty list or leave out the always-run set.
- Do not change what a check asserts.
- GitHub's runners are free for this public repository, so the gain is time, not money: never trade a real risk for a few minutes.

## Done when
- `node --test` covers: one game's renderer only, a profile change, the relay, a shared file, a migration, a dependency bump, docs only, an unknown file, a large range.
- Replayed on the last 10 releases of `main`: a table with small or full, the checks chosen and the time saved. For each release later followed by a regression ticket, the check that found it is among those chosen.
