---
id: "t-20270101-security-weekly-scan-2027-01-01-5-new-2"
title: "[security] Weekly scan 2027-01-01: 5 new (2 high, 2 medium, 1 low)"
status: "To Do"
priority: "P0"
category: "fullstack"
difficulty: ""
target: "dev"
source: "security-check fp:936dd37528a5b668,c457b1b7f1989376,71c33b8a1244bcc0,69d19eeab93a8e4e,e7a573914737104b run:gh-53183215758"
needsOwner: false
paused: false
attempts: 0
branch: ""
commit: ""
model: ""
createdAt: "2027-01-01T18:54:07.120Z"
updatedAt: "2027-01-01T18:54:07.120Z"
doneAt: ""
---
## Security scan 2027-01-01: 5 new finding(s) — 2 high, 2 medium, 1 low
Weekly full-repository security scan (gitleaks over the full git history, osv-scanner on the lockfiles, Claude security review with .security/scan-instructions.md), run https://github.com/stefanroman22/nba-trivia-minigames/actions/runs/53183215758. Only findings with confidence ≥ 8 that are not already ticketed; groups are one root cause each, most severe first. This ticket is public: it names what to fix and where; each finding's full details (how it is reached, the code) stay encrypted on the branch security-state. See docs/security/README.md.
Work order: fix the groups top to bottom, one commit is fine. Every step below names its file. Do not weaken a check to make a finding disappear; a false positive goes into .security/ignore.json with a reason instead.
## 1. [HIGH] Vulnerable dependencies in package-lock.json (3 packages)
Category dependency · area deps · 3 finding(s) · confidence 8–8
### Affected files
- `package-lock.json` — ws@8.23.2: 2 advisories [high, confidence 8, fp c457b1b7f1989376]
- `package-lock.json` — @isaacs/nonrecursive-glob-match@1.1.0: minimatch: DFA cache eviction bypass causes excessive memory retention in minimatch with fixed patterns [medium, confidence 8, fp 71c33b8a1244bcc0]
- `package-lock.json` — minimatch@11.0.12: 3 advisories [medium, confidence 8, fp 69d19eeab93a8e4e]
### Fix steps
1. Upgrade ws from 8.23.2 to 8.23.4 or later in `package-lock.json` (`npm install ws@8.23.4` for a direct dependency, an `overrides` entry for a transitive one).
2. Upgrade @isaacs/nonrecursive-glob-match from 1.1.0 to 1.1.11 or later in `package-lock.json` (`npm install @isaacs/nonrecursive-glob-match@1.1.11` for a direct dependency, an `overrides` entry for a transitive one).
3. Upgrade minimatch from 11.0.12 to 11.0.25 or later in `package-lock.json` (`npm install minimatch@11.0.25` for a direct dependency, an `overrides` entry for a transitive one).
### Acceptance criteria
- osv-scanner reports none of the packages above in `package-lock.json`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: c457b1b7f1989376, 71c33b8a1244bcc0, 69d19eeab93a8e4e.
### How to verify (test to add)
- The tests of the area `package-lock.json` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 2. [HIGH] ws@8.23.2: 2 advisories
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `multiplayer_server/package-lock.json` — ws@8.23.2: 2 advisories [high, confidence 8, fp 936dd37528a5b668]
### Fix steps
4. Upgrade ws from 8.23.2 to 8.23.4 or later in `multiplayer_server/package-lock.json` (`npm install ws@8.23.4` for a direct dependency, an `overrides` entry for a transitive one).
### Acceptance criteria
- osv-scanner reports none of the packages above in `multiplayer_server/package-lock.json`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 936dd37528a5b668.
### How to verify (test to add)
- The tests of the area `multiplayer_server/package-lock.json` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 3. [LOW] Relay re-checks a socket's token without binding it to the socket's player, so a watch-identify lets account A act with account B's token
Category auth-bypass · area multiplayer · 1 finding(s) · confidence 8–8
### Affected files
- `multiplayer_server/src/index.js:1337` — Relay re-checks a socket's token without binding it to the socket's player, so a watch-identify lets account A act with account B's token [low, confidence 8, fp e7a573914737104b]
### Fix steps
5. multiplayer_server/src/index.js, `identify` handler: move `socket.token = asGuest ? null : token;` below the `watch === true` early return, so a watch-only identify never replaces the token of the player this socket is seated as
6. multiplayer_server/src/index.js, `verifiedUid()`: after `identity.verifyToken(socket.token)` return null (and emit identifyError) unless `verdict.user.id === socket.uid`
7. multiplayer_server/src/index.js, `challengeFriend` and `friendsOnline`: keep passing socket.token to friends.findFriend / friends.friendIds only after the check above, so the friend list always belongs to `uid`
### Acceptance criteria
- A gated relay action succeeds only when the token the relay verifies belongs to the same account as socket.uid; a watch-identify with another account's token changes neither the seated player nor the token used for that player's checks.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: e7a573914737104b.
### How to verify (test to add)
- multiplayer_server/test/hardening.integration.test.js: a socket identifies with account A's token, then sends identify {token: B's token, watch: true}; assert that `challengeFriend` to a player who is only B's friend answers challengeError "You can only challenge your friends." and no challengeReceived reaches that player, and that after the fake backend starts answering 403 account_banned for A's token, `findMatch` on that socket answers matchError instead of queueing.
