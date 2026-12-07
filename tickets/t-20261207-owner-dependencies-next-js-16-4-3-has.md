---
id: "t-20261207-owner-dependencies-next-js-16-4-3-has"
title: "[owner · dependencies] Next.js 16.4.3 has published advisories: move to the patched 16.4.x"
status: "Done"
priority: "P1"
category: "CI/CD"
difficulty: "standard"
target: "dev"
source: "site-review 2026-12-07 followups"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: "912e0c4"
model: ""
createdAt: "2026-12-07T08:36:38.596Z"
updatedAt: "2026-12-07T08:40:30.933Z"
doneAt: "2026-12-07T08:40:30.933Z"
---
> Done on 2026-12-07: `next` 16.4.3 → 16.4.6 (commit 912e0c4). The promotion to `main` marks this ticket Done.

## Goal

The frontend runs a Next.js release without known advisories.

## Context

`next build` on 2026-12-07 stopped once with a notice that 16.4.3 is affected; `npm audit` lists seven advisories for `next` (all rated moderate, fixed after 16.4.4). Five concern features this app does not use (`use cache`, `unstable_cache`, Cache Components, the Edge runtime: none appears in `src/` or `next.config`). Two could apply: the SVG check in image optimization and the internal response header on Edge routes. Risk today is low, not zero.

`npm audit` also lists 25 high and 2 critical findings; nearly all come through the dev-only `@lhci/cli` (Lighthouse) chain and through `socket.io-client`. They need a separate look.

## Scope

- Bump `next` (and `eslint-config-next` if pinned to it) to the latest 16.4.x; `package-lock.json` changes with it.
- Read the release notes between the two versions for anything touching `next/dynamic`, `error.tsx` or metadata routes.

## Constraints

- A patch release only; no move to a new minor in this card.
- `package-lock.json` is an owner-only surface: this is held for the owner.

## Done when

- `npm audit` lists no advisory for `next`.
- `npm run build` and `npm run lint` pass; `node scripts/ui-check/run.mjs --only "G-LAYOUT-01,GM-SHELL-01" --vp all --mode dev` passes.
