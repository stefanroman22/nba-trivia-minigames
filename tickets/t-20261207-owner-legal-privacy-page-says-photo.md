---
id: "t-20261207-owner-legal-privacy-page-says-photo"
title: "[owner · legal] Privacy page says photo upload is off, the profile offers it"
status: "Done"
priority: "P1"
category: "frontend"
difficulty: ""
target: "dev"
source: "site-review 2026-12-07 S-11"
needsOwner: false
paused: false
attempts: 0
branch: "team/owner-legal-privacy-page-says"
commit: "ba5e72bcd8ae389e6bda65afed26a1c5bda944cb"
model: "sonnet · medium"
createdAt: "2026-12-07T08:36:05.491Z"
updatedAt: "2026-12-23T12:34:55.920Z"
doneAt: "2026-12-23T12:34:55.920Z"
---
## Goal
What the privacy page says about profile photos matches what the site does.

## Context
Independent review, 2026-12-07. `src/app/privacy/page.tsx:52` states that photo upload is switched off. The profile UI offers it (`src/views/UserProfile.tsx:114-117`, `ProfileSettings.tsx:262`).

## Scope
In: either the sentence on the privacy page, or the upload control. Out: everything else on both pages.

## Constraints
Legal text is the owner's decision (owner-only surface). Changing the Privacy page may need the 14-day notice the Terms describe.

## Done when
- The owner has chosen which side changes.
- The privacy page and the profile agree.
