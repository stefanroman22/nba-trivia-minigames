---
id: "t-20261208-seo-agent-weekly-research-of-seo-and"
title: "SEO agent: weekly research of SEO and GEO, competitors and new ways to grow traffic"
status: "Done"
priority: "P2"
category: "devops"
difficulty: ""
target: "dev"
source: "owner chat 2026-12-08"
needsOwner: false
paused: false
attempts: 0
branch: "team/seo-agent-weekly-research-of"
commit: "b7c286afc21f6cf207d1a8a5f909507efd7ac67d"
model: "opus · medium · plan sonnet"
createdAt: "2026-12-08T08:13:37.127Z"
updatedAt: "2026-12-12T02:20:59.184Z"
doneAt: "2026-12-12T02:20:59.184Z"
---
## Goal
Every weekly SEO run ends with researched, checked ideas for growing traffic, not only verdicts on the audit: the seo agent uses all the run's data (indexing, on-page, Search Console queries), studies what comparable sites do, researches current SEO and GEO (generative engine optimisation: being found and cited by AI answers such as Google AI Overviews, ChatGPT and Perplexity) practice online, brainstorms improvements, verifies each proposal against sources before proposing it, and files the good ones.

## Context
The owner, in the report chat (2026-12-08), approving Marketing D4 (SEO phase 2 weekly):

```
Yes use all.data needed then the agent analyseize, brainstorm, checks documentjoms what other are doing researched indpeneldy how to increase traffic one he comes with solution he should research it as well online maybe finding new stuff agent also does constant SEO and geo research to check improvements he can do new stuff
```

Today the agent (`.claude/agents/seo.md`, model fable, skills `.claude/skills/seo`, `seo-indexing`, `seo-onpage`) only judges each failing check and Search Console verdict (card / owner action / wait). `scripts/seo/run.mjs` launches it with `claude -p` on the GitHub runner, where the open web is reachable. Phase 2 weekly is the marketing ticket `mkt-seo-weekly-phase2` (D4 approved the same day). Competitors are already tracked by the marketing scout: `docs/marketing/competitors.md`, `docs/marketing/proposals.md`; reuse them, do not keep a second list.

## Scope
In: a research step in the seo agent's brief and skills (`.claude/agents/seo.md`, `.claude/skills/seo/SKILL.md`, a new `seo-research` playbook if it reads better): (1) analyse the run's data for opportunities (pages close to page one, queries with impressions and no page that answers them, pages AI answers could cite); (2) look at what 3-5 comparable sites do on those queries; (3) research current SEO and GEO guidance online (Google Search Central first, then reputable sources), noting dates; (4) brainstorm, then check each idea against those sources and the site; (5) file the ideas that survive as findings with their sources, the rest as a short "considered, not now" list. A research notes file (`docs/seo/research.md`) keeps what was already checked, with dates, so the next run builds on it instead of repeating it. The run record says how many ideas were proposed.
Out: product code (the agent never edits it; ideas become tickets), the deterministic audit scripts, the marketing scout's competitor list format.

## Constraints
- The repository is public: no Search Console query, number or private figure in `docs/seo/research.md`, a ticket, the record or the log; query-level reasoning stays in the run's private files as today.
- The agent stays read-only on product code and files nothing that costs money; a paid tool or account becomes an owner action, not a ticket.
- Every proposal names its source (URL and date) or the site evidence it rests on; an idea with neither is not filed.
- This changes when the agent runs: the gate in ticket "SEO weekly: call the seo agent only when the run has something to judge" must not skip the weekly research. Settle the two together (owner question pending in the report chat, 2026-12-08).

## Done when
- `node --test scripts/seo/` passes.
- A run of the SEO weekly workflow (`workflow_dispatch`, board `dry`) produces a REPORT.md with a research section: at least three ideas, each with a source URL and a date, and a "considered, not now" list; and `docs/seo/research.md` exists with no query string or Search Console number in it (`grep -cE '[0-9]+ (impressions|clicks)' docs/seo/research.md` prints 0).
