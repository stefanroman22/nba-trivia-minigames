---
id: "t-20261223-releases-are-collected-approved-work"
title: "Releases are collected: approved work waits on dev until the owner releases it"
status: "QA"
priority: "P1"
category: "pipeline"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/releases-are-collected"
commit: ""
model: "sonnet · medium"
createdAt: "2026-12-23T13:29:58.498Z"
updatedAt: "2026-12-24T01:32:57.019Z"
doneAt: ""
---
## Goal
Nothing reaches production by itself: approved work collects on `dev`, and one release goes out when the owner says so.

## Context
The owner, 2026-12-23:
```
i approve but lets not keep pushing stuf to prod becasue that will caseu a lot of chekc and usage , no or pushing prod does not eqaul shipping, for now lets wait on this wait for more stuff to come from otehr work and when we have mro work done, in dev do the sip, run the cheks
```
On 2026-12-23 `auto-promote.yml` released again minutes after his own release, because every new commit on `dev` carried an owner-review trailer. This replaces the automatic promotion of his 2026-12-07 rule (CLAUDE.md, "Exception — the owner review"). The switch is `ownerGate.autoPromote` in `.claude/team/config.json`, now "approved" (`docs/team/PIPELINE.md` section 17).

## Scope
1. Set `ownerGate.autoPromote` to "off".
2. Record the rule where agents read it: CLAUDE.md "Shipping", `docs/team/PIPELINE.md` (the opening part and section 17), `docs/team/OWNER_PROFILE.md`, one dated entry in `docs/team/DECISIONS.md`. The rule: "ship" means to `dev`; production is a separate, collected release that only he starts; the full checks run once per release.
3. The report's production part (`scripts/notify.mjs report`) says how many changes wait on `dev` and since when, so he can choose the moment. If it already does, leave it.

## Constraints
- The owner review and its trailers stay: they still decide what reaches `dev`.
- Checker fixes with `Target = main` keep their own flow; this ticket does not change them.
- The gate reads the switch from `main`, so it takes effect with the next release. Say that in the ticket.

## Done when
- `node scripts/team/promote-gate.mjs --base origin/main --head HEAD` prints `eligible: false` with the switch as the reason, also for a range where every commit is cleared (a test covers it).
- `git grep -n autoPromote` shows no document that still says approved work is promoted automatically.
