---
id: "t-20261223-working-branches-must-not-use-up-vercel"
title: "Working branches must not use up Vercel's daily deployments"
status: "QA"
priority: "P0"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-23"
needsOwner: true
paused: false
attempts: 0
branch: "review/working-branches-must-not-use"
commit: ""
model: "opus · medium"
createdAt: "2026-12-23T14:26:43.691Z"
updatedAt: "2026-12-23T15:22:03.770Z"
doneAt: ""
---
## Goal
Working branches no longer use up Vercel's daily deployments, so a release or an urgent fix can always go out.

## Context
On 2026-12-23 several agent sessions worked in parallel. From about 13:52 UTC Vercel answered most pushes with "Deployment rate limited, retry in 24 hours", for `dev` and for every other branch. The newest 100 deployments fall between 12:14 and 14:20 UTC: 35 for `dev`, 17 for `review/*`, 32 for `claude/*`, 4 for `main`, 12 not identified. Each push builds twice, once for the `nba-minigames` project (repository root) and once for `backend` (root directory `backend/`). A production release needs one deployment in each, so while the limit holds nobody can release or ship a hotfix. Neither `vercel.json` nor `backend/vercel.json` limits which branches deploy.

## Scope
1. In both `vercel.json` files, switch automatic deployments off for every branch except `main` and `dev`, with `git.deploymentEnabled` (branch patterns, https://vercel.com/docs/project-configuration/git-configuration). Vercel reads the file from the pushed commit, so branches cut before this change keep deploying; say so in the ticket.
2. For `dev`, build only what changed: no `backend` deployment when nothing under `backend/` changed, and none at all for commits that touch only documents, agents, skills or pipeline scripts. First check in Vercel's documentation whether a build cancelled by an ignore command still counts toward the daily limit. If it does, use another way or leave `dev` as it is, and write down which.
3. `main` always deploys both projects, whatever changed.
4. Before the release gate or the promote job starts, warn when today's deployments are close to the limit or the last statuses say "rate limited": the release stops with a plain message instead of going half live. The limit's number comes from Vercel's documentation, with the source in a comment.
5. Check that nothing relies on a preview of another branch: `.github/workflows/`, `scripts/`, docs/DEPLOYMENT.md. Update docs/DEPLOYMENT.md.

## Constraints
- No plan upgrade and no paid option.
- While building this, push as little as possible: every push to a branch cut before this change costs two deployments.

## Done when
- A push to a new `review/` branch cut from the changed `dev` creates no Vercel deployment in either project (check the commit's statuses).
- A test or dry run of the pre-release check stops on a commit whose status says "rate limited".
- docs/DEPLOYMENT.md lists which branches deploy and why.
