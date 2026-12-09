---
id: "t-20261207-account-deleting-an-account-on-a-phone"
title: "Account: deleting an account on a phone lands on the home page (AC-BLOCK-01), and re-check AC-LOGIN-01"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: "standard"
target: "dev"
source: "checks 2026-12-07 local run"
needsOwner: false
paused: false
attempts: 0
branch: "team/account-deleting-an-account"
commit: "5582b379d28dd5aab4e6ebac2c6e02f0f832fe17"
model: "opus · medium"
createdAt: "2026-12-07T08:36:47.067Z"
updatedAt: "2026-12-09T09:53:59.349Z"
doneAt: "2026-12-09T09:53:59.349Z"
---
## Goal

After a player deletes their account on a phone, they see the same signed-out state as on desktop, and the account checks pass on every viewport.

## Context

A browser run of the checks on 2026-12-07 (dev mode, local stack) found two things in the account flows.

1. `AC-BLOCK-01` fails on phone-390, three runs out of three, and passes on desktop-1366: after "delete account" the throwaway user ends on `/` (the landing page) instead of the profile page's signed-out card (`section.ps-empty`). `src/views/ProfileSettings.tsx:135-155` only dispatches `logout()`, with no redirect, so what sends a phone user home was not found. Either the app navigates home only on phones (inconsistent), or there is a timing race, or the check is wrong for phones.
2. `AC-LOGIN-01` failed on a hydration error in the console. Its cause was a `Button` attribute that differed between the server and the first client render for players with reduced motion; that is fixed (`src/components/ui/Button.tsx` now uses `useReducedMotionSafe`). On phone-390 the "Welcome back" step was missed once and did not reproduce; treat it as noise unless it comes back.

## Scope

In: the account delete flow on phone widths (`src/views/ProfileSettings.tsx`, whatever navigates after `logout()`), and `scripts/ui-check/specs/account/` if the check turns out to be wrong.
Out: the delete endpoint, what is deleted, and any wording on the confirm dialog.

## Constraints

- Tighten a check to the real behaviour; never loosen or skip one to get it green.

## Done when

- The cause of the phone-only landing on `/` is named in the ticket log.
- `node scripts/ui-check/run.mjs --only "AC-BLOCK-01,AC-LOGIN-01" --vp all --mode dev` passes on all 7 viewports.
