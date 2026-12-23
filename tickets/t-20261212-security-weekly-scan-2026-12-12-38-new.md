---
id: "t-20261212-security-weekly-scan-2026-12-12-38-new"
title: "[security] Weekly scan 2026-12-12: 38 new (4 critical, 22 high, 7 medium, 5 low)"
status: "Done"
priority: "P0"
category: "fullstack"
difficulty: ""
target: "dev"
source: "security-check fp:fa812a6572e2713b,27795bd17d5909c5,cb5657517abb56e0,b4361d0ee45c3f51,ab714639382b2015,26e6c29533aaeea4,f5cfdbd3d198b702,8c389b105ae7219c,8cd9c7970e4c00de,c18d06ce4ae6a21d,bbb708e83dde96ee,81481de831763bc6,081bcc8d4999f981,77d9f340230ebbc4,baa1e98ee81db6d8,556fa7837f9f918e,94ee5ceb922a2255,28be675c98a378b6,2dd8bbf12d5d8b68,156b57707c75b5bb,f88cbc5fd6700ef3,171a6d7908476947,bf3974916637a159,ab903f9d05a16ecd,28f1f25b99323036,2b40798e16e3ec5f,35f8d267f2434028,658ea9c0171ed096,8efd531fea13e567,a12d9466c9d43af0,ad98c8c64a1e0bf3,6c02484d6c9b9e99,1bfd19ae5c529e14,a7fb6b8ef67061b1,10a374fc1afc9fe0,daabdc9a601d7e08,05befd676b9d3cc8,15ab58ba988e0ffb run:gh-48928884109"
needsOwner: false
paused: false
attempts: 0
branch: "team/security-weekly-scan-2026-12"
commit: "f1de1e87e59d26eb65bd2aba1f3c20eb7af4ced1"
model: "backend sonnet · medium / frontend sonnet · medium"
createdAt: "2026-12-12T04:13:05.196Z"
updatedAt: "2026-12-23T12:35:01.760Z"
doneAt: "2026-12-23T12:35:01.760Z"
---
## Security scan 2026-12-12: 38 new finding(s) — 4 critical, 22 high, 7 medium, 5 low
Weekly full-repository security scan (gitleaks over the full git history, osv-scanner on the lockfiles, Claude security review with .security/scan-instructions.md), run https://github.com/stefanroman22/nba-trivia-minigames/actions/runs/48928884109. Only findings with confidence ≥ 8 that are not already ticketed; groups are one root cause each, most severe first. This ticket is public: it names what to fix and where; each finding's full details (how it is reached, the code) stay encrypted on the branch security-state. See docs/security/README.md.
Work order: fix the groups top to bottom, one commit is fine. Every step below names its file. Do not weaken a check to make a finding disappear; a false positive goes into .security/ignore.json with a reason instead.
## 1. [CRITICAL] Leaked secrets (2)
Category secret · area backend, tooling · 2 finding(s) · confidence 9–9
### Affected files
- `backend/backend/settings.py` — Leaked generic-api-key credential in backend/backend/settings.py [critical, confidence 9, fp fa812a6572e2713b]
- `scripts/seo/onpage.test.mjs` — Leaked generic-api-key credential in scripts/seo/onpage.test.mjs [critical, confidence 9, fp 27795bd17d5909c5]
### Owner actions first (the pipeline cannot do these; they are in the owner's inbox too)
- Revoke / rotate every credential below at its provider BEFORE anything else: the leaked value stays valid, and readable by anyone who clones this public repository, until it is revoked. Deleting it from the code alone is not a fix.
- Purge it from git history (git filter-repo --replace-text <file of the leaked values>, then a force-push of every branch that carries it; GitHub support for cached views). The pipeline never force-pushes, so this is a human step.
- Update docs/CREDENTIALS.md (new expiry, where the new value lives).
### Fix steps
1. (`backend/backend/settings.py:318`) Revoke / rotate the credential at its provider first (the leaked value stays valid until you do; see docs/CREDENTIALS.md for who issued it and its blast radius).
2. Put the new value in the environment (GitHub secret / Vercel / Railway env, `.env` locally — never in code) and read it from there in `backend/backend/settings.py`.
3. Remove the literal from `backend/backend/settings.py` and purge it from git history (git filter-repo --replace-text, then a force-push the owner does by hand; deleting it from the current code alone is not a fix — every old commit still serves it).
4. (`scripts/seo/onpage.test.mjs:309`) Revoke / rotate the credential at its provider first (the leaked value stays valid until you do; see docs/CREDENTIALS.md for who issued it and its blast radius).
5. Put the new value in the environment (GitHub secret / Vercel / Railway env, `.env` locally — never in code) and read it from there in `scripts/seo/onpage.test.mjs`.
6. Remove the literal from `scripts/seo/onpage.test.mjs` and purge it from git history (git filter-repo --replace-text, then a force-push the owner does by hand; deleting it from the current code alone is not a fix — every old commit still serves it).
### Acceptance criteria
- The old credential is revoked at the provider; gitleaks finds no generic-api-key in the full history.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: fa812a6572e2713b, 27795bd17d5909c5.
### How to verify (test to add)
- Run the weekly security scan (workflow_dispatch) or `gitleaks detect`: no generic-api-key finding for backend/backend/settings.py.
- Run the weekly security scan (workflow_dispatch) or `gitleaks detect`: no generic-api-key finding for scripts/seo/onpage.test.mjs.
## 2. [CRITICAL] Vulnerable dependencies in package-lock.json (27 packages)
Category dependency · area deps · 27 finding(s) · confidence 8–8
### Affected files
- `package-lock.json` — cross-spawn@7.0.6: 3 advisories [critical, confidence 8, fp cb5657517abb56e0]
- `package-lock.json` — proxy-addr@2.0.7: proxy-addr vulnerable to IP spoofing via IPv4-mapped IPv6 trust subnet [critical, confidence 8, fp b4361d0ee45c3f51]
- `package-lock.json` — basic-ftp@5.3.1: 3 advisories [high, confidence 8, fp f5cfdbd3d198b702]
- `package-lock.json` — body-parser@1.20.6: body-parser vulnerable to Denial of Service via trailing bytes after a compressed request body [high, confidence 8, fp 8c389b105ae7219c]
- `package-lock.json` — brace-expansion@1.1.12: 7 advisories [high, confidence 8, fp 8cd9c7970e4c00de]
- `package-lock.json` — brace-expansion@2.0.2: 7 advisories [high, confidence 8, fp c18d06ce4ae6a21d]
- `package-lock.json` — browserslist@4.25.1: 2 advisories [high, confidence 8, fp bbb708e83dde96ee]
- `package-lock.json` — compression@1.8.1: compression vulnerable to Denial of Service via memory leak on premature response close [high, confidence 8, fp 81481de831763bc6]
- `package-lock.json` — dompurify@3.4.17: 2 advisories [high, confidence 8, fp 081bcc8d4999f981]
- `package-lock.json` — extract-zip@2.0.1: 2 advisories [high, confidence 8, fp 77d9f340230ebbc4]
- `package-lock.json` — flatted@3.3.3: 2 advisories [high, confidence 8, fp baa1e98ee81db6d8]
- `package-lock.json` — js-yaml@4.1.0: 5 advisories [high, confidence 8, fp 556fa7837f9f918e]
- `package-lock.json` — minimatch@3.1.2: 3 advisories [high, confidence 8, fp 94ee5ceb922a2255]
- `package-lock.json` — minimatch@9.0.5: 5 advisories [high, confidence 8, fp 28be675c98a378b6]
- `package-lock.json` — picomatch@2.3.1: 2 advisories [high, confidence 8, fp 2dd8bbf12d5d8b68]
- `package-lock.json` — tmp@0.0.33: 2 advisories [high, confidence 8, fp 156b57707c75b5bb]
- `package-lock.json` — tmp@0.1.0: 2 advisories [high, confidence 8, fp f88cbc5fd6700ef3]
- `package-lock.json` — uuid@8.3.2: uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided [high, confidence 8, fp 171a6d7908476947]
- `package-lock.json` — ws@7.5.13: ws: Memory exhaustion DoS via unbounded automatic pong responses [high, confidence 8, fp bf3974916637a159]
- `package-lock.json` — ws@8.21.3: ws: Memory exhaustion DoS via unbounded automatic pong responses [high, confidence 8, fp ab903f9d05a16ecd]
- `package-lock.json` — ws@8.22.0: ws: Memory exhaustion DoS via unbounded automatic pong responses [high, confidence 8, fp 28f1f25b99323036]
- `package-lock.json` — zod@3.25.76: Zod can exhaust memory while validating oversized constrained collections [high, confidence 8, fp 2b40798e16e3ec5f]
- `package-lock.json` — @humanfs/node@0.16.6: humanfs: Recursive copy follows symlinked files and copies data from outside the source tree [medium, confidence 8, fp 8efd531fea13e567]
- `package-lock.json` — ajv@6.12.6: ajv has ReDoS when using `$data` option [medium, confidence 8, fp a12d9466c9d43af0]
- `package-lock.json` — glob@7.2.3: Glob: Absolute `ignore` pattern silently bypassed when `root`/`cwd` path contains braces [medium, confidence 8, fp ad98c8c64a1e0bf3]
- `package-lock.json` — ip-address@10.7.0: 3 advisories [medium, confidence 8, fp 6c02484d6c9b9e99]
- `package-lock.json` — qs@6.15.3: 3 advisories [medium, confidence 8, fp 1bfd19ae5c529e14]
### Fix steps
7. Upgrade cross-spawn from 7.0.6 to 7.1.1 or later in `package-lock.json` (`npm install cross-spawn@7.1.1` for a direct dependency, an `overrides` entry for a transitive one).
8. Upgrade proxy-addr from 2.0.7 to 2.0.8 or later in `package-lock.json` (`npm install proxy-addr@2.0.8` for a direct dependency, an `overrides` entry for a transitive one).
9. Upgrade basic-ftp from 5.3.1 to 6.2.4 or later in `package-lock.json` (`npm install basic-ftp@6.2.4` for a direct dependency, an `overrides` entry for a transitive one).
10. Upgrade body-parser from 1.20.6 to 2.4.0 or later in `package-lock.json` (`npm install body-parser@2.4.0` for a direct dependency, an `overrides` entry for a transitive one).
11. Upgrade brace-expansion from 1.1.12 to 5.0.12 or later in `package-lock.json` (`npm install brace-expansion@5.0.12` for a direct dependency, an `overrides` entry for a transitive one).
12. Upgrade brace-expansion from 2.0.2 to 5.0.12 or later in `package-lock.json` (`npm install brace-expansion@5.0.12` for a direct dependency, an `overrides` entry for a transitive one).
13. Upgrade browserslist from 4.25.1 to 4.28.7 or later in `package-lock.json` (`npm install browserslist@4.28.7` for a direct dependency, an `overrides` entry for a transitive one).
14. Upgrade compression from 1.8.1 to 1.8.2 or later in `package-lock.json` (`npm install compression@1.8.2` for a direct dependency, an `overrides` entry for a transitive one).
15. Upgrade dompurify from 3.4.17 to 3.5.0 or later in `package-lock.json` (`npm install dompurify@3.5.0` for a direct dependency, an `overrides` entry for a transitive one).
16. (`package-lock.json`) No fixed version is published for extract-zip@2.0.1: replace it, or confirm the vulnerable API is unused and mute the fingerprint in .security/ignore.json with that reason.
17. Upgrade flatted from 3.3.3 to 3.4.2 or later in `package-lock.json` (`npm install flatted@3.4.2` for a direct dependency, an `overrides` entry for a transitive one).
18. Upgrade js-yaml from 4.1.0 to 4.3.2 or later in `package-lock.json` (`npm install js-yaml@4.3.2` for a direct dependency, an `overrides` entry for a transitive one).
19. Upgrade minimatch from 3.1.2 to 10.2.3 or later in `package-lock.json` (`npm install minimatch@10.2.3` for a direct dependency, an `overrides` entry for a transitive one).
20. Upgrade minimatch from 9.0.5 to 11.0.8 or later in `package-lock.json` (`npm install minimatch@11.0.8` for a direct dependency, an `overrides` entry for a transitive one).
21. Upgrade picomatch from 2.3.1 to 4.0.4 or later in `package-lock.json` (`npm install picomatch@4.0.4` for a direct dependency, an `overrides` entry for a transitive one).
22. Upgrade tmp from 0.0.33 to 0.2.6 or later in `package-lock.json` (`npm install tmp@0.2.6` for a direct dependency, an `overrides` entry for a transitive one).
23. Upgrade tmp from 0.1.0 to 0.2.6 or later in `package-lock.json` (`npm install tmp@0.2.6` for a direct dependency, an `overrides` entry for a transitive one).
24. Upgrade uuid from 8.3.2 to 13.0.1 or later in `package-lock.json` (`npm install uuid@13.0.1` for a direct dependency, an `overrides` entry for a transitive one).
25. Upgrade ws from 7.5.13 to 8.23.0 or later in `package-lock.json` (`npm install ws@8.23.0` for a direct dependency, an `overrides` entry for a transitive one).
26. Upgrade ws from 8.21.3 to 8.23.0 or later in `package-lock.json` (`npm install ws@8.23.0` for a direct dependency, an `overrides` entry for a transitive one).
27. Upgrade ws from 8.22.0 to 8.23.0 or later in `package-lock.json` (`npm install ws@8.23.0` for a direct dependency, an `overrides` entry for a transitive one).
28. Upgrade zod from 3.25.76 to 4.6.6 or later in `package-lock.json` (`npm install zod@4.6.6` for a direct dependency, an `overrides` entry for a transitive one).
29. Upgrade @humanfs/node from 0.16.6 to 0.16.8 or later in `package-lock.json` (`npm install @humanfs/node@0.16.8` for a direct dependency, an `overrides` entry for a transitive one).
30. Upgrade ajv from 6.12.6 to 8.18.0 or later in `package-lock.json` (`npm install ajv@8.18.0` for a direct dependency, an `overrides` entry for a transitive one).
31. Upgrade glob from 7.2.3 to 14.0.6 or later in `package-lock.json` (`npm install glob@14.0.6` for a direct dependency, an `overrides` entry for a transitive one).
32. Upgrade ip-address from 10.7.0 to 10.7.4 or later in `package-lock.json` (`npm install ip-address@10.7.4` for a direct dependency, an `overrides` entry for a transitive one).
33. Upgrade qs from 6.15.3 to 6.16.1 or later in `package-lock.json` (`npm install qs@6.16.1` for a direct dependency, an `overrides` entry for a transitive one).
### Acceptance criteria
- osv-scanner reports none of the packages above in `package-lock.json`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: cb5657517abb56e0, b4361d0ee45c3f51, f5cfdbd3d198b702, 8c389b105ae7219c, 8cd9c7970e4c00de, c18d06ce4ae6a21d, bbb708e83dde96ee, 81481de831763bc6, 081bcc8d4999f981, 77d9f340230ebbc4, baa1e98ee81db6d8, 556fa7837f9f918e, 94ee5ceb922a2255, 28be675c98a378b6, 2dd8bbf12d5d8b68, 156b57707c75b5bb, f88cbc5fd6700ef3, 171a6d7908476947, bf3974916637a159, ab903f9d05a16ecd, 28f1f25b99323036, 2b40798e16e3ec5f, 8efd531fea13e567, a12d9466c9d43af0, ad98c8c64a1e0bf3, 6c02484d6c9b9e99, 1bfd19ae5c529e14.
### How to verify (test to add)
- The tests of the area `package-lock.json` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 3. [HIGH] Vulnerable dependencies in multiplayer_server/package-lock.json (2 packages)
Category dependency · area deps · 2 finding(s) · confidence 8–8
### Affected files
- `multiplayer_server/package-lock.json` — engine.io@6.6.11: 2 advisories [high, confidence 8, fp ab714639382b2015]
- `multiplayer_server/package-lock.json` — ws@8.21.3: ws: Memory exhaustion DoS via unbounded automatic pong responses [high, confidence 8, fp 26e6c29533aaeea4]
### Fix steps
34. Upgrade engine.io from 6.6.11 to 6.6.13 or later in `multiplayer_server/package-lock.json` (`npm install engine.io@6.6.13` for a direct dependency, an `overrides` entry for a transitive one).
35. Upgrade ws from 8.21.3 to 8.23.0 or later in `multiplayer_server/package-lock.json` (`npm install ws@8.23.0` for a direct dependency, an `overrides` entry for a transitive one).
### Acceptance criteria
- osv-scanner reports none of the packages above in `multiplayer_server/package-lock.json`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: ab714639382b2015, 26e6c29533aaeea4.
### How to verify (test to add)
- The tests of the area `multiplayer_server/package-lock.json` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 4. [MEDIUM] idna@3.9.0: Internationalized Domain Names in Applications (IDNA): Specially crafted inputs to idna.encode() can bypass CVE-2024-3651 fix
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `backend/requirements-pipeline.txt` — idna@3.9.0: Internationalized Domain Names in Applications (IDNA): Specially crafted inputs to idna.encode() can bypass CVE-2024-3651 fix [medium, confidence 8, fp 35f8d267f2434028]
### Fix steps
36. Upgrade idna from 3.9.0 to 3.15 or later in `backend/requirements-pipeline.txt` (pin `idna>=3.15`).
### Acceptance criteria
- osv-scanner reports none of the packages above in `backend/requirements-pipeline.txt`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 35f8d267f2434028.
### How to verify (test to add)
- The tests of the area `backend/requirements-pipeline.txt` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 5. [MEDIUM] idna@3.9.0: Internationalized Domain Names in Applications (IDNA): Specially crafted inputs to idna.encode() can bypass CVE-2024-3651 fix
Category dependency · area deps · 1 finding(s) · confidence 8–8
### Affected files
- `backend/requirements.txt` — idna@3.9.0: Internationalized Domain Names in Applications (IDNA): Specially crafted inputs to idna.encode() can bypass CVE-2024-3651 fix [medium, confidence 8, fp 658ea9c0171ed096]
### Fix steps
37. Upgrade idna from 3.9.0 to 3.15 or later in `backend/requirements.txt` (pin `idna>=3.15`).
### Acceptance criteria
- osv-scanner reports none of the packages above in `backend/requirements.txt`.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 658ea9c0171ed096.
### How to verify (test to add)
- The tests of the area `backend/requirements.txt` serves pass after the upgrades; `osv-scanner scan source -r .` no longer lists them.
## 6. [LOW] exception text in api response (4 places)
Category data-leak · area backend · 4 finding(s) · confidence 8–8
### Affected files
- `backend/trivia/dynamic_data/players.py:16` — Unauthenticated /trivia/all-players/ returns the raw exception text to the client [low, confidence 8, fp a7fb6b8ef67061b1]
- `backend/trivia/views.py:113` — Unauthenticated /trivia/name-logo/ returns the raw exception text (DB connection errors) to the client [low, confidence 8, fp 10a374fc1afc9fe0]
- `backend/trivia/views.py:144` — Unauthenticated /trivia/guess-mvps/ returns the raw exception text to the client [low, confidence 8, fp daabdc9a601d7e08]
- `backend/trivia/views.py:199` — Unauthenticated /trivia/wordle/ returns the raw exception text to the client [low, confidence 8, fp 05befd676b9d3cc8]
### Fix steps
38. backend/trivia/dynamic_data/players.py get_all_players: return {'error': 'Could not load players.'} and logger.exception the detail instead of str(e).
39. backend/trivia/views.py get_random_nba_teams: replace str(e) with a fixed message ({'error': 'Error fetching NBA team logos'}) and log the exception with logger.exception instead.
40. (`backend/trivia/views.py:113`) Apply the same change to the other str(e) handlers listed under rootCause exception-text-in-api-response.
41. backend/trivia/views.py get_mvps: return a constant error string and logger.exception the detail; drop str(e) from the response.
42. backend/trivia/views.py get_wordle: return {'error': 'no wordle words available'} (constant) on exception and logger.exception the detail.
### Acceptance criteria
- The 500 body of /trivia/all-players/ never includes exception text.
- No unauthenticated trivia endpoint ever includes exception text in a response body; failures return a constant message and the detail goes to the server log only.
- The 500 body of /trivia/guess-mvps/ is a constant message with no exception detail.
- The 500 body of /trivia/wordle/ never contains driver or connection error text.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: a7fb6b8ef67061b1, 10a374fc1afc9fe0, daabdc9a601d7e08, 05befd676b9d3cc8.
### How to verify (test to add)
- backend/trivia/tests/test_error_responses.py: patch Player.objects.values_list to raise OperationalError('pooler-marker'); assert 'pooler-marker' not in the response body and the status is 500 with the constant message.
- backend/trivia/tests/test_error_responses.py: patch Team.objects.all to raise OperationalError('connection to server at "pooler.example" failed') and assert the 500 body does not contain 'pooler.example' and equals the fixed message.
- backend/trivia/tests/test_error_responses.py: patch Mvp.objects.order_by to raise OperationalError with a marker string; assert the marker is absent from the response body.
- backend/trivia/tests/test_error_responses.py: patch Player.objects.annotate to raise OperationalError('host-marker'); assert 'host-marker' not in response content.
## 7. [LOW] roomGone() reveals which friend-room codes are live and bypasses the join brute-force limit
Category other · area multiplayer · 1 finding(s) · confidence 8–8
### Affected files
- `multiplayer_server/src/index.js:911` — roomGone() reveals which friend-room codes are live and bypasses the join brute-force limit [low, confidence 8, fp 15ab58ba988e0ffb]
### Fix steps
43. multiplayer_server/src/index.js roomGone(): never let the answer depend on whether `rooms.get(n)` exists for a caller who is not a member. Emit `roomLeft` only when the caller's own state shows they were in that room: `players.get(uid)?.roomCode === n`, or `awayRemoved.has(uid)` together with a recorded last room code for that uid. Otherwise return silently, whether or not the room exists.
44. Alternatively, send the same `roomLeft` (same message) for both a live non-member room and an unknown code, and count roomGone answers in the same `joinThrottled(uid)` window (JOIN_MAX_TRIES per JOIN_WINDOW_MS), so probing costs the same as a join attempt.
### Acceptance criteria
- For a signed-in player who is not a member, any room-scoped event naming a live friend-room code gets exactly the same response as one naming a code that was never allocated. Probing codes through these events is no faster than the joinFriendRoom rate limit.
- A re-scan (security workflow, workflow_dispatch) reports none of these fingerprints: 15ab58ba988e0ffb.
### How to verify (test to add)
- multiplayer_server/test/hardening.integration.test.js: host A creates a friend room. Player B (identified, not seated) emits reportProgress/changeFriendGame with A's code and with an unused code. Assert that B receives identical events (or none) in both cases.
