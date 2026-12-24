---
id: "t-20261224-a-guest-joins-a-friend-s-tic-tac-toe"
title: "A guest joins a friend's Tic-Tac-Toe room by link, without signing up"
status: "Backlog"
priority: "P2"
category: "multiplayer"
difficulty: ""
target: "dev"
source: "marketing proposal P-12"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2026-12-24T01:09:52.744Z"
updatedAt: "2026-12-24T01:09:52.744Z"
doneAt: ""
---
## Goal
A friend who receives a room invite can type a nickname and play the Tic-Tac-Toe duel without signing up first, so an invite brings a player instead of a login screen.

## Context
Owner question first: may a guest join a friend's room without an account?

From marketing proposal P-12 (`docs/marketing/proposals.md` on `dev`). Tic-Shaq-Toe, HoopGrids and Hoop Grid let a guest in by code or link, known from search results only. Today `src/components/MultiPlayer/FriendPlay.tsx` and `src/components/MultiPlayer/MultiplayerPanel.tsx` ask a guest to log in before anything else. The relay (`multiplayer_server/`) identifies players by account.

## Scope
In: joining a friend's Tic-Tac-Toe room by its code or link as a guest with a nickname; the host stays a signed-in player.
Out: guests hosting a room, public matchmaking for guests, other games, points or history for guests.

## Constraints
- Touches sign-in and the relay, both owner-only surfaces: a design round first, and the finished work is held for the owner. The relay is deployed only on his word.
- A guest earns no points; the signed-in host's points must not become easier to farm by playing against guests. The design says how.
- A nickname passes the same name rules as an account name and is not kept after the room closes. If the privacy page needs new text, that text goes to the owner.

## Done when
- A new ui-check id opens a room link in a signed-out browser context, enters a nickname and finishes a Tic-Tac-Toe match against the signed-in host; `node scripts/ui-check/run.mjs --only "<that id>" --mode dev` passes.
- `npm test` in `multiplayer_server/` covers a guest who joins, drops and reconnects, and a guest refused by public matchmaking.
- A test shows that the guest is credited nothing.
