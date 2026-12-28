# Team Decisions Log

Append-only. One entry per architectural/design decision made by the planner or a design round.
Format: `## YYYY-MM-DD — <title>` then Context / Decision / Consequences (2–3 lines each).

## 2026-08-29 — Native plan-and-self-review step for hard-task design rounds, not superpowers:writing-plans
Context: asked to have planner-architect use the `superpowers:brainstorming`/`writing-plans`
skills for complex tasks (write a plan, self-review it, hand it to the engine).
Decision: build the same rigor (numbered plan, self-review for coverage/placeholders/
consistency/scope/ambiguity) directly into `design-round`'s procedure instead of invoking those
skills. Two reasons: (1) `superpowers:brainstorming` hard-gates on human approval before any
implementation step — incompatible with an unattended pipeline run; (2) both skills are
machine-local plugins, not committed to this repo, so referencing them would silently no-op on
every cloud routine run (the pipeline's primary execution mode).
Consequences: the plan-and-self-review discipline now runs identically local or cloud, with no
external dependency. If those skills are ever made repo-portable and their approval gate made
optional for headless use, this can be revisited.

## 2026-09-06 — Model policy: cheap implementer, heavy planner and reviewer
Context: the owner wants token spend cut without losing quality. Previously `classify` sent
hard tasks to an opus or fable *engine*; sonnet/haiku only implemented easier tiers. Reviewer
and QA models were fixed by frontmatter/profile, so the `deep`/`max` profile could silently put
browser-qa on opus.
Decision: split the pick in two. `engineModel` is haiku (trivial) or sonnet (everything else,
hard included) — never opus/fable. `planModel` is opus (explicit spec) or fable (thin spec) and
drives the design round, the replan, and code-reviewer. Every design round now produces a
full implementation plan (previously hard-only), explicit enough that sonnet executes it
rather than reasoning it out. test-qa-engine and browser-qa are always sonnet; the CTO gate
is pinned to opus in the workflow (never fable). The orchestrator passes every model
explicitly. Revisits 2026-08-29: `superpowers:writing-plans` may be used for the plan when it
is present in the skill listing (local runs); the native a–c step remains the cloud fallback.
`superpowers:brainstorming` stays excluded — its human-approval gate is still incompatible
with unattended runs.
Consequences: opus/fable spend moves from implementation (the longest stage) to two short
stages (plan, review). Plan quality is now load-bearing for hard tasks — a thin plan will
show up as sonnet build failures and verify fix-cycles, which is the signal to fix the plan,
not to raise the engine model.

## 2026-09-06 — Opus banned; fable 5.1 for all thinking, fable-or-sonnet for implementation
Context: same day as the entry above, the owner banned opus (5 and 4.8) from the pipeline
outright and asked for Fable 5.1 as the single heavy model, with the implementer chosen by the
shape of the work rather than by spec quality.
Decision: supersedes the opus/fable `planModel` split above — `planModel` is removed; every
thinking role (classify, design round, replan, code-reviewer, CTO gate, orchestrator default in
`.claude/settings.json`, the `deep`/`max` engine profiles) is fable. `engineModel` gains a
`fable` option: haiku for trivial; sonnet for work that is clearly defined steps with
acceptance criteria, however many; fable for complex-but-small work — few steps, each needing
judgment a plan cannot pin down. Because step count and criteria explicitness are only known
after planning, classify's pick is provisional and the design round finalizes it (`Engine:`
line, step 5d). The earlier "CTO never fable" rule is dropped: with opus gone, fable is the only
reviewer-grade model left.
Consequences: no repo surface can spawn opus. The cloud worker routine's model lives in the
claude.ai routine settings, not in this repo — it has to be switched to Fable 5.1 by hand and
cannot be enforced from here. Long-and-vague plans remain a plan defect, never an engine
upgrade.

## 2026-09-06 — Opus 4.8 reinstated for planning detailed specs; Opus 5 ban made enforceable
Context: hours after the entry above, the owner narrowed the ban to Opus 5 and asked for Opus
4.8 on design rounds where the task comes with detailed instructions (Anthropic's own
guidance: 4.8 is strongest when the full spec is given up front in one pass). Research into
Claude Code's model resolution found the `opus` alias now means Opus 5, the spawn-call
`model` parameter is alias-only in practice, subagent frontmatter accepts full ids, and
precedence is spawn param → frontmatter → `CLAUDE_CODE_SUBAGENT_MODEL` → parent — so the
README's claim that the engine profile overrides frontmatter was wrong.
Decision: `planModel` returns as `opus-4.8 | fable` (detailed spec vs thin), used for the
design round and replan only; Opus 4.8 is reached solely via a new `planner-architect-opus`
agent whose frontmatter pins `claude-opus-4-8`, spawned with no model parameter. Review, CTO
gate and classify stay on fable. `Agent(model:opus)` and `Agent(model:claude-opus-5)` are
denied in `.claude/settings.json` so the banned model cannot be spawned by mistake. README
corrected.
Consequences: the ban is now enforced by the harness, not by prose. The `npm run engine`
profile's `subagentModel` is documented as a fallback that rarely decides anything.

## 2026-09-16 — Compact centered points/rank in account overview: trivial/haiku vs trivial/sonnet
Context: card 3dc2cfb1-c595-80b9-a2d4-f182a24358e6 asks for a smaller, center-aligned
points/rank block in the profile panel with reduced text on mobile. The card's Difficulty
override is `trivial` (it wins). The change lives in one CSS block (`.profile-stats*` in
`src/styles/LandPage.css`) plus at most the matching markup in `src/components/UserProfile.tsx`,
no logic — so haiku was defensible under the "trivial → haiku" row.
Decision: keep `trivial` (override) but set `engineModel: sonnet`. The haiku row is for
content/copy/config edits with zero judgment; "find a better way that takes less space" is a
small layout design call with a responsive breakpoint and a real-browser check, which is the
sonnet default. No design round (single area, thin spec) → `planModel: fable` is nominal.
Consequences: trivial-by-override tasks that are visual/layout rather than copy/config go to
sonnet, not haiku; difficulty and engine tier are decided separately when the override forces
`trivial` on a task that still needs layout judgment.

## 2026-09-16 — Mobile "Games" link must reach the games heading from any page: sonnet vs fable engine
Context: card 3dc2cfb1-c595-8068-ac4c-cee34b4124e6 (Difficulty override `trivial`, frontend
only). `Navigation.go("play")` targets the hero `#play`, not `#games-grid` (the section whose
`scroll-margin-top: 76px` gives the 12px-below-header landing the card asks for), and on
`type="back"` pages the fixed `setTimeout(..., 350)` races the exit fade + Next route push, so
the element is often absent when the scroll fires. Fable was defensible because the fix is
small and involves a real timing subtlety (Next App Router push + sticky header + hash scroll).
Decision: `engineModel: sonnet`. The work reduces to explicit steps with done-checks (retarget
to `games-grid`; replace the fixed delay with a scroll-after-arrival mechanism such as a hash or
a `Landpage` mount effect; update Rule UI-3 in `UI_SHELL_CONSTRAINTS.md`; browser pass from
`/admin` and a game page on a phone viewport). Difficulty stays `trivial` per the override.
Consequences: small nav/scroll timing fixes stay on sonnet as long as the target and the
arrival mechanism can be named up front; fable is reserved for cases where the mechanism itself
is unclear.

## 2026-09-17 — Pipeline v2: board columns, push-to-dev, human-merged dev→main

**Context.** Cards created without a Status were invisible to the pipeline; per-task PRs into
dev plus a CTO merge doubled the review work and left "Done" meaning "on dev, not production";
the actionable Slack cards lived in `#pipeline` while the agent channels only got digests.

**Decision.** Board = Backlog → To Do → In progress → QA → Done (Done = on main, set only by
`main-sync.yml`). Ship = rebase + fast-forward push to dev, no PR. QA/failure cards with model +
effort go to the agent channels and carry the ✅/🔄 loop; `#pipeline` gets one run summary.
Failures return the card to To Do with `Attempts`; two failures set `Needs human`.
Frontend+backend work in one card is split internally (backend first, one commit).
`maxTasksPerRun` is no longer a limit; time is. Promotion to `main` is covered by a separate
2026-09-19 entry below.

**Consequences.** Spec images can come from the body, the Attachments property or comments.
`Area` and per-task `PR` are gone from the board.
Spec: `docs/superpowers/specs/2026-09-17-pipeline-v2-board-flow-slack-design.md`.

## 2026-09-19 — Pipeline v2: push-to-dev-only, promotion is a manual/explicit action

**Context.** Mid-implementation of the above, discovered live that a real, human-authenticated
push to `dev` (not just the pipeline's bot-token merges) still auto-triggered `dev-ci.yml`'s
promote-to-main job — that's how an unrelated feature PR reached production without anyone
asking. A concurrent session had already opened a PR gating that job to manual
`workflow_dispatch` only. Owner's directive: "all coding agents and pipeline push to dev only.
Push to prod can only be done if explicitly asked within prompting or via triggering the manual
action on GitHub."

**Decision.** Drop this plan's original batch `dev → main` PR + CTO-review + owner-merge design
in favor of the simpler, already-in-flight fix: `dev-ci.yml` keeps its promote job, gated to
`workflow_dispatch` only (no push, from anyone, auto-promotes). `claude.yml`'s `cto-review`/
`cto-act` jobs are retired — with no PR left anywhere in the loop (per-task PRs were already gone;
now the batch PR is too), there's nothing left for a PR-triggered review to attach to. Quality
into `dev` stays the in-run `code-reviewer` (fable) step, unchanged. `scripts/promote.mjs` is not
built; `main-sync.yml` is unaffected (it watches pushes to `main`, whatever the mechanism).

**Consequences.** No batch review gate before production — the owner (or an agent explicitly
asked to) is trusted to check `dev` before promoting. `cto-approved`/`cto-changes-requested`
labels and the fix-tasks-first CTO loop in `team-run` are gone. Spec revision:
`docs/superpowers/specs/2026-09-17-pipeline-v2-board-flow-slack-design.md` (2026-09-19 addendum).

## 2026-09-20 — Stale trivia tests that drive the multiplayer sim: backend-only vs backend+multiplayer
Context: card "Fix 3 trivia tests that fail on a clean dev checkout" (Category backend, P1). All
three failures are stale tests, not regressions: the questions-store migration (6e82128,
40b1ef8, 6a1a11b) removed `drawSlots`/`dailySecret` from `src/Game Renderers/SuperDraft.tsx` /
`Contexto.tsx` (the invariants the string assertions guard still hold — multiplayer never redraws,
the sent `secret_person_id` is the only secret accepted) and moved the relay's superdraft/contexto
rounds from Django fetches to `multiplayer_server/src/questions.js` (`deal()` via a schema-1
manifest), so `scripts/sim_round_fanout.js`'s `global.fetch` stub of the Django payloads no longer
reaches the relay and `getManifest` throws `questions schema undefined unsupported`. Fix side is
the tests every time. Classifying it `areas: ["backend"]` was defensible (Category backend, the
Python tests are the deliverable, no design round) but the sim rewrite is real Node work against
`questions._setForTest` mirroring `scripts/sim_turngames.js`'s fixture, i.e. multiplayer-area code.
Decision: `areas: ["backend","multiplayer"]`, `difficulty: standard`, `risk: low` (a test harness,
not the socket protocol), `needsDesignRound: true` per the multi-area rule, `engineModel: sonnet`
(each test maps to a named file and a "passes on clean dev" done-check), `planModel: opus-4.8`
(the spec enumerates every failure and its error text).
Consequences: test-only fixes that need a `multiplayer_server/scripts/*` sim rewritten still get
the short multi-area design round; the plan should say explicitly that no renderer or relay code
changes and that the sim moves to the `_setForTest` fixture pattern rather than re-stubbing fetch.

## 2026-09-20 — Design round with no spawnable engines: planner fills the engine seats and says so
Context: design round for "Fix 3 trivia tests that fail on a clean dev checkout" ran on a cloud
session (TEAM_CLOUD=1) whose tool list has no `Agent` tool, and `ListAgents` showed no teammate
engines to message — only the planner subagent itself. The `design-round` skill's steps 1 and 3
(engine proposals, engine sign-off) could not be executed as written.
Decision: the planner filled both `backend-engine` seats natively from source and `git log -p`
(the evidence is in the design doc's verdict table), replaced the sign-off pass with the step-5b
self-review, and states this in the design doc's Decision summary. Not parked: the task is
`standard`/`risk: low`, the spec enumerated every failure, and all three verdicts rest on commit
evidence (6e82128, 40b1ef8, 6a1a11b) rather than judgment calls an engine would have changed.
Consequences: `team-run`/`planner-architect` should check that the Agent tool is present before
spawning a design round that requires engine consults, or the `design-round` skill should name
this fallback explicitly for cloud runs; until then a design doc from a cloud run must say whether
its proposals came from real engines or from the planner.

## 2026-09-20 — Online Contexto/SuperDraft relay→renderer mismatch found while fixing the tests: recorded, not bundled
Context: the questions-store Phase E commit (6a1a11b) switched the relay's `superdraft`/`contexto`
rounds to `questions.deal()` (a full `SuperDraftQuestion`/`ContextoQuestion`), while Phase C/D
(6e82128/40b1ef8) had deliberately left the renderers' multiplayer branches on the old
`{pool, day, slots}` / `{pool, day, secret_person_id}` configs "for a future phase". Result on
`dev`: online Contexto shows "No player data available" (`round.secret_person_id` is undefined);
online SuperDraft works only because `useRoundPool` defaults to `players-index`, and has lost the
server `day` for `dailyObjective`. None of the three failing tests covers this contract.
Decision: keep the P1 card to the three tests (tests-only fix, no renderer/relay change) and
record the mismatch in the design doc as a follow-up card ("Port Contexto/SuperDraft multiplayer
branches to the dealt question — spec §10.3"; areas ui + multiplayer; needs
GAME_DESIGN_CONSTRAINTS and browser QA). Bundling a renderer port into a test-unblock card would
turn a low-risk backend change into a UI change the ship gate for every backend card waits on.
Consequences: the follow-up must be filed on the board; until it ships, `docs/games/MASTER_PLAN.md`
readers should treat online Contexto as broken on dev and production alike (the relay change is
already promoted).

## 2026-09-22 — Stale FriendsPhotoTests (friends-overview KeyError 'friends'): trivial/haiku vs trivial/sonnet
Context: backend card, no override. `users.tests.FriendsPhotoTests` reads `resp.json()["friends"]`
from `friends-overview`, but commit `3fa8788` (search your own friend list) moved the friend
list into `search_friends` (`search-friends/`, `{"results": [...], "total": n}`) and left
`friends_overview` returning only `incoming_requests`/`outgoing_requests`/`blocked_users`
(its docstring says so). The endpoint is right, the test is stale — a one-file test edit with
no logic branches, so `trivial` fits and haiku was defensible. The open "cacheable photo
endpoint" card has not shipped (`users/friends.py` HEAD is still `3fa8788`), so nothing has
fixed this yet and the two cards do not collide as long as this one only touches `tests.py`.
Decision: `difficulty: trivial`, `engineModel: sonnet`. Same split as 2026-09-16: haiku is for
copy/config with zero judgment; this needs the engine to reproduce the failure, confirm the
correct route (`search-friends`, `results` key, `profile_photo is None`) rather than guess,
and run `manage.py test users` green. `risk: low` (auth headers are used but auth code is
untouched), no design round, `planModel: fable` nominal.
Consequences: "test is stale after a shipped refactor" cards are trivial/sonnet, test-file
only; the engine must not restore a `friends` key to `friends_overview` (the frontend already
consumes `search-friends`). If the photo-endpoint card ships first and rewrites this test,
the ship stage's rebase test check is the signal to close this card as already fixed.

## 2026-09-22 — Cacheable friend-photo endpoint: standard vs hard, sonnet vs fable engine
Context: fullstack P1 card, no override. Backend today: photos are 256px JPEG bytes in
`CustomUser.profile_photo_data` (dbc9a0f), inlined as a data URL only in `user_payload`;
`users/friends.py::_brief` returns `profile_photo: None` and `FriendsPhotoTests` (fixed in 51d601b)
asserts list rows stay byte-free. Frontend: `FriendsPanel` rows draw `ui/Avatar` (initials only, no
`src` prop). Two things the spec leaves open make this more than "add a view": (1) an `<img src>`
cannot carry the Bearer header (AUTH-3/AUTH-5), so `GET api/users/<public_id>/photo/` is either
`AllowAny` keyed by the unguessable public_id — a product rule about photo visibility — or an
`apiFetch`+blob-URL pattern that forfeits the HTTP cache the card asks for; (2) a version/ETag that
lets list rows cache-bust without loading bytes needs either a per-request hash on the photo view
(no migration, stale-for-max-age after a re-upload) or a `profile_photo_version` column on the
AUTH-9-listed `users/models.py` (migration 0006 on the DB dev and prod share). `standard` was
defensible (bounded, existing DRF patterns, the design round runs anyway for multi-area); `fable`
was defensible for the same reason — one small view with real caching/auth judgment.
Decision: `difficulty: hard` (multi-area, first binary/HTTP-cached endpoint in a JSON-only DRF app,
probable migration), `risk: high` (AUTH-9 files `users/models.py` and `update_profile` are the
natural touch points, plus a new unauthenticated-by-design read of user data), `engineModel: sonnet`
provisional — once the design round fixes the two rules above the rest is explicit steps with
done-checks (view + URL + ETag/Cache-Control + 404/304 tests; `_brief` gains a version/has-photo
key while `FriendsPhotoTests` stays green; `Avatar` gains an optional `src` with `onError` fallback
to initials; `FriendsPanel` rows pass it). `planModel: fable` — the spec is concrete about shape
but the auth and versioning rules have to be invented.
Consequences: the design round must settle photo-endpoint auth and the version source before
anything is built, and must keep `search-users`/`search-friends` rows free of photo bytes (the
51d601b test is the contract). If the plan lands on the migration path, the backend commit must
ship first per pipeline v2's backend-then-frontend split and note the shared-DB migration.

## 2026-09-22 — Friend-photo endpoint design: public by public_id + stored version column; engine seats filled by the planner
Context: design round for "Friend lists show profile photos via a cacheable photo endpoint" (hard /
risk high, `docs/team/designs/2026-09-22-friend-photos-cacheable.md`). The classify entry above
left two rules open. (1) Auth: a browser `<img>` cannot send the JWT (AUTH-3/AUTH-5), so the
choice was an unauthenticated endpoint keyed by `public_id` or `apiFetch`→blob URL, which forfeits
the HTTP cache the card asks for. (2) Version: a per-request byte hash needs the bytes on every
list row (or a revalidation per row per render), while a column needs migration 0006 on the shared
dev/prod DB. Also: this cloud session again has no `Agent` tool and `ListAgents` lists no engine
teammates, so the `backend-engine`/`frontend-engine` proposal and sign-off seats could not be run
as the `design-round` skill writes them.
Decision: `GET /api/users/<public_id>/photo/?v=N` is a plain Django view (BE-9), no auth, no
throttle, JPEG bytes only, identical 404 for unknown and photo-less ids — `public_id` is already
shown on every row and the leaderboard, and the multiplayer relay already hands photos to any
opponent, so the endpoint widens nothing. `CustomUser.profile_photo_version`
(PositiveIntegerField, 0 = no photo) is bumped by `update_profile` and backfilled to 1 for
pre-existing photos in `0006` (AddField + RunPython); list rows gain a NEW `photo_version` key and
keep `profile_photo: None` (the 51d601b test contract is extended in place, not replaced).
Cache-Control: immutable/1y when `?v=` matches, `no-cache` otherwise, `no-store` on 404; ETag =
version via Django's `condition`. The planner filled both engine seats from source, states so in
the design doc, and the 5b self-review stands in for sign-off (same fallback as 2026-09-20).
Engine finalised as `sonnet` (13 explicit steps with done-checks).
Consequences: the backend commit (with the migration) ships before the frontend one; the
frontend's `version > 0` guard renders initials against a backend without the field. Leaderboard
rows and the relay's inline data URL are follow-up cards. Two cloud design rounds in a row have
hit the missing-`Agent` fallback — the `design-round` skill should name it explicitly.

## 2026-09-22 — Port Contexto/SuperDraft multiplayer branches to the dealt question: standard vs hard, sonnet vs fable
Context: fullstack P1 card, no override, follow-up to the 2026-09-20 finding. The relay
(`multiplayer_server/src/index.js` `fetchRound` → `[await questions.deal(gameId)]`) already deals a
full `ContextoQuestion`/`SuperDraftQuestion`, so `roundData.gameData` reaches `RenderGame` as
`[question]` today; only the two renderers' `multiplayer` branches still cast `gameInfo[0]` to the
retired `{pool, day, secret_person_id}` / `{pool, day, slots}` configs and go through `useRoundPool`
(whose only two callers are these files). `hard` was defensible: multi-area, it deletes the
client-side similarity engine and `buildCandidates`/`resolveSlots`, and one rule is genuinely
missing — the dealt `SuperDraftQuestion` carries no `day` (`questions/games/superdraft.py`
`index_item` → `[None]`, `materialize` envelopes `{slots}` only; spec §7.4 keeps the objective
"chosen by date in the renderer"), so with the relay contract frozen the shared objective has to come
from something both clients already hold (the qid) or the contract has to grow. `fable` was
defensible for that same open rule.
Decision: `difficulty: standard` (bias small: the solo branch of each renderer is the exact pattern
the multiplayer branch adopts, the relay and Django views are untouched, and the objective rule is one
decision the design round makes, not a state machine), `risk: low` (renderer-side consumption of an
existing payload; no socket protocol, auth or pipeline change), `needsDesignRound: true` (multi-area:
frontend/ui + multiplayer + backend), `engineModel: sonnet` provisional (once the objective rule is
fixed every step names a file and a done-check: two renderers, `RenderGame` casts, `types.tsx`
cleanup, delete `useRoundPool`, re-pin the backend source-string guards), `planModel: fable` (the spec
names the defects and the target shape but the objective rule and the fate of the `RoundConfig`
types/hook must be invented).
Consequences: the backend area is real but tests-only — `backend/trivia/tests/test_contexto.py`
(`round?.secret_person_id`, `useRoundPool(...)`, `const secret = multiplayer ? mpSecret : ...`) and
`test_superdraft.py` (`resolveSlots(candidates, round?.slots ?? [])`, `dailyObjective(round?.day)`)
pin renderer lines the port deletes and must be re-pinned in the same change; `sim_round_fanout.js`
and `multiplayer_server/src/*` stay untouched. If the design round decides the relay must add a
field after all, that contradicts the card's "keep the relay contract as is" and should be raised on
the card rather than silently widened.

## 2026-09-22 — Contexto/SuperDraft dealt-question port design: online objective from the qid hash, relay untouched; engine seats filled by the planner
Context: design round for "Port Contexto/SuperDraft multiplayer branches to the dealt question"
(standard / risk low, `docs/team/designs/2026-09-22-port-contexto-superdraft-mp.md`). The classify
entry above left open how online SuperDraft gets a shared objective when the dealt
`SuperDraftQuestion` carries no `day` (`questions/games/superdraft.py index_item` → `[None]`; spec
§7.4 keeps the objective in the renderer) and what happens to the retired `*RoundConfig` types and
`useRoundPool`. Three rules were possible: hash the qid both clients already hold; use `utcToday()`
on each client; add `day` to the relay payload. This cloud session again had no `Agent` tool and
`ListAgents` listed no engine teammates, so the `frontend-engine`/`backend-engine` proposal and
sign-off seats could not be run as the `design-round` skill writes them.
Decision: online objective = `OBJECTIVES[hashStr(question.qid) % 4]` (the existing FNV-1a in
`src/utils/questions.ts`, now exported); solo keeps `dailyObjective()` on the local date unchanged.
`utcToday()` was rejected because the two clients can straddle UTC midnight between their
`roundData` arrivals and a next-day reconnect would recompute a different objective from the
opponent's; a relay field was rejected because the card freezes the contract and the value is
derivable client-side. So: **no relay or Django change.** Both renderers consume `gameInfo[0]` as the
question in both modes (spec §10.3); `ContextoRoundConfig`/`SuperDraftRoundConfig`/
`SlotConstraintConfig` and `src/hooks/useRoundPool.ts` are deleted (their only consumers are the two
branches removed); Contexto drops its `multiplayer` prop (nothing reads it; MP-12), SuperDraft keeps
it for the re-roll guard and the objective rule. The Contexto awards-metric source guard, which the
deleted TypeScript engine would have broken, moves onto `trivia/questions/similarity.py` with a
numeric mirror check rather than being dropped. The planner filled both engine seats from source and
the 5b self-review stands in for sign-off (same fallback as 2026-09-20 and the friend-photo round).
Engine finalised as `sonnet` (13 explicit steps with done-checks).
Consequences: the frontend half must be built before the backend half — the backend is tests-only
and its re-pins fail against the unported renderers by design. MULTIPLAYER_CONSTRAINTS acceptance
check 4 now reads 4 / six files (it was already 5 / 7 on the base commit against a documented 3 / 7);
the doc is left for `bootstrap-audit`. On the cloud QA VM supabase.co is blocked, so the browser pass
serves a fixture questions store on `localhost:5280` to both the relay (`QUESTIONS_PUBLIC_BASE`) and
the browser (`VITE_QUESTIONS_BASE`); online mode still fetches only the manifest and the names list
from the store after the port. Three cloud design rounds have now hit the missing-`Agent` fallback.

## 2026-09-29 — Opus 5.5 unbanned: replaces Fable as the judgment-implementer tier; Fable narrows to planning-only
Context: the 2026-09-06 ban targeted Opus 5 specifically for token cost (see that entry). Opus 5.5
released 2026-09-22 (30%+ faster than Opus 5, $4/$20 per Mtok input/output) and Sonnet 5.5 released
2026-09-28 (30%+ faster and up to 30% cheaper than Sonnet 5 for most work) change that calculus —
confirmed via web search after the owner disputed an initial (incorrect) claim that these models
did not exist, and confirmed reachable in this environment after a Claude Code restart. The owner
asked for a three-tier model split, with Opus 5.5 to be used more broadly than Opus 5 ever was.
Decision: `opus` (rolling alias, now Opus 5.5) is unbanned but used for implementation only, never
planning — it takes over the "complex but small, needs real judgment a plan can't pin down"
implementer role `fable` held since 09-06, and also implements hard tasks once Fable's design round
has produced a plan. `fable` narrows to: classify, code review, CTO gate, the orchestrator itself,
and design-round planning for every `needsDesignRound` task (the old opus-4.8-for-detailed-specs /
fable-for-thin-specs `planModel` split is retired — planning is fable, unconditionally, since Opus
no longer needs a planning role to justify its pipeline access). `sonnet` (now Sonnet 5.5) keeps its
existing default-implementer role unchanged. `haiku` (trivial) unchanged. Updated:
`docs/team/PIPELINE.md` §14, `.claude/skills/classify/SKILL.md`, `.claude/skills/team-run/SKILL.md`,
`.claude/skills/design-round/SKILL.md` (step 5's heavy-model note and step 5d's engine-finalization
row), `.claude/agents/browser-qa.md` and `code-reviewer.md` (stale ban mentions), `.claude/README.md`.
`planner-architect-opus` (pinned `claude-opus-4-8`, the workaround used to reach an Opus-family
model during the ban) is now unused and left in place rather than deleted.
Consequences: `.claude/settings.json` still needs `permissions.deny` cleared of
`Agent(model:opus)`/`Agent(model:claude-opus-5)` and `opus` added to `availableModels` — editing
that file was blocked by the auto-mode classifier as self-modification of this session's own
permissions and needs the owner's direct approval/action; until then the harness still refuses to
spawn `opus`, so this policy is documented but not yet enforceable. The cloud worker routine's model
(claude.ai/code/routines UI) is unaffected by any of this and still must be set by hand.
Addendum (same day): `.claude/settings.json` was updated with the owner's explicit approval
(`opus` added to `availableModels`, both deny rules removed), and a smoke-test spawn with
`model: opus` confirmed it resolves to `claude-opus-5-5` — the policy is now enforceable.

## 2026-09-29 — Motion always opus; Fable-planned tasks pick the engine per step
Context: owner refined the entry above: complex/important → Opus 5.5, simple → Sonnet 5.5,
animation/motion work → always Opus 5.5, and a Fable-planned task should not force one engine on
every step — complex sub-steps go to Opus 5.5, simpler ones to Sonnet 5.5.
Decision: classify gains two overrides (motion → opus regardless of difficulty; `risk: high` or
non-trivial P0 → opus). design-round step 5d tags every plan step `[opus]`/`[sonnet]` (motion
steps are always `[opus]`) and writes `Engine: opus|sonnet|mixed`. team-run's build stage groups
consecutive same-tag steps into one spawn of that model, in order, in the same worktree.
Consequences: a mixed plan costs extra engine spawns (one per tag run) but each step runs on the
cheapest model that can handle it. Engines must be told which step range they own and that
earlier steps are done, or they re-implement from step 1.

## 2026-09-23 — Faster "logged in" on return visits: sonnet vs fable engine
Context: card "When I enter the website it takes a long time to see that I am actually logged
in" (fullstack, Difficulty override `hard`, title-only spec). Root cause is a post-hydration
waterfall in `src/app/providers.tsx` `checkLogin`: Redux starts logged-out, and with a 15-minute
access token nearly every return visit does `/me/` (401) → `token/refresh/` (rotation + blacklist
write) → `/me/` again, three sequential hops to a cold Vercel serverless Django + Supabase pooler,
while `Navigation`/`Landpage` render the guest UI until the last one resolves. Fable was
defensible: the fix touches token/session code on the AUTH-9 `risk: high` list, and there are real
subtleties — a localStorage read during render is a Next hydration mismatch (must be an effect or
a pre-hydration inline script), an optimistic cached user must reconcile without a logout flash,
and skipping the dead `/me/` hop means decoding `exp` client-side.
Decision: `engineModel: sonnet`, `planModel: fable` (thin spec). The design round can name every
mechanism up front — cache the last `/me/` payload under a fixed localStorage key, hydrate the
slice optimistically in the mount effect when a refresh token exists, proactively refresh when the
access token is expired instead of eating a 401, reconcile with `/me/` in the background, and
optionally have `SessionRefreshView` return `user` so it is one hop — each with a done-check.
That is long-and-explicit, which is the sonnet row; the AUTH-9 surface is handled by `risk: high`
review, not by an engine upgrade.
Consequences: auth-bootstrap/perf work stays on sonnet when the design round can pin the
hydration-safe read point and the reconcile rules; fable is reserved for cases where the
session-state mechanism itself cannot be decided before coding.
Design round, same day (`docs/team/designs/2026-09-23-faster-logged-in-state.md`): fourth cloud
round with no `Agent` tool and no engine teammates in `ListAgents`, seats filled by the planner
from source again. Settled: display-only `nba3via-session-user` cache hydrated via a new
`hydrateSession` reducer in the mount effect (never sets `authChecked`); bootstrap decodes `exp`
and calls the exported single-flight `refreshSession` directly when expired; `token/refresh/`
returns `user`; a 5xx from `/me/` now keeps the session instead of deleting the tokens; a
pre-hydration inline script was rejected because `Navigation`'s guest button and user chip are
different DOM (the remaining flash is the JS-load window, a follow-up card). Engine stays sonnet.

## 2026-09-29 — Security work always gets a Fable-planned design round
Context: while building the classify eval's answer key, the owner ruled on a DDoS card that security
"is not a joke" and needs Fable to plan it so every case is covered, then confirmed this as a general
rule rather than a one-off.
Decision: classify's difficulty rubric gains an override — security work (attacks/DDoS, auth or
session breaches, account blocking/abuse, secrets, permissions) is always `needsDesignRound: true`
and `risk: high`, regardless of difficulty or file count; Fable plans, opus implements (risk-high
override). Recorded in `.claude/skills/classify/SKILL.md` and `docs/team/PIPELINE.md` §14.
Consequences: small security fixes (e.g. one wrongly blocked account) now pay for a design round;
that cost is the point. The classify eval's answer key encodes the rule (case u10).

## 2026-09-29 — Classify prompt tuned against a routing eval
Context: a 36-case eval (19 real cards, 17 owner ideas, owner-corrected answer key) measured the
classify step's routing — design round yes/no plus implementer tier. Baseline routing was 85%.
Decision: two rounds of edits to `.claude/skills/classify/SKILL.md` were kept: timing/sequencing
changes count as motion (opus); persuasive copy and adding/removing a visible UI element are
sonnet, not haiku; risk is exactly low/high and judged by the production code the change
modifies (named surfaces; test-only fixes stay low); areas are counted by what the change modifies
or must run to verify, with `multiplayer` meaning relay/protocol/sim only; P0 non-trivial → opus.
team-run now passes the card's Priority to classify. Routing went 85% → 99%, design 94% → 99%,
tier 90% → 100%, risk 94% → 97%, at ~14% lower cost. Owner rules (motion, security, trivial,
risk-high) untouched.
Consequences: results are directional (no held-out split). The eval lives on branch `eval/classify`
(`.claude/hillclimb/classify/`); rerun it before future classify edits.

## 2026-09-30 — Technical SEO + keyboard/ARIA pass: standard/sonnet vs hard/opus
Context: one P1 card bundles per-route metadata/OG/canonical, JSON-LD, `sitemap.ts`/`robots.ts`,
Core Web Vitals fixes, and full keyboard/ARIA operability across the whole app (nav drawer,
`SegmentedTabs`, `AutoCompleteInput` used by 12 callers, modals, 15 game renderers). The spec is
long and explicit (argues `standard`/`sonnet`) but says "audit first, then fix everything found", so
the actual fix list does not exist until an audit runs (argues `hard`, plan-first).
Decision: `hard`, `needsDesignRound: true`, areas `frontend`/`ui`/`games`, risk `low`, provisional
`engineModel: opus`. Fable's design round must (a) run the audit (bundled `lighthouse` +
`playwright-core` keyboard walkthrough; no new deps — `package.json` stays untouched) and turn
findings into per-step acceptance criteria, (b) tag steps per engine: metadata/sitemap/JSON-LD
and mechanical ARIA labels → `[sonnet]`; combobox pattern for `AutoCompleteInput`, roving
tabindex + arrow keys for `SegmentedTabs`, drawer focus trap, any renderer whose board needs a
keyboard model → `[opus]`, (c) resolve the `src/app/robots.ts` vs existing `public/robots.txt`
conflict (Next refuses both at `/robots.txt`; the card forbids rewriting the file) — ship
`sitemap.ts` only and leave robots to its pending card unless the plan finds a cleaner answer.
Consequences: pays for a design round on a frontend-only card, but the alternative was sonnet
inventing the fix list mid-build across every screen. Future "audit-then-fix-everything" cards
that span more than one area get the same treatment.

## 2026-09-30 — seo-a11y-pass design round: audit-driven plan, sonnet, robots/next-image exclusions
Context: design round for the P1 "Technical SEO + full keyboard and ARIA accessibility pass" card
(`docs/team/designs/2026-09-30-seo-a11y-pass.md`). Fifth cloud round with no `Agent` tool and no
engine teammates in `ListAgents`; the single frontend-engine seat was filled by the planner from
source, and the sign-off pass is the doc's 5b self-review. Opus is banned pipeline-wide for this run,
so the classify stage's provisional `opus` had to resolve to sonnet or fable.
Decision: the round ran the audit itself (bundled `lighthouse` 13.4.1 mobile+desktop on `/` and a game
page, plus a `playwright-core` keyboard walkthrough with `axe-core` injected from `node_modules` —
it is already lighthouse's dependency, so nothing was installed and `package.json` is untouched).
Lighthouse's static a11y/SEO scores were 100 everywhere; every real defect was interactive or
structural (drawer with no trap/Escape, non-focusable brand, tablists without roving tabindex,
mouse-only autocomplete, focus dropped to `<body>` after Play, unlabeled progressbar/asides/inputs,
no canonical/OG/Twitter/JSON-LD/sitemap, LCP background image not preloaded, render-blocking CSS).
Each finding maps to a numbered step with the exact attributes/handlers/code and a done-check, so
`Engine: sonnet` (all 16 steps `[sonnet]`); no step touches motion. Three exclusions are recorded
rather than left implicit: (1) no `src/app/robots.ts` — it cannot coexist with `public/robots.txt`
and the card forbids rewriting that file; the sitemap ships and the pending robots card should add
the `Sitemap:` line; (2) no `next/image` — Vercel Image Optimization is metered, so that is an owner
money decision; plain `<img>` stays; (3) axe `color-contrast` hits are visual and the card forbids
visual changes. Absolute URLs come from one module (`src/configurations/site.ts`: `NEXT_PUBLIC_SITE_URL`
→ Vercel's `VERCEL_PROJECT_PRODUCTION_URL` → the documented production origin as last resort) — the
last fallback is the site's own public origin, not a service URL, so it does not breach the
"URLs come from env" rule. Tabs use automatic activation (selection follows arrow-key focus); the
autocomplete's Enter on a highlighted option fills the input and does not submit (matches today's
click). `experimental.inlineCss` is enabled with an explicit revert rule if the build or styling breaks.
Consequences: "audit-then-fix" cards get their audit in the design round, so the build stage
implements a table of measured findings instead of hunting; a future cloud round can reuse the
same tooling (lighthouse + playwright-core + node_modules/axe-core) without adding dependencies.

## 2026-09-30 — redis-friends-cache design round: Upstash (docs only), Django CACHES, one endpoint, sonnet
Context: design round for the P1 "Redis-backed caching for slow backend reads, starting with Friends
overview" card (`docs/team/designs/2026-09-30-redis-friends-cache.md`). Cloud round, no `Agent` tool:
the backend-engine seat was filled by the planner from source; sign-off is the doc's 5b self-review.
Web access unavailable, so provider facts are marked "verify on signup". Opus banned for this run.
Decision: (1) Provider = Upstash Redis, documented for the owner in `docs/DEPLOYMENT.md` — free tier,
TLS `rediss://` that Django's built-in `RedisCache` + the installed `redis` package speak with no new
dependency, serverless-friendly per-lambda connections, `eu-central-1` next to `fra1`/Supabase, and one
instance for leaderboard ZSET + cache + Socket.IO adapter via the existing `REDIS_URL`. The REST path is
explicitly not used (no Django cache backend for it). Nothing is provisioned by the pipeline. (2) Reads
go through `django.core.cache` via a new `users/friends_cache.py` (keys `users:friends-overview:v1:<pk>`,
namespaced away from DRF `throttle_*` keys, 60 s TTL, exceptions degrade to a miss); the raw leaderboard
client stays for ZSET primitives only, and `docs/CACHING_SCALING_PLAN.md` is revised to say so. (3) The
audit yields exactly one endpoint now — `friends_overview` — with `search_friends` recorded as the next
candidate (generation-key scheme) and `/me/`, leaderboard, wordle, dataset reads excluded with reasons.
Invalidation is inline after every friend/request/block/unblock/remove write for both users (8 call
sites). (4) Per-tier gain stated honestly: real win only with `REDIS_URL`; DatabaseCache hits save 2
queries, misses cost ~2x; cold start / JWT lookup / pooler dominate. `Engine: sonnet`, 9 explicit steps.
Consequences: the owner gets a runbook and a decision, not a Redis bill; a later card can add the
friends-list cache on the same helper. Opus-banned rounds resolve to sonnet when the plan is explicit.

## 2026-09-30 — Expand question pools for games with headroom: risk high vs low, hard/opus
Context: AI P1 card, no override, to grow the small pools (heatmap 6, tictactoe 8, bingo 10,
nba-grid 12, fan-favorites 24, name-logo 30, who-would-win 30, connections 40) plus the
Question-store games (career-path, who-are-ya, contexto, superdraft, imposter, pack-five), with a
hard "verifiably correct against players_curated.json, run each validator" requirement. The work
is spread over two generator families — `backend/trivia/games/*.py::build_pool/validate_rows`
reading hand/tool-authored seeds in `trivia/data_static/` (BE-3), and
`backend/trivia/questions/games/*.py` `generate/materialize/validate` with hard `TARGET` caps run
by `questions/runner.py` against the `Question` table + Storage — and fan-favorites lives in
Supabase (`seed_fan_favorites`), wordle is derived from the `Player` table at
`build_pools_from_db` time. Tests pin today's counts (`test_heatmap` 6, `test_connections` 40,
`test_nba_grid` 12, `test_tictactoe` 8, `bingo.EXPECTED_CARDS`). `risk: low` was defensible: the
bulk of the diff is seed JSON and regenerated `trivia/data/*.json`, not pipeline logic.
Decision: `hard`, `needsDesignRound: true`, areas `backend`/`data`, `risk: high`, provisional
`engineModel: opus`. High because the change cannot stay data-only — it must edit
`data_static/heatmap_gen.py`'s bank, the `TARGET`/`MINIMUM` constants in `questions/games/*.py`,
the count-pinning tests, and re-emit `trivia/data/manifest.json`, i.e. production code of the
data pipeline that every live game reads; and hallucinated content shipped to live games
(fan-favorites, who-would-win, tictactoe) is exactly what the CTO label exists to catch. Opus
because risk-high + hard-with-a-plan; the design round should still tag mechanical steps
(re-running validators, rebuilding pools, bumping count assertions) `[sonnet]` and reserve
`[opus]` for content authoring that needs NBA judgment (connections groups, who-would-win
matchups, fan-favorites answer sets). The round must also decide how pools get rebuilt in a
worktree without `DATABASE_URL` (DB-backed builders raise; the seed-only games can be rebuilt
directly) and whether the runner-driven games are in scope at all for an unattended run that
has no DB/Storage credentials — parking those with a note is acceptable.
Consequences: a design round on a content task, but the alternative was sonnet padding eight
seed files by hand with no plan for verification or for the DB-backed games. Future "expand
content across many games" cards get the same treatment; single-game seed top-ups with an
existing validator stay `standard`/`sonnet`, `risk: low`.

## 2026-09-30 — Docs: QUESTIONS_PUBLIC_BASE in .env.example + ARCHITECTURE §3 refresh: trivial/haiku vs trivial/sonnet, backend-only vs backend+multiplayer
Context: docs card (P1, no override, bootstrap-audit finding). `backend/trivia/questions/storage.py`
lists `QUESTIONS_PUBLIC_BASE` in `REQUIRED` (with the five `SUPABASE_S3_*`/`SUPABASE_STORAGE_BUCKET`
names), but `backend/.env.example` stops at `CLIENT_SECRET`; there is no root `.env.example`, and
`multiplayer_server/.env.example` also lacks it even though `multiplayer_server/src/questions.js`
reads it at load. `docs/ARCHITECTURE.md` §3 still says the relay "fetches the round's data from the
Django backend" (it now reads the schema-1 manifest from Supabase Storage via `questions.js`),
that a friend room holds "exactly 2 players" (`FRIEND_ROOM_SIZE = 2` but turn games override via
`turnGames.roomConfigFor`, and results are sent for "any room size"), and names a live Railway host
that `docs/DEPLOYMENT.md` records as dead. Haiku was defensible under the "trivial → haiku" row
(docs/config, no logic branches); `areas: ["backend","multiplayer"]` was defensible because §3
describes the relay.
Decision: `difficulty: trivial`, `engineModel: sonnet`, `areas: ["backend"]`, `risk: low`, no
design round, `planModel: fable` nominal. Same split as 2026-09-16 / 2026-09-22: haiku is for
zero-judgment copy; "refresh §3 versus the current code" needs the engine to read `index.js` /
`questions.js` and decide sentence by sentence what is stale, and to add the env var with a
placeholder value and a comment (never a real value) in the file(s) the code actually reads.
Backend-only because only prose changes about multiplayer — the 2026-09-20 precedent added
`multiplayer` when relay-area Node code was rewritten; here no relay code moves.
Consequences: "doc is stale versus code" cards are trivial/sonnet, single-area, no design round;
the engine should cover both `.env.example` files that consume the variable (backend and relay)
and keep `.env` / `.env.production` values untouched.

## 2026-09-30 — Handle multiplayer turnReject on the client + drop dead emits: standard/low vs hard/high, frontend-only vs +multiplayer
Context: frontend P1 card, no override, bootstrap-audit finding. The relay emits `turnReject`
`{ message }` via `turnHelpers.reject` (`multiplayer_server/src/index.js`) for every illegal
tictactoe/imposter move in `turnGames.js`, and nothing under `src/` listens. Two client emits are
dead: `leaveMultiplayer` (`src/utils/LeaveMultiplayer.tsx`, zero importers) and `setUserInfo`
(`src/components/UserProfile.tsx` logout path). Checked the server: there is no `socket.on` for
either name anywhere in `multiplayer_server/` or `backend/`; room exit is `leaveMatch` (already
wired through `MultiplayerContext.leaveMatch`) and identity has no de-identify counterpart to
`identify`. `hard`/`risk: high` was defensible under the rubric's "anything touching the
multiplayer protocol" line; `areas` including `multiplayer` was defensible because the fix
consumes a relay event.
Decision: `difficulty: standard`, `areas: ["frontend","ui"]`, `risk: low`, `engineModel: sonnet`,
no design round. The wire contract does not change — the client starts consuming an event the
relay already sends and stops sending two events the relay already ignores; no file under
`multiplayer_server/` moves, and `docs/constraints/MULTIPLAYER_CONSTRAINTS.md` (MP-2, acceptance
check 4) already prescribes the exact fix: a `turnReject` key in the `MultiplayerContext.tsx`
`on` map dispatching a `NOTICE`. Per the classify rubric, `multiplayer` means the relay, its
protocol or its sims; a client listener plus a notice on a multiplayer screen is `frontend`/`ui`.
Wiring the two dead emits up instead would mean inventing relay handlers (protocol change,
design round) for behaviour `leaveMatch` and the disconnect grace window already cover, so
"remove" wins on bias-small: delete `LeaveMultiplayer.tsx`, drop the `setUserInfo` emit and the
`import socket` from `UserProfile.tsx` (MP-13 flags that import as the one non-context socket use).
Consequences: "client-side wiring for an event the relay already emits, no relay edits" is
`standard`/`low`, frontend-only, sonnet. If a future card needs a new relay handler or payload,
it is `multiplayer` + `hard` + design round as before. The build must also refresh the
now-stale prose in `MULTIPLAYER_CONSTRAINTS.md` (MP-2 "known gap", MP-4 dead-emit ❌, MP-13
`UserProfile` aside, acceptance checks 3-5) in the same diff.

## 2026-09-30 — Fix load_dataset shadowing in trivia views: trivial/sonnet vs standard/sonnet
Context: backend card (P1, no override, bootstrap-audit finding). `backend/trivia/views.py:23`
imports `load_dataset` from `trivia.data_pipeline.live_pool` (zero-arg, returns the cached
curated-player row list) and `views.py:49` defines a module-local `load_dataset(path)` (per-path
JSON cache, `None` when missing). The local def wins, so the import is not merely dead — it is
shadowed: `_player_names()` at line 142 calls `load_dataset()` with no arguments intending the
live_pool one and gets `TypeError: missing 1 required positional argument: 'path'`. That helper
sits on the `starting-five/` request path (`_starting_five_row` on the DB branch and the JSON
fallback branch both call it), so the endpoint 500s in production; the only test that exercises it
(`tests/test_starting_five.py::_pin_player_names`) patches `views._player_names` and masks the
bug. Lines 82/162/428/444 pass a path and rely on the local `load_dataset(path)`. Trivial was
defensible (one file, a handful of lines: alias the import and use it in `_player_names`).
Decision: `difficulty: standard`, `engineModel: sonnet`, `areas: ["backend"]`, `risk: low` (only
`trivia/views.py` and a test change; `trivia/data_pipeline/` is not touched), no design round.
Standard rather than trivial because the spec's framing ("remove the other") is wrong — both
implementations are intended, the fix is an import alias, and the card requires a regression
test that calls the real `_player_names()` (unpatched) against a pinned `live_pool.CURATED_PATH`.
Consequences: "shadowed/dead import" audit cards are standard/sonnet when the shadowing hides
a runtime failure on a request path; the engine must keep `views.load_dataset(path)` (its name is
referenced by `admin_api.py`'s comment and by `test_pool_endpoints` behaviour) and alias the
live_pool import instead of renaming the local helper.

## 2026-09-30 — Expand question pools (design round): offline rebuild via sqlite, Question-store scope, heatmap bank, target sizes
Context: design round for the AI P1 card classified 2026-09-30 (above). Open questions were how pools
get rebuilt in a worktree with no `DATABASE_URL`/Storage credentials, whether the runner-driven
Question-store games are in scope, and which tests pin counts. The backend-engine proposal (sonnet)
asked for larger targets (heatmap 16, connections 80, grid 40, bingo 30, fan-favorites 48, career-path
800), a frozen heatmap `BANK` so boards 1-6 stay stable, and a fold-aware `connections_validate.py`.
Decision: (1) rebuild with `DATABASE_URL=""` → sqlite: `migrate` → `seed_fan_favorites` →
`build_pools_from_db`; the DB-only builders are skipped by design (files kept), seed builders are
rewritten, `fan-favorites.json` comes from the sqlite-seeded table (today's published file equals the
normalized seed, so nothing live is lost), `all-players.json` reorders to curated order (accepted — the
monthly production run does the same). (2) Question-store games only as `TARGET` bumps (career-path
300→500, superdraft 200→300, tictactoe 60→120) verified by an in-memory-sqlite `runner.run(...,
dry_run=True)` against the real curated dataset; who-are-ya / imposter / contexto / pack-five recorded as
"no headroom without re-tiering" rather than parked-as-failed. (3) Heatmap `BANK` extended by 20 pinned
criteria; boards 1-6 regenerate — variety is the spec's stated preference, the validator re-proves every
board, the game is hidden. (4) Targets are doubles (12/16/24/20/60/60/40): every authored board needs
per-item verification against real data; a second card can top up with the guidelines this one writes.
(5) The connections validator is not rewritten (it would force edits to 11 legacy tiles on existing
boards); new boards are held to a tile-resolution + champion-roster check script and to label kinds the
validator can derive. (6) `seed_fan_favorites` gets the one-line `category` fix because both the offline
rebuild and the eventual production seeding depend on it. (7) Wordle: maxed at 525/525 under the build
rule; +6 only via suffix stripping — noted, not done. Engine per step: 1-7 `[opus]` (content needing NBA
judgment), 8-11 `[sonnet]`. Doc: `docs/team/designs/2026-09-30-expand-question-pools.md`.
Consequences: the card ships without credentials, but the owner must run `seed_fan_favorites` against
production before the 2026-10-01 monthly refresh or `fan-favorites.json` regresses to 24 boards — the
handoff is in the design doc. Follow-up cards named there: contexto secret exhaustion (99 secrets vs
`NO_REPEAT_DAYS = 365`), fame-tier re-tiering, connections validator hardening + legacy tile repair.

## 2026-10-01 — Turn games never emit roundData, online TTT/Imposter stall on intro: client-side standard/low vs relay-side hard/high
Context: multiplayer P1 card (3eb2cfb1-c595-81b7-977d-c401408d8d7a), no override, found by browser
QA on the turnReject card. Verified on origin/dev (643393e): `dealRound` (`multiplayer_server/src/
index.js:180`) returns after `turnGames.init` for `TURN_GAMES`, and `initTTT`/`initImposter` only
`broadcastTurnState` — no `roundData` has ever been emitted for turn games (both sides landed in
merge 86f4373). Client side, `MultiplayerContext.tsx` leaves `intro` only in `ROUND_DATA` (when
`introElapsed`) or `INTRO_ELAPSED` (when `gameData` is set); `TURN_STATE` just stores `turnState`,
so the phase never advances and `OnlineMatch.tsx` shows "Loading the game..." indefinitely. The
same gate breaks resume: `snapshotFor` carries `gameData: null` for turn games, so the `playing`
branch (`mp.gameData ? renderGame(...) : <CourtLoader>`) spins forever even after `resumeFor`
re-pushes `turnState`. Not a store problem: a failing `questions.deal` would surface as
`roundDataError` -> `mp.error` text, not the silent loader QA saw. Neither turn renderer needs
`gameData` online — `TicTacToe` renders purely from `turn` in its MP branch and `ImposterGame`
only reads `gameInfo?.[0]?.names` for suggestions (tolerates `[]`). Two defensible fixes: (a) relay
emits a stub `roundData` (`gameData: []`) after `turnGames.init` and sets `room.gameData` so
resume matches — a wire-contract addition, `multiplayer` + `hard` + `risk: high` + design round
per the 2026-09-30 turnReject entry; (b) client treats `turnState` as the turn-game equivalent of
`roundData`: `TURN_STATE` advances `intro`->`playing` when `introElapsed`, `INTRO_ELAPSED` checks
`gameData || turnState`, and `OnlineMatch` gates the play stage and the "Get ready..." line on
`gameData || turnState` (passing `gameData ?? []` to `renderGame`). Also weighed opus for
"multiplayer timing" vs sonnet.
Decision: (b). `difficulty: standard`, `areas: ["frontend","ui"]`, `risk: low`, `engineModel:
sonnet`, no design round. The relay's "turnState instead of roundData" split is deliberate and
documented (MP-3, `dealRound` comment); the client reducer simply never got the matching
transition. No file under `multiplayer_server/` moves, the 29-event wire contract is unchanged, and
the fix is three named edits each with a done-check (intro advances on turnState, resume into a
live turn game renders the board, round games unaffected). Sonnet over opus: no timing is being
designed, the 2600 ms intro hold and the existing `introElapsed` handshake are reused verbatim.
Consequences: same precedent as the turnReject card — consuming/gating on an event the relay
already sends is frontend-only standard/low. The build must cover the resume path (MP-7) in the
same diff and refresh the MP-7 "renderer remounts on the same gameData" aside so it mentions
turn games resume from `turnState`. If a later card decides turn games should also emit
`roundData` for symmetry, that is a protocol change and goes through a design round.

## 2026-10-01 — dealRound leaves stale room.gameData on the turn-game branch: single-area relay fix standard/low vs "touches the multiplayer protocol" hard/high
Context: multiplayer P1 follow-up (3ec2cfb1-c595-814b-ab36-fa94ce911571) from code review of the
turn-games intro card. Verified on origin/dev (d976ac9): `dealRound` (`multiplayer_server/src/
index.js:180-197`) clears `room.turnTimer`/`room.turn` (183-185) but the `TURN_GAMES` branch returns
before line 202, the only place `room.gameData` is written. After a round game, `registerAccept`
(780-797) swaps `gameId`/`game`, sets `phase: "intro"`, emits `matchRestart` and calls `dealRound`;
`turnGames.init` sets `phase: "playing"` and never touches `gameData`, so `snapshotFor` (304-345)
sends the previous round's array on every `identify` resume. Client side `RESUME` copies it into
`gameData` and `OnlineMatch.tsx:102` now mounts the renderer on `gameData || turnState`, so the
turn renderer mounts with a foreign payload and `turn: null` until `resumeFor` re-pushes
`turnState` (`ImposterGame` reads `gameInfo[0]?.names` from it). The fix is one statement
(`room.gameData = null;` beside `room.turn = null;`) and a sim assertion. The spec names
`scripts/sim_turngames.js` for the assertion, but that sim only requires `turnGames.js` and builds
fake rooms — it never loads `index.js`, so it cannot observe `dealRound` or `snapshotFor`;
`scripts/sim_round_fanout.js` is the harness that stubs express/socket.io, drives the real relay
through fake sockets and already asserts a reconnect's `resumeMatch` snapshot. Weighed: (a)
`hard` + `risk: high` + design round because the rubric lists "anything touching multiplayer
protocol" and the change edits relay production code; (b) `standard` + `risk: low`, no design
round, as a bounded single-area relay bug fix. Also weighed opus for "multiplayer" vs sonnet.
Decision: (b). `difficulty: standard`, `areas: ["backend","multiplayer"]` (backend-engine owns
`multiplayer_server/`; only that directory changes), `risk: low`, `engineModel: sonnet`,
`needsDesignRound: false`. The protocol is the set of events and payload shapes: no event is added
(contrast option (a) of the 2026-10-01 intro entry, a new `roundData` emit), and `resumeMatch.
gameData` is already nullable (it is `null` for a turn game dealt from a fresh match). The fix only
makes the switch path produce the value the fresh path already produces, so it is a state-reset
correctness fix, not a contract change. `["backend","multiplayer"]` here is one engine plus its
sub-area, like `["frontend","ui"]` — the 2026-09-20 precedent took a design round because it
changed both `backend/` tests and a relay sim, two codebases; this touches one. Sonnet over opus:
no timing is designed; two steps each with a done-check (reset line; fanout-sim check that a
round->turn switch followed by a resume snapshots `gameData === null` and still re-pushes
`turnState`).
Consequences: a relay change that resets or corrects room state without adding an event or
changing a payload shape is `standard`/`low`, backend+multiplayer, sonnet, no design round; adding
an emit, a handler or a payload field stays `hard`/`high` with a design round. The build must put
the assertion in `scripts/sim_round_fanout.js` (extend its questions fixture with a tictactoe
question and names, add a tictactoe `GAMES` entry, drive `proposeSwitch` + `respondProposal
{accept: true}` after a round game, settle on `turnState`, then disconnect + `identify` the same
user) rather than in `sim_turngames.js` as the spec says, and may add a comment to `sim_turngames.js`
noting that relay-level assertions live in the fanout sim. Acceptance check 2 of
`MULTIPLAYER_CONSTRAINTS.md` still ends `All round fan-out checks passed.`; MP-7's "turn games have
no `gameData`" sentence becomes true after a switch as well and needs no rewrite.

## 2026-10-01 — Remove 6 duplicate DB indexes on friends/blocking tables: standard/opus vs hard, sonnet vs opus
Context: backend P1 card, no override, Supabase advisor finding. `backend/users/models.py` declares
`Meta.indexes = [Index(fields=["receiver"]), Index(fields=["sender"])]` on `FriendRequest`,
`["user_low"]`/`["user_high"]` on `Friendship` and `["blocker"]`/`["blocked"]` on `BlockedUser`
(all created in `0004_blockeduser_friendrequest_friendship.py`), each duplicating the index Django
already builds for the FK column. The fix is deleting the six single-column `Index` entries (the
`UniqueConstraint`s stay) and letting `makemigrations` emit one `0007` with six `RemoveIndex`
operations; 0004 is not edited (BE-6). The difficulty rubric lists "migrations" under `hard`, and
`hard` was defensible on that word alone; `sonnet` was defensible because the work is six deleted
lines plus a generated file and an EXPLAIN read-back, with nothing to invent.
Decision: `difficulty: standard`, `areas: ["backend"]`, `risk: high` (AUTH-11 names
`users/models.py` and any `users/migrations/`; friends/blocking is on the rubric's high list; the
migration runs on the dev/prod shared DB at deploy), `engineModel: opus`, no design round. Standard
rather than hard because the "migrations" trigger is meant for schema changes that need a plan
(data migrations, new columns with backfills, shape changes several readers depend on) — a
drop-only `RemoveIndex` migration auto-generated from a Meta edit has no design to make, and a
design round would be pure machinery (bias-small rule). Opus rather than sonnet because the
09-29 override reads `risk: high` → opus unconditionally (the "not trivial" qualifier attaches to
P0 only) and the owner's phrasing was "complex/important → Opus"; a production migration on the
users app is important even when it is simple.
Consequences: Supabase-advisor "duplicate index" cards on AUTH-11 tables are standard/opus,
risk high, no design round; the same card on a non-protected table would be standard/sonnet,
risk low. The engine must verify with `makemigrations --check --dry-run` after generating, keep
the FK-side indexes and both `UniqueConstraint`s, and show an EXPLAIN (Django `.explain()` is
enough) for the `friends.py` lookups on `user_low`/`user_high`, `receiver`/`sender`,
`blocker`/`blocked` still hitting the FK index. The 41 "unused index" notes stay untouched.

## 2026-10-02 — Who Would Win frontend from a stale-but-settled plan doc: standard/sonnet vs hard+design round
Context: frontend P1 card "Build the Who Would Win frontend (backend already live)", no override. Verified on
this checkout: the backend half is complete (`backend/trivia/games/who_would_win.py` with `get_round`,
`get_tally` at `/trivia/who-would-win/tally/?qid=`, `build_pool`, `validate_rows`, `EXTRA_URLS`; 60-row seed
and pool, manifest entry, `tests/test_who_would_win.py`, MP endpoint in `gameEndpoints.js:16`) and the
frontend half is entirely absent (no renderer, no CSS, no `GameUtils` entry, no `RenderGame` case, no
`WwwMatchup` type, nothing under `src/` mentions the game; `thumb_who_would_win.jpg` does exist). The spec
points at `docs/superpowers/plans/2026-07-05-who-would-win.md`, whose game design is settled (10 matchups,
tap-a-side vote POSTed as `correct:false` to `/trivia/log-guesses/`, then GET tally and show the split,
crowd-agreement summary, `onGameEnd(0)` once from Finish) but whose frame is stale: it claims the shared
wiring is "pre-staged/frozen" (it is not — `GameUtils.tsx`, `RenderGame.tsx`, `types/types.tsx` all need
edits), it targets the Vite era (`App.tsx` route, `npx tsc -b`, `:5173` Vite) when the app is Next.js 16
with a single `src/app/[game]` route that serves every `visibleGames` entry, and its TSX uses a bare
`.www-wrap` root with a hand-rolled header, which `docs/GAME_DESIGN_CONSTRAINTS.md` RULE 0 now forbids
(`<GameFrame>` root, `Status`/`Prompt`/`Board`/`Action` slots). `MASTER_PLAN.md` W3-8 says "Built
2026-07-06" and the constraints doc already lists Who Would Win's accepted deviations (fill game, no
`Correct! +N`, `#fff` on brand fills) — evidence a frontend once existed and was lost in the Next
migration, which is why the doc rows survive. Weighed: (a) `hard` + design round, because the plan is
stale and the engine must re-shape the component into the shell; (b) `standard`/`sonnet`, no design round,
because every stale item is a mechanical adaptation with an exact target already written down.
Also weighed opus for the motion override: the split bars animate in (`width 0 -> pct%`, 0.6s easeOut)
and the summary fades up, but motion is not the core — the vote/tally/summary flow is, and the plan
already pins the durations.
Decision: (b). `difficulty: standard`, `areas: ["frontend","ui"]`, `risk: low` (no protected surface;
backend untouched; the renderer only calls two existing endpoints), `engineModel: sonnet`,
`needsDesignRound: false`. Standard rather than hard: one engine, one codebase, an existing renderer
pattern (`FanFavorites.tsx` — same `apiFetch` log-guesses call, `motion` + `useReducedMotion`,
`GameFrame` root, `.ff-` prefixed CSS in `src/styles/`), and the four add-a-game touchpoints are
enumerated in the constraints doc. Sonnet rather than opus: long-and-explicit — the plan's component,
stylesheet, class list, tally contract and acceptance checks exist; the engine translates the root into
`GameFrame` slots, adds the `WwwMatchup` type + `GameUtils`/`RenderGame` entries, and keeps the design.
Consequences: when a card's referenced plan doc is settled on the game design but stale on shell/tooling,
that is not a reason for a design round — the build brief must instead name the stale parts explicitly:
(1) root is `<GameFrame>` per RULE 0, not `.www-wrap`; header goes in `Status`/`Prompt`, the arena in
`Board`, the Next/Finish button in `Action`; (2) the shared wiring is NOT pre-staged — add `WwwMatchup`
to `types.tsx` (and to the `GameData` union), the `who-would-win` `Game` entry (`pointsPerCorrect: 0`,
`maxPoints: 0`, `fetchData: () => fetchGamePool("who-would-win", 10)`, `thumb_who_would_win.jpg`) and the
`RenderGame` case; (3) no route file — `[game]/page.tsx` picks it up from `visibleGames`; (4) verify with
`npx next typegen && npx tsc --noEmit`, `npm run build`, `npm run ui:audit` (add the id to the `GAMES`
mirror in `scripts/ui-audit.mjs`) — not `npx tsc -b`; (5) `MASTER_PLAN.md` W3-8 status may be refreshed
in the same diff. Open product note for the owner, not a blocker: with the `Game` entry visible,
`FriendPlay` lists the game online and the relay ranks a 0-point session purely by elapsed time; the
engine should accept and ignore the `multiplayer`/`turn` props as the plan does, and a later card can
decide whether an opinion game belongs in the online picker.

## 2026-10-02 — Tic-Tac-Toe rows show old franchise names: backend-only relabel-at-materialize vs backend+data regeneration
Context: backend P1 card, no override. Verified on origin/dev: `_team_criteria()` in
`backend/trivia/questions/games/tictactoe.py:46` does `names.setdefault(abbr, name)` over
`dataset.playable` in row order, so a franchise's label is whichever era name the first player
seen happened to play under ("Seattle SuperSonics" for OKC; the curated data also carries
Vancouver/Memphis, NJ/Brooklyn, Bobcats/Hornets, KC/Sacramento, 7 Bullets/Wizards names and one
empty-string WAS name). Stints are `{abbr, name, start_year, end_year, gp, ppg}` — `abbr` is
already the modern abbreviation (`curated_players.build_stints`), and the modern display name is
derivable in-process as the `name` of the stint with the greatest `start_year` per abbr, the same
rule `questions/snapshot.py::_current_team_abbr` already uses. No canonical abbr->modern-name map
exists in `backend/` (`modern_abbr_index()` keys on team_id, which stints do not keep, and pulls
`nba_api`); the frontend `teamLogos.ts` resolves logos from any era name, so only the text is
wrong. Stale labels also live in every stored `Question.definition` row, but the runner
(`_materialize_row`) publishes `mod.materialize(row.definition, dataset)`, and `materialize`
passes `rows` through verbatim — so weighed (a) `["backend","data"]` with a one-off DB relabel
or regeneration of the active TTT boards (widens to data, likely a design round, touches
`content_hash` dedupe), vs (b) `["backend"]` only: fix `_team_criteria` and have `materialize`
re-derive team-row labels from the dataset, so the next daily `maintain_questions` snapshot
heals the published boards with no migration, no regeneration and no definition rewrite.
Decision: (b). `difficulty: standard`, `areas: ["backend"]`, `risk: low` (`trivia/questions/` is
its own boundary per BACKEND_CONSTRAINTS, not `trivia/data_pipeline/`, auth or a protected path;
the seed JSON and `build_pools_from_db` pools are untouched), `engineModel: sonnet`, no design
round. Sonnet over opus: two bounded edits with done-checks (a helper picking the latest
non-empty stint name per abbr, used by both `_team_criteria` and `materialize`; a test in
`test_questions_tictactoe.py` with a fixture player carrying a Seattle->OKC stint pair asserting
the row label and the materialized row label are "Oklahoma City Thunder").
Consequences: a stale-label bug in a pre-generated question family is fixed at materialize time
so stored definitions self-heal on the next snapshot — not by data regeneration; that keeps it
`["backend"]`/standard/low. Known residue the brief should name: `content_hash` includes labels,
so a newly generated board can duplicate an old stale-labelled one's rows+cols (rare, TARGET
120 is already full); fixing dedupe to hash on values only is a separate card if it ever
matters. Seed boards use nicknames ("Lakers") while generated boards use full era names — a
pre-existing inconsistency, out of scope.

## 2026-10-02 — Question games move onto the manifest-v3 publisher; one file per question, maintenance inside the publish transaction
Context: phase 6 of the independent game-data publishing design. Career Path, Who Are Ya,
Tic-Tac-Toe and LeContexto were published by `maintain_questions` to Supabase Storage as a
versioned snapshot (every file re-uploaded and re-downloaded each day), separate from the v3
data host the pool games use.
Decision: `publish_v3` gets `kind: "questions"`: a content-addressed index (the snapshot index
minus its per-publish `version`, plus `files` = qid -> sha12) and one content-addressed file per
question holding the snapshot's exact bytes; the question games' NamesEntry list is a separate
top-level `question_names` file (the all-players `names` strings stay, because Fan Favorites /
Starting 5 need every dataset name as a string while the question games need ids, aliases and
bio facts for the playable pool only). `publish_game_data_v3` runs the runner's maintenance
(`runner.maintain`) and builds every game inside one transaction, reading the committed
`players_curated.json` (byte-identical to the Storage dataset) instead of Storage. Site and relay
read a question game from v3 when the manifest has it, else from the store (logged once).
`maintain-questions.yml` stays, manual only, for the hidden superdraft/imposter.
Consequences: unchanged questions are never re-uploaded or re-downloaded; one button publishes all
nine file-based games; a regenerated curated dataset must be committed (as for `names`) before a
publish sees it; the question index grows (career-path ~7 KB gzip vs ~1 KB) because sha12s do
not compress; the Supabase snapshot is retired 30 days after the switch by the owner.

## 2026-10-03 — Motion reviewer joins the review stage
Context: the owner wants every visible text change and screen change to be smooth, and asked for a
subagent that checks animations are used correctly and finds places that should be animated but are not.
A shared motion system already exists (`src/motion/tokens.ts`, `variants.ts`, `src/components/motion/*`
including `SwapText`), but nothing in the pipeline checked that new UI work used it.
Decision: new read-only agent `.claude/agents/motion-reviewer.md` (model `opus`). The review stage runs it
next to `code-reviewer` whenever the diff touches `src/**/*.tsx` or `src/**/*.css`. Check A: motion that
exists (shared pieces, tokens, reduced motion, jank, aria-live, timing). Check B: motion that is missing
(abrupt text, conditional blocks, result and modal screens). blocker/major go back to build; minor and
missing go in the commit body. `code-reviewer` stays fable and is not replaced.
Consequences: one extra Opus pass per UI task (more plan usage, only on UI diffs). The Notion card tool
(`scripts/notion.mjs create-card`) also gained `--body-file` (markdown-lite with uploaded local images),
`--priority` and `--difficulty`, so tickets can carry long specs, screenshots and a Difficulty override.

## 2026-10-03 — Cut backend cold start (slim function + pre-warm): standard vs hard, sonnet vs opus, risk high
Context: fullstack P1 card, no override, with a complete owner-written plan already on dev
(`docs/team/designs/2026-10-03-backend-cold-start.md`: A split `requirements.txt` /
`requirements-pipeline.txt` + remove dead pandas/nba_api fallbacks in `trivia/views.py:103/123/188` and
`trivia/dynamic_data/players.py`; B lazy-import `requests`/`google.oauth2`/`PIL` inside
`users/views.py`, `users/photos.py`, `trivia/questions/storage.py`; C `GET /api/health/` + a
non-blocking guest pre-warm fetch in `src/app/providers.tsx`; D owner checks Fluid compute). Verified on
this checkout: `users/views.py:4,11-12` and `photos.py:8` import at module level as stated; four
workflows (`wordle-daily`, `publish-game-data`, `game-data-freshness`, `maintain-questions`) plus
`README.md` do `pip install -r backend/requirements.txt`, so the split reaches the data pipeline's
install path. Areas therefore `frontend`,`backend`,`auth`,`data` — a design round regardless of
difficulty. The card says "risk medium"; the rubric has no such value. Weighed: (a) `hard` — the
rubric lists multi-area under hard, and the dependency split + startup-import guard test are new
patterns for the repo; (b) `standard` — nothing needs inventing, every step in the plan names its file
and done-check, and the design round already runs because of multi-area, so `hard` would add no
machinery (bias-small rule, as in the 10-01 duplicate-index entry). Engine: the spec routes "sonnet
for all steps" and 09-23 kept auth-bootstrap perf on sonnet, but that predates the 09-29 override,
which 10-01 settled as `risk: high` → opus unconditionally.
Decision: `difficulty: standard`, `needsDesignRound: true`, `risk: high` (AUTH-11 names
`users/views.py` login/google endpoints and `users/photos.py`; `backend/requirements.txt` and
`.github/workflows/` are PIPELINE §6 protected paths; the production dependency set changes),
provisional `engineModel: opus`, `planModel: fable`. The design round should tag per step: `[opus]`
for the auth-view/photo lazy-import edits and the dead-fallback removal (behaviour must stay identical
when the DB has data; empty table → clear JSON error, not a stats.nba.com call), `[sonnet]` for the
requirements split, workflow/script/README install lines, the health endpoint, the guest pre-warm
fetch and the `sys.modules` startup test. It must also grep every `pip install -r` (and
`requirements-publish.txt`'s relation to the new pipeline file) so no workflow loses pandas/nba_api,
and decide how bundle size and cold-start timings get measured in an unattended run (likely: tests +
`-X importtime` in the worktree; the `vercel inspect` and 20-min-idle samples are owner/QA evidence
noted in the PR, not blockers). Step D is owner-only and not a build step.
Consequences: owner-planned perf cards that touch AUTH-11 files stay `standard` + design round +
`risk: high`, with opus provisional and the round splitting steps by judgment; "risk medium" on a card
maps to high whenever an AUTH-11 or protected path is in the diff.

## 2026-10-03 — Cut backend cold start: design round settles the dependency split, the fallbacks, the health path and per-step engines
Context: design round for the P1 fullstack card (classify entry above). The owner-written doc
`docs/team/designs/2026-10-03-backend-cold-start.md` is the design doc; the round appended to it
rather than creating a second file. This cloud planner had no agent-spawning tool (no
`Agent`/`Task` in the session, `ListAgents` showed only the planner), so the two engine proposals
and the sign-off were written by the planner from `.claude/agents/backend-engine.md` /
`frontend-engine.md` plus a code read, and the doc says so.
Weighed and decided: (1) three requirements files — `requirements.txt` web-only (what Vercel
installs), new `requirements-pipeline.txt` = `-r requirements.txt` + pandas + nba_api,
`requirements-publish.txt` untouched (boto3 is a different consumer set) — over folding boto3 in.
(2) Consumers: `publish-game-data`, `game-data-freshness`, `maintain-questions` workflows (cache
path `backend/requirements*.txt`), the team-run workspace install, the nightly routine prompt,
README and DATA_PIPELINE one-liners; `wordle-daily.yml` stays on the web file
(`pick_daily_wordle` imports nothing from the pipeline). The test suite itself needs the pipeline
file (`test_curated_players.py` imports nba_api/requests; `test_refresh_command.py` patches
`starting_five_utils`, which imports pandas), which is why team-run's install line changes.
(3) The three `nba_api.stats.static` fallbacks read bundled static lists, not stats.nba.com —
the card's "blocked IPs" reason is wrong for them — but they are the only runtime reason for
nba_api, so: `name-logo` empty table -> `500 {"error": "No team data available."}`, `wordle` ->
`500 {"error": "no wordle words available"}` (BE-8 classic-view convention), `all-players` ->
curated dataset names (BE-11), `guess-mvps` keeps its bundled CSV via stdlib `csv` (identical
shape). (4) `GET /api/health/` from `backend/backend/health.py`, routed in `backend/backend/urls.py`
— `BACKEND_URL` ends in `/api`, so the frontend calls `${BACKEND_URL}/health/`; not in
`users/urls.py` to keep the AUTH-11 import graph out of it. (5) Pre-warm = `prewarmBackend()` in
`src/utils/session.ts`, called only in the `!getRefreshToken()` branch of `restoreSession`, so it
never duplicates `/me/`. (6) `trivia/questions/storage.py` and the `*_utils.py`/`curated_validate`
files are not touched or moved: nothing on the request path imports them; the guard proves it.
(7) Startup guard runs in a fresh subprocess (the test process already has PIL/nba_api loaded via
sibling tests) in `trivia/tests/test_startup.py`; fallbacks in `trivia/tests/test_classic_fallbacks.py`.
(8) Unattended measurement = WSGI+URLconf startup ms and loaded-heavy list before/after in the
venv, plus `du -sm` of pandas/numpy/numpy.libs/nba_api as the expected bundle delta; `vercel
inspect`, 20-min-idle samples and Fluid compute are owner evidence listed in the build report.
Engine: mixed — backend sonnet 1-3, opus 4-7 (classic-view fallback removal, `users/views.py`
and `users/photos.py` lazy imports: AUTH-11 files where behaviour must stay identical), sonnet
8-11; frontend sonnet 12-13.
Consequences: a module-level `import requests`/`PIL`/`google`/`pandas`/`nba_api` anywhere on the
request path now fails the suite by name; the web function's dependency set and the pipeline's are
two files, and any new installer must pick the right one; `backend/.venv/` is untracked and not
ignored in cloud checkouts, so engines stage by explicit path.

## 2026-10-03 — cold-start guard: requests is a DRF import
Context: build of the cold-start card, after steps 4-7. The startup guard planned in step 9
listed `requests` among the modules that must not be loaded by `get_wsgi_application()` + URL
resolution, but `rest_framework/compat.py:48` does `import requests` (optional dependency) whenever
the package is installed, reached by the first `@api_view` module the URL conf imports. `requests`
cannot leave `requirements.txt`: `google_login` and `google.auth.transport.requests` use it. Measured
`-X importtime` cost of the subtree on Linux: ~51 ms (the owner doc's ~400 ms was a Windows figure).
Options: (a) drop `requests` from the guard and say why in the test; (b) rewrite `google_login` on
`urllib`/`google.auth.transport.urllib3` and drop `requests` — auth logic in an AUTH-11 file on a
risk-high card, not asked for; (c) stub `sys.modules` — a hack.
Decision: (a). Guard tuple `("pandas", "numpy", "nba_api", "PIL", "google")`; the test comment
names DRF as the reason; step 11's report states the measured `requests` cost so the owner sees
the trade-off; the step 1/11 measurement list still includes `requests`.
Consequences: the card's "Done when" is met minus `requests`, which is documented rather than
asserted; moving Google login off `requests` (and `requests` out of the web set) is a separate
card if the ~51 ms ever matters.

## 2026-10-03 — Single "Close game" control on every game screen: card says sonnet, P0 override says opus; standard, no design round
Context: frontend P0 card, no Difficulty override, owner-investigated spec with a "Model routing:
sonnet" hint. Screenshots (Starting 5 and Fan Favorites result at phone width) confirm the bug: the
in-place `ScorePanel` ("Play again" / "Close game") sits above the shell's `.exit-link` "Exit game",
two leave controls at once. Verified on dev 6450a5f: `MiniGame.tsx:274` renders `.exit-link` for the
whole `playing` stage; the shell already receives the in-place ending — `onGameEnd(finalScore,
{ inPlace: true })` at `MiniGame.tsx:260-264` — but only uses `inPlace` to skip `setShowResult`,
storing no ended flag, so the exit link has nothing to key off today. Hiding it is one boolean state
set there and cleared in `handleStart`/`handleRestart`/`handleExit`/the `[gameId]` effect, plus a
conditional render: a few lines, which is the card's own threshold for skipping a design round.
`onExit` is dead (`RenderGame.tsx:53/69/114`, `StartingFive.tsx:19`, never read). Wordle ends via
`GameResult` (no `inPlace`), so "Close game only" there is a `GameResult`/shell condition, not a
renderer change. Hidden games' hand-rolled copies (`NbaGrid.tsx:422-423`, `SuperDraft.tsx:514-521,
667-674`) already read "Close game".
Weighed: (a) `difficulty: trivial` — the rename itself is given text; rejected because the task
removes/hides a visible UI element (rubric: visual check needed, not haiku) and adds shell state.
(b) `standard` with `needsDesignRound: false` — one area (`frontend`/`ui`), existing patterns, every
step has an acceptance check in the card. Engine: (c) `sonnet`, as the card routes and as the work is
long-and-explicit; (d) `opus`, because the 09-29 override ("`risk: high` or a non-trivial P0 → opus")
is unconditional and the 09-29 routing-eval entry restates it ("P0 non-trivial → opus"). The
card's routing line is a hint, not a Difficulty override, and only an override beats the rubric.
Decision: `difficulty: standard`, `areas: frontend, ui`, `risk: low`, `engineModel: opus`
(provisional, by the P0 override), `planModel: fable`, `needsDesignRound: false`.
Consequences: a card's "Model routing" hint does not downgrade a non-trivial P0 from opus; if the
owner wants sonnet on simple P0 cards, the override text in `classify/SKILL.md` is the place to
change it, not per-card. The build engine should key the hidden exit link off the existing
`inPlace` signal rather than inventing a renderer→shell callback or store flag.

## 2026-10-03 — Career Path result at the top: design round picks "same five slots, the content swaps"
Context: design round for the P0 frontend card (`hard`, areas frontend/ui/games, risk low). Doc:
`docs/team/designs/2026-10-03-career-path-result-top.md`. As on the cold-start round, this cloud
planner had no agent-spawning tool, so both proposals and the sign-off were written by the planner
from `frontend-engine.md`, the constraint docs and a full code read; `impeccable:impeccable` is not
installed here, so `GAME_DESIGN_CONSTRAINTS.md` was the only design guidance (it outranks generic
design skills for renderers anyway).
Weighed: (A) keep all five `GameFrame` slots mounted and swap each slot's content for an
equal-height end state — result line (`ScoreLine`) lone-left in the Status slot, a 22px chip toggle
in the Prompt slot, rail + answer panes stacked in one grid cell in the Board, `ScoreActions` in the
Action slot; (B) replace Status+Progress+Prompt with one result card and slide the answer in under
the rail. B needs either a per-game header wrapper (Rule 0 forbids) or a `layout` animation on the
shared `GameFrame` div to avoid the height jump, plus a reserved empty band for the answer on a
loss (Rule 6.2); A resizes nothing by construction.
Decided: (1) A. (2) `ScorePanel` becomes `ScoreLine` + `ScoreActions` + the composing default
export — an extension, not a fork; `EndSequence` untouched. (3) `ScoreLine` always renders the
score through `AnimatedNumber`, so Who Are Ya, Starting Five, Fan Favorites and Heatmap gain the
0.9 s count-up — deliberate, one shared behaviour, screenshots in the Done-when cover it. (4)
GameResult's spring becomes `springs.result` and the `resultIn` variant, consumed by `GameResult`
(dedupe) and the Career Path result line, because the card demands "reuse GameResult's spring" and
"tokens only". (5) New shared variant `stackPane` (swap's values + `visibility` via `transitionEnd`
+ `delayChildren`) for two always-mounted panes in one grid cell; `AnimatePresence mode="wait"`
cannot keep the zone rail-tall. (6) Career Path drops the §7b 1.5 s loader (`input -> score`): the
reveal is player-driven and the owner's rule is no button waits more than 400 ms; recorded in the
Accepted deviations table. (7) "Rail expanded or scrolled" = scrolled; a wrapping grid needs ~650px
at 390 wide. (8) The play label and counter vanish without an exit animation when the result
mounts: an exit under `mode="wait"` would slide the label to centre (lone-left rule) while fading;
a `missing` minor from the motion reviewer is accepted. (9) Rule 6.3 fix folded in: the losing
guess flashes `Not him.`, not `Out of guesses` — one string in the branch the plan rewrites.
Engine: mixed — opus on steps 3-7 (ScorePanel split, renderer header/end flow/stage panes, the
CSS that makes the slots static), sonnet on 1-2 (tokens/variants, GameResult 3-line swap) and
8-10 (docs, commit notes).
Consequences: an in-place game that wants its result at the top renders `ScoreLine` in the
Status slot and `ScoreActions` in the score slot; a view toggle that must not resize its container
uses `stackPane` on two always-mounted panes sharing a grid cell; `springs.result`/`resultIn` are
the only sanctioned result-entrance values.

## 2026-10-03 — Pipeline v2: scripts for the mechanical steps, one brief per card, resume-based fix loop, tiered models
Context: the 2026-10-03 08:00 UTC routine run shipped one card in ~90 minutes and ~1.2M tokens.
Browser QA took ~40 min (improvised exploration, per-run Chromium install, rebuilt mocks), the
Fable design round 17 min / 204k tokens (and in a headless run the planner role-played both the
proposals and the sign-off itself), every build spawn re-read ~2,000 lines of constraint docs, and
the reviewer re-ran lint/build that verify had just run. Lint+typecheck+build were 40 s. With two
runs a day that is 2–4 cards/day. Design: `designs/2026-10-03-pipeline-v2-loop-architecture.md`.
Decision: (1) intake, brief, verify, QA (scoped by `.claude/team/qa-map.json`) and the review
package are scripts under `scripts/team/`; agents do classify, plan, build, review. (2) Every
agent reads `.team/run/<slug>/brief.md` — spec, plan, quoted rules that apply, CODE_MAP hits —
instead of the full docs. (3) A failed gate resumes the same engine via SendMessage with the
failure lines only; round 3 escalates one model up; round 4 does not exist; a no-progress breaker
fails early. (4) The design round runs only for `hard` cards, one pass, 10 min; a spec with
numbered steps naming files is `standard` and its steps are the plan. (5) Models: orchestrator
and classify on sonnet, reviews on sonnet unless P0/risk-high/hard/protected paths (fable),
motion-reviewer only on motion diffs, Fable only for hard planning and risky review.
(6) Two lanes for cards with disjoint areas; per-tier budgets (10/25/45 min) replace the flat
72-minute cutoff. (7) The routine's setup script pre-installs deps/Chromium/venv/sqlite once.
Rejected: agent teams (not spawnable headless, ~7x tokens), claude-flow swarms, making the run
depend on the Workflow tool (unmeasured for build→test→review; kept optional).
Consequences: `test-qa-engine` retired; `.team/journal.json` replaced by `.team/run/<slug>/state.json`;
`team-run.ps1` passes `--model sonnet`; the routine UI model should be Sonnet 5.5 and its setup
script `infra/routine/setup.sh`. Targets to verify on the next runs: standard card 15–25 min,
≤500k tokens; 4–6 cards per 90-minute run.
Measured on 2026-10-03 (local, Windows): smoke card (trivial, docs-only) intake→ship in ~3 min; gate 1 in a
fresh worktree `npm ci --prefer-offline` 143 s + lint 47 s + typegen 14 s + tsc 19 s + build 79 s; gate 2 on a
shared-UI diff (3-game sample × 3 viewports + 2 routes × 2 widths, lane Django + `next start`) 176–229 s.

## 2026-10-03 — Contexto ended on the full-screen result: an omission, now enforced (Rule 7.3)
Context: Contexto's end replaced the whole game with a "Good try! 0 / 200" card and never showed the
secret player, unlike the other answer-reveal games. Why it was missed: Contexto was built 2026-07-05
(`aada0cd`, plan `docs/superpowers/plans/2026-07-05-contexto.md`), before Rule 7b existed. Rule 7b was
written 2026-08-29 (`11ab84c`) and its text listed only Starting Five, Heatmap, Fan Favorites, Career
Path and Who Are Ya. The 2026-08-02 alignment plan (`docs/superpowers/plans/2026-08-02-game-spec-alignment.md`,
Tasks 6-7) migrated Starting Five, Heatmap, SuperDraft, Who Would Win and NbaGrid and never mentioned
Contexto. Contexto is not in the accepted-deviations table for results. Its later commits (`146b653`,
`234ca0c`, `cdcb251`, `40b1ef8`, `f0dbb78`) touched only ranking and multiplayer.
Decision: an omission, not a decision, and nothing enforced the rule (no eslint rule, test or QA item).
Remedy: Rule 7.3 replaces the named game list in 7b with a general rule (a game that reveals an
answer, solution or final board ends in place); `scripts/check-game-results.mjs` (`npm run check:games`,
called by `npm run lint`, so CI) fails a visible game whose `onGameEnd` lacks `{ inPlace: true }`
unless it has a written reason in `scripts/game-result-allowlist.json`; the reviewer and QA
checklists carry the same check. Contexto, Wordle and solo TicTacToe were fixed in the same change.

## 2026-10-03 — Who Would Win overlap/Skip/points/end-in-place: standard vs hard, sonnet vs opus engine
Context: Card spec lists 7 numbered steps naming files (standard by the rubric) but spans frontend renderer, GameUtils, backend log_session cap and multiplayer switchers, and is P0.
Decision: hard with needsDesignRound true (multi-area rule; owner asked for a Fable round), planModel fable, provisional engine opus (P0 non-trivial); risk low (per-game score ceiling only, no auth/throttle/protocol code changed; multiplayer work is UI-only switcher gating). Candidates weighed: standard/sonnet with brief-copied plan.
Consequences: planner finalizes engine per step; CSS/Skip row/backend cap can be sonnet, in-place result and points flow opus.

## 2026-10-03 — LeContexto in-place result + enforced end-in-place rule: standard vs hard, opus vs sonnet, design round or not
Context: P0 frontend card, Difficulty field `standard`, spec has four explicit parts with named files and
done-checks, but its own "Model routing" text asks for a Fable design round ("hard, multi-area").
Work: Contexto.tsx switches to the shared `EndSequence` + `ScorePanel` + `onGameEnd(score, { inPlace: true })`
pattern already used by Career Path / Who Are Ya / Starting Five; a plain-Node check script plus allowlist
JSON; doc and checklist edits; an audit of six visible games.
Weighed: (a) `hard` + Fable design round, as the spec text asks — rejected: the card's Difficulty field is
`standard` and wins, every step already names its file and acceptance check, the pattern exists in three
renderers, and the script is dependency-free; no protocol, security or data work. (b) `standard`, no design
round — chosen. Engine: `sonnet` (long-and-explicit) vs `opus`; the 09-29 override sends a non-trivial P0 to
`opus`, and the spec itself marks the Contexto result UX and answer-reveal judgment as `[opus]`.
Decision: `difficulty: standard`, `areas: frontend, ui, games`, `risk: low`, `engineModel: opus`,
`planModel: sonnet`, `needsDesignRound: false`. The planner tags script/allowlist/doc steps `[sonnet]` and the
Contexto UX and per-game audit judgment `[opus]`.
Consequences: if the audit finds a large violator (Wordle, TicTacToe), it is allowlisted with a follow-up note
as the card allows, not turned into a design round here.

## 2026-10-04 — Who Would Win points: clamp vs reject at the per-game cap, and where the constants live
Context: the card says "reject scores above 200 for who-would-win" in `log_session`, and "put both
points constants at the top of the renderer" while also asking for a unit test of the points function.
Design: `designs/2026-10-04-who-would-win-fix-the-overlap.md`.
Weighed: (a) a 4xx for a who-would-win score above 200 — rejected: `MiniGame.awardPoints` surfaces
`data.error` as an alert, so a real player who hits a client/server disagreement would see "Saving your
score failed!", and the global cap already clamps rather than rejects; (b) clamp to a per-game ceiling
(`PER_GAME_MAX_POINTS.get(game, MAX_SESSION_POINTS)`) — chosen: nothing above 200 is ever awarded, the
GameSession row still records the attempt, other games are untouched. Constants: (a) in the renderer
`.tsx` — rejected because the spec's unit test cannot import a framer/JSX module under
`node --experimental-strip-types`; (b) `src/utils/whoWouldWinPoints.ts` imported at the top of the
renderer — chosen. Tally missing or errored at scoring time counts as majority (20): a network fault
never costs the player points and the backend cap bounds abuse at the honest maximum.
Consequences: the engine reports both readings under `assumed` in the build report so the owner can
flip either; `PER_GAME_MAX_POINTS` is the place future per-game caps go.

## 2026-10-06 — Ban system: where the ban is enforced, how the relay verifies identity, and where the ban screen lives
Context: P1 hard card (risk high, auth + multiplayer + ui). Design: `designs/2026-10-06-ban-system-and-username.md`.
Weighed: (a) ban check as a DRF permission or middleware on each view — rejected: forgetting one view leaks
access; (b) a `JWTAuthentication` subclass raising `PermissionDenied` after simplejwt loads the user — chosen:
one gate, no extra query, 403 (not 401, which the frontend treats as "refresh me"). Refresh: a ban blacklists
every outstanding token, so the stock refresh path would answer 401 "blacklisted"; the serializer now decodes
the token (signature + expiry) first and answers 403 `account_banned` for a banned user. Login checks the ban
after the password so a stranger cannot probe ban status by email. Relay: (a) keep token-less `identify`
for old clients — rejected, it keeps the id-spoofing hole (AUTH-8); (b) require `{ user, token }`, verify
against Django `/api/me/` with a 60 s per-token cache, key the player by the server payload — chosen; the
relay is not deployed today, so nothing breaks. Ban screen: a full-viewport `BanNotice` rendered under
`ModalHost` rather than a modal — a deliberate UI-8 exception, because the Appeal button must open the
existing feedback modal on top of it and the state is not dismissible. Appeal: a feedback row with
`game="appeal"`, a `[Appeal #ID]` prefix and a fixed neutral rating — no Feedback schema change.
Consequences: owner defaults 1-8 from the card ship as named constants/settings for review; the engine
reports the measured corpus numbers and the fixed appeal rating under `assumed`; the photo card plugs into
`strikes.record_strike(user, "photo", ...)` and `ban_reason="photo"` without touching the gate.

## 2026-10-06 — Ban system and username moderation: 3 strikes, plain code, token-verified relay
Context: card "Ban system and username moderation" (design `docs/team/designs/2026-10-06-ban-system-and-username.md`).
Offensive names must be blocked without blocking real NBA names, repeat offenders banned, with no AI, LLM
or external API. The relay trusted the client's `identify` payload, so anyone could claim any id.
Decision: owner defaults, each a named constant or data file the owner can change: (1) severe tier
(slurs, explicit sexual terms, f-word family; `users/moderation_data/severe.json`) strikes on a name
change, mild/reserved reject without a strike; (2) the strike message says "(n of 3)"; (3) the ban
screen's Appeal opens the existing feedback modal (`game="appeal"`, no personal email in the product);
(4) banned accounts are hidden, never deleted, so an unban restores everything; (5) strikes never
expire; (6) events store tier and reason codes only, no text or raw IP; (7) uncertain photo band is
logged for review (photo card); (8) Romanian severe terms are a short hand-written list marked
`needs-native-review`. Matching is run-aware (no collapse-then-compare, so "Niger" never matches the
slur) with a per-term `except` list for Scunthorpe words; the player allowlist cancels mild hits only.
Bans are `banned_at` + `BanAwareJWTAuthentication` + 403 `account_banned` (never 401). The relay now
requires the access token and verifies it against `/api/me/`; token-less clients are refused (the relay
is not deployed today, so nothing breaks in production). `BanNotice` is a page-level blocking state,
not a dismissible overlay, so it is a deliberate UI-8 exception (it must sit under the appeal modal).
Consequences: AUTH-3/AUTH-8/MP-1 rewritten, AUTH-13 added. Canonical-email and per-IP signup locks are
weak anti-evasion (a new address or network defeats them) and are not a security boundary. Photo
moderation plugs into `users.strikes.record_strike(user, "photo")` next.

## 2026-10-06 — Log in / Sign up modal smooth transitions: standard vs hard, design round or not
Context: P1 frontend card, Difficulty field `standard`; spec describes an `idle | submitting | error | success` state machine but every target behavior (A-E) is exact, names files and tokens, and its own "Model routing" text asks for a Fable design round ("Hard").
Weighed: (a) `hard` + Fable design round as the spec text asks — rejected: the Difficulty field wins, one area (frontend/ui, `LogInSignUp.tsx`, `Modal.tsx`/`Modal.css`, `Alerts.tsx` call sites), no protocol/security/data work, token handling explicitly untouched, shared motion tokens/variants already exist; (b) `standard`, no design round — chosen (same call as the 2026-10-03 LeContexto card). Engine: `opus` because motion is always opus; planner tags Alerts clean-up steps `[sonnet]`. Risk `low`: presentation and result-handling UI only, no token/auth logic modified.
Consequences: if the single-height-animation mechanism proves unreliable on the bottom sheet, the fix loop escalates rather than reopening this call.

## 2026-10-07 — Motion audit: UI-22 as a new rule, and which missing findings ship now
Context: P2 hard card "Motion audit: every text and screen change smooth" (design
`designs/2026-10-07-motion-audit-every-text-and.md`, which is also the card's audit table). The four
prerequisite motion cards are on dev; every "already-known candidate" in the card is verified fixed by them.
Weighed (rule): (a) widen UI-21's text to cover screens and conditional blocks — rejected: UI-21 is cited by
`SwapText.tsx` and the Friends card as the text rule, and rewriting it would blur a rule that already has
❌/✅ examples; (b) add UI-22 "every visible screen or conditional-block change enters and exits through the
shared motion system; instant feedback is exempt" — chosen; UI-20/21 ids and text stay stable.
Weighed (scope): 16 `missing` findings, ~15 minutes of opus build. (a) fix all 16 — rejected: three are inline
error lines (GuessMvps, FriendsPanel, FriendPlay) that deserve one consistent `errorIn` treatment, not three
rushed wrappers, and the WhoAreYa hard-mode photo toggle is at the tail of the impact order; (b) fix 12 missing
+ 1 one-line minor, ordered by impact with `GameFrame.Score` → `AnimatedNumber` first (one change covers every
renderer's live score), defer 4 with written reasons — chosen. WhoWouldWin's summary frame was downgraded from
major to minor: its board already has an entrance, and a true cross-fade needs one `GameFrame` with a keyed
Board (RULE 0 forbids a motion wrapper around the frame), a refactor beyond this card.
Consequences: literal durations/easings in shipped shells (Stage, EndSequence, Modal, GameTile, UserProfile, the
three local multiplayer `swap` objects) are listed as minor and left for a token sweep; retuning them is an
owner feel decision. The planner ran the six area reviews from the motion-reviewer checklist itself because the
`Agent` tool was not available in the planning session; the review-gate motion-reviewer pass is the independent check.

## 2026-10-07 — Photo moderation: separate ONNX service, fail-closed, model fetched at deploy, synthetic benign set
Context: P2 hard card "Photo moderation with a small open-source classifier" (design
`designs/2026-10-07-photo-moderation-with-a-small.md`). The orchestrator reported the ban-card precondition as unmet;
`origin/dev` has `users/strikes.py`, `scan_existing_users` and `ModerationEvent` (kind `photo`), so the full
integration ships. The sandbox proxy denies huggingface.co and every image host (PyPI and GitHub are reachable).
Weighed (where the classifier runs): (a) onnxruntime inside the main Django function — rejected: +40 MB on the bundle
the cold-start card is slimming; (b) a separate Vercel Python project called server-to-server with a shared secret —
chosen; the main `requirements.txt` is untouched, so the bundle cannot move.
Weighed (model): `OwenElliott/image-safety-classifier-xs` (MIT, 13 MB ONNX, NSFW/NSFL/SFW) — chosen; NudeNet v3 rejected
on its MIT/AGPL license conflict; `Marqo/nsfw-image-detection-384` kept as an env-only second-opinion hook, not loaded.
Weighed (model file): (a) commit the `.onnx` — impossible here and 13 MB of binary in git; (b) the deploy workflow
fetches it from Hugging Face and verifies it against a committed SHA-256, shipped as `UNPINNED` so the first run prints
the hash and fails until the owner commits it — chosen; the service also refuses an unpinned or mismatched file.
Weighed (outage): fail open would let anything through while the service is down — rejected; 503
`moderation_unavailable` with nothing saved, and a skip only when `MODERATION_REQUIRED` is false (local sqlite) and
no URL is set, with a warning — chosen. Thresholds 0.85 block / 0.50 review are env-tunable placeholders until the
owner's private recall check. The uncertain band is `ModerationEvent(kind="photo", tier="mild", reason="uncertain")`
rather than a new tier choice, so no choices migration on a risk-high model. The third photo strike bans with
`ban_reason="photo"` (AUTH-13's documented code), a one-line change in `record_strike`.
Weighed (benign eval set): (a) ~60 downloaded licensed photos — not fetchable from this sandbox; (b) a seeded,
Pillow-generated set (skin-tone swatches, beach/sports/drawing/selfie/group compositions) committed as CC0 — chosen,
and labelled as a gross-failure check, not accuracy: real-photo false-positive and NSFW recall numbers are an owner
step with the same harness on a gitignored folder.
Consequences: deploy needs owner steps (pin checksum, create the Hobby project, secrets, env on both projects);
latency, bundle size and false-block numbers are produced by the workflow's eval step and recorded after its first run.

## 2026-10-08 — GAME_DESIGN_CONSTRAINTS cleanup: which ids may change, what leaves the rulebook, what the id checker ignores
Context: P2 hard docs card "Clean up GAME_DESIGN_CONSTRAINTS.md" (design
`designs/2026-10-08-clean-up-game-design.md`). 958 lines, three stated values for one padding, RULE 4.1
still pointing at a deleted `CONTENT_STAGE_GAMES` list, and rules 7.0–7.3 nested as `####` headings that
`scripts/team/lib/rules.mjs` never extracts, so briefs never quoted the end-of-game rules the reviewer cites most.
Weighed (ids): (a) keep every id and heading level exactly — rejected: `4.2.1` is unparseable by the brief
generator and `7a`/`7b` are sections, not rules, so neither can be quoted or checked; (b) rename only what the
tooling cannot read — chosen: `4.2.1 → 4.5` (zero references outside the doc), `7a → RULE 7.4`, `7b → RULE 7.3`,
every other id stable; unnumbered rules (tokens, idle, loading, Close game, progress bar, feedback copy, shared
components, scoring) get ids so the code reviewer can cite them. The 8 renderer/CSS comments and
`code-reviewer.md` that say `7b` are updated in the same commit and the checker rejects the retired forms.
Weighed (shell-owned specs): (a) shorten the idle/CourtLoader/GameResult/ScorePanel pixel tables — rejected: a
game author cannot act on them without editing the shell, and they drift the moment the component changes;
(b) delete them and state "shell-owned, never rebuild or restyle" plus the owning file — chosen; values a game
must choose (2000 ms loading hold, 1.5 s loader beat, 1800 ms reveal dwell, 260/300 ms stagger, 22 px slot)
survive in one constants table. Incident history (8 root gaps, 11-of-18 at 854×694, Guess MVP 82 px, Starting
Five 427 px / 480 ms) is recorded by the implementation in a DECISIONS entry, not the rulebook. The §9
"always-visible SessionTimer" rule is dropped: no single-player game renders it and the doc said so itself;
"time never adds points" stays.
Weighed (checker scope): (a) scan every tracked file — rejected: dated design docs, DECISIONS and RETRO describe
the document as it was and must keep `7b`; (b) scan live docs, agent/skill files, `src/` and `scripts/`, exclude
`docs/team/designs/`, `DECISIONS.md`, `RETRO.md`, `docs/superpowers/` — chosen, with the exclusion list and reason
at the top of the script. `backend/` is not scanned (its only ids are AUTH references; a follow-up if wanted).
Consequences: briefs will start quoting 7.0–7.4 and the new ids; `npm run lint` (and so CI) fails on a dangling
rule reference; the 60 % length target is expected to hold because the deleted specs are ~230 lines.

## 2026-10-08 — GAME_DESIGN_CONSTRAINTS rewrite: history leaves the rulebook, SessionTimer rule dropped
Context: the rewrite of `docs/GAME_DESIGN_CONSTRAINTS.md` (958 → 504 lines; findings and the full
old → new mapping in `designs/2026-10-03-game-constraints-review.md`) keeps one "why" line per rule. The
incidents that justified the rules are recorded here instead, so the rulebook stays short and the evidence
is not lost:
- RULE 0: before `<GameFrame>`, prose-described roots produced 8 different root gaps (20 / 16.2 / 14.4 / 14 /
  13.5 / 12.6 / 12 / 11.7 px) and 7 different widths (430–720 px, plus one game with none) across 18 games,
  all passing static checks. Every game passed at 1100×900 while 11 of 18 were broken at 854×694 (four
  rendering outside the shell border), because `--stage-max` shrinks with viewport height — hence the three
  viewports in `ui:audit`.
- RULE 1.0: NBA Grid's status label sat at offset 0 (flush to the shell border) because `.playing-wrap` was
  sized against `--stage-max` instead of `--stage-avail`.
- RULE 1.2: Starting Five once rendered its Close game link at 946 px while the shell ended at 824 px; the
  per-game `.stage-inner:has(.s5-wrap)` opt-out was later superseded by the general content-game uncap in `ui.css`.
- RULE 4.1: Starting Five and Wordle were left out of the old `CONTENT_STAGE_GAMES` list and got ~170 px of
  dead space above Close game; the list was deleted in favour of `<GameFrame fill>` + `:has()`.
- RULE 4.2b: Guess the MVP sat at 82 px top/bottom while Name the Club sat at 28.6 px (the stage padding at
  that viewport) — the stage's `min-height` floor was split around the shorter game.
- RULE 4.3: Starting Five's `auto-fit` card grid reflowed to an unplanned 2×3 at 390 px, 427 px past the
  viewport; explicit counts (5, then 2 at ≤ 620 px) fixed it, and cells ended larger on mobile (~157 px vs ~133 px).
- RULE 6.1: Series Winner's original feedback was a reserved 20 px in-flow row at the bottom of the round
  body; it grew the card by the row plus the column gap and put the message in a different place per game.
- RULE 6.3: the "out of lives" popup was first fixed in Career Path only; Who Are Ya, Connections, Wordle and
  Pack Five kept announcing the loss until the 2026-10-07 sweep.
- RULE 7.2: Starting Five's 480 ms stagger step made a full miss take 4.5 s; at 260 ms it is 2.1 s.
- Imposter lost its progress bar's `[data-low]` red state when it moved to the shared `ProgressBar`;
  `.imp-clock[data-low]` still signals low time. (Was a deviations row; it is a changelog line, not a deviation.)
Decision (SessionTimer): the old §9 rule "always-visible `SessionTimer`" is dropped. No single-player game
renders it (only `OnlineMatch` does) and the old document listed that as a known open item. "Time is the
multiplayer tiebreak only and never adds points" stays as RULE 9.1. Reintroducing a visible timer is a
product decision for its own card.
Decision (rule count): the design's "29 rules" was a miscount of its own 28-row table; the rulebook has 28
ids and no rule was invented to reach 29.

## 2026-10-16 — Centre line, input-row centring, feedback slot on in-place end, label only on win
Context: the owner found four layout defects. The end score line sat ~1 digit right of centre
(`ScoreLine` reserved the width of the `/N` cap, not of the number it counts to); the input field sat 46-70 px
left of centre because the row centred field plus button as one block; Fan Favorites' `Board cleared! +300`
popup (1500 ms) painted over Play again / Close game for 27 frames after the in-place end (700 ms); and
Contexto/Heatmap passed `Gave up` / `Board done` as score labels.
Decision: (1) RULE 4.7, one centre line judged by visible content: `ScoreLine` reserves `score`'s digit width, so
the line is stable during the count and centred when it lands. (2) RULE 4.8: `GameFrame.InputRow` renders the
first child as the field and the rest as actions in a 3-column grid; the side columns both equal the actions'
measured width (`--gf-side`, ResizeObserver, no re-render), so the field is on the centre line and the button
hangs beside it. Below a 460 px row (container query) the button collapses to a 44 px icon whose text stays as
the accessible name, because a mirrored text button would leave a ~106 px field on a phone. One submit button
per row: Heatmap's Give up moved to its own line like Contexto's. (3) RULE 6.4: the shell hides
`.feedback-slot` (0.15 s fade) when `endedInPlace`; fixing it per game would leave every in-place game exposed.
(4) `ScoreLine` renders `label` only when `won`; the two loss labels were removed from the callers.
Consequences: a row with more than one action (TicTacToe's online duel: Steal + Claim) keeps the old
field-then-actions flow, since mirroring both would crush the field; it is the one known exception to RULE 4.8.
Alternatives rejected: centring by a negative margin on the button (breaks when the button label swaps) and
shortening Fan Favorites' popup timer (leaves the race in place for every other game).

## 2026-10-16 — Name the NBA Club logo "glitch": framer-motion end-of-fade flash
Context: the owner saw the logo flicker when the answer revealed and when a round's logo loaded. A CDP
screencast of the compositor (the only proof of a *painted* frame; a rAF + `getComputedStyle` probe can read
the same revert without it ever being painted) showed one frame at the end of every WAAPI opacity fade
reverted to its start value: the scrambled logo popped back at the end of the 0.6 s reveal, the loaded logo
blinked off after fading in, the Stage cross-fade did the same. framer-motion 12.23.24 cancelled the WAAPI
animation in `onfinish` before the final style was written; its 12.34.5 changelog: "Ensure final WAAPI styles
are always committed synchronously to prevent flash of incorrect styles".
Decision: framer-motion ≥ 12.34.5 (upgraded to 12.43.0; no breaking changes in the 12.x minors). Not a
per-component workaround (CSS transitions or JS easing to dodge WAAPI): the flash was app-wide. Also in
`NameLogo.tsx`: the logo loader tracks the puzzle `<img>` itself (keyed by src, a stable ref reads `complete`
on mount) instead of resetting on `currentIndex`, which switched the spinner on over the previous logo while it
was still fading out under `AnimatePresence mode="wait"`.
Consequences: a flicker report is first screencast-captured (frame differs from both neighbours while they
match each other), then traced to the animation layer before any renderer is touched; the dependency floor
is the `^12.43.0` range in package.json.

## 2026-10-16 — Teen masking: the relay drops the permanent id for masked strangers, viewer-relative
Context: P0 ui-check card `ui-check-masked-stranger` (design `designs/2026-10-16-ui-check-masked-stranger.md`).
`publicUser()` masked name and photo for 13-15 / unknown-age accounts in random 1v1 rooms but still sent `id`,
and `rankRoom`/`snapshotFor` plus seven presence/proposal emits re-sent the raw uid; the VS intro and results
cards printed `#ID` under "Player", which is exactly how a stranger finds and friend-requests a masked teen
(`search_users` is exact-id for teens).
Weighed (where to fix): (a) client only — hide the chip when the name is "Player" — rejected: the id still
travels in the socket payload (DevTools), and "Player" is a legal username; (b) relay sends `masked: true` and
keeps `id` for keys, client hides — rejected for the same payload reason; (c) relay sends `id: null` plus
`masked: true` for a masked stranger, keeps the uid internally (`rankRoom` rows carry `uid`, `standingsFor`
builds wire rows), client guards on `masked` — chosen. Safe because masked players exist only in random rooms,
which are strictly 1v1, so the client's `username` fallback key cannot collide.
Weighed (masking yourself): viewer-agnostic `publicUser(user)` would null a teen's own standings row and break
`rowOf(user)` (own time, "YOU"); chosen `publicUser(user, viewerUid)` — never masked from yourself.
Consequences: the frontend's `masked` guard is inert against the un-deployed production relay (Railway deploys
are the owner's), so the production finding closes only when the relay ships; friend lobbies are untouched;
turn-game `turnState` (`ownerUid`, `clues[].uid`) still carries raw uids in 1v1 — a follow-up card.

## 2026-10-16 — Classify: ui-check home CLS card (legal notice) goes to opus, not sonnet
Context: card `ui-check-home-layout-shifts` (CLS 0.135 on `/`, LegalChangeNotice mounts post-hydration above the hero).
It is a small, one-area, spec-detailed fix (`standard`, risk low), which on size alone is sonnet.
Weighed: (a) sonnet, as a bounded "wrap in AutoHeight / reserve height" step list; (b) opus under the
motion override, because the notice enters through a framer-motion height variant (`nameNoteSlot`) and the
acceptance is a measured CLS budget, so how and when it enters (reserve space vs. overlay vs. SSR) is a
timing/feel judgment, and AutoHeight itself animates height, which would still register as shift.
Decision: opus (b), effort high; difficulty stays standard, no design round.
Consequences: if a similar CLS card turns out to be a pure reserved-height CSS change with no animation touched, sonnet is enough.
Build outcome: the notice became a fixed bottom banner (no height animation); on phones (<=640px) it spans the width above the feedback FAB and keeps a 9em (six-line) scroll cap on the text, so the full legal copy is reachable without the banner filling a short screen; the cost is that at 375px it overlaps the lower hero CTA row until dismissed.

## 2026-10-16 — Design: `log_session` credits only visible games; unknown ids get 0 at 200; no play id yet
Context: card `logic-check-log-session` (design `designs/2026-10-16-logic-check-log-session.md`). An unknown `game` id
was clamped to `awarding.DEFAULT_MAX_POINTS` (300 on this base; the finding still cites the retired `MAX_SESSION_POINTS = 1000`)
and credited, and a finished play can be re-POSTed up to the 60/h `score-submit` throttle.
Weighed (unknown id): (a) 400 refusal — rejected: the card's acceptance assertion fixes `status 200, awarded == 0`, and
400 would add a second client code path for a state only a forged client reaches; (b) 200 with the existing zero receipt
and a logged `GameSession` row with `score=0` — chosen. The row keeps the audit trail; `score=0` keeps it out of
`award()`'s `earned_today` sum and first-game-bonus check for the player's later honest plays.
Weighed (which ids count): (a) `awarding.GAME_MAX_POINTS` keys only — would credit the seven `HIDDEN_GAMES` nothing routes;
(b) `trivia.games._GAME_MODULES` — omits the six classic games served from `views.py`; (c) `frozenset(GAME_MAX_POINTS) -
HIDDEN_GAMES`, defined in `views.py` next to `log_session` (both names already imported there) — chosen; it matches the
finding's "visible game" wording, the client's `visibleGames`, and the `get_manifest`/`get_pool` filter.
Weighed (replay / one-time play id): deferred to a follow-up card. It is a client+server protocol change (round GETs mint a
token, `MiniGame.tsx` sends it, the relay for `match`), and today's bounds (60/h, per-game ceilings <= 500, daily soft cap
1,500/1,500/10%, Wordle once a day) cap a replaying account to roughly 2,250 points + a 10% tail per day; the unbounded
path was the forged id, which this card closes. `multiplayer_result` keeps the default clamp (relay-authenticated; second follow-up).
Consequences: `awarding.py` is untouched, so `cap_for("not-a-game")` still returns the default for the relay path; un-hiding a
game only needs the `HIDDEN_GAMES`/`hidden: true` edits it already needs. Engine sonnet: every step has a done-check.
## 2026-10-16 — Classify: logic-check sign-up password fixes (risk high) stay on sonnet
Context: card `logic-check-sign-up-answers` (non-string password 500 -> 400; pass `user=` to `validate_password`). Both edits are in
`signup_view` (`backend/users/views.py`), auth production code, so `risk: high`; the spec names exact lines and the fix for each.
Weighed: (a) opus, via the "risk: high goes to opus" override; (b) sonnet, since the override's own wording keeps simple tasks
on sonnet and this is two explicit, bounded edits with executable acceptance assertions.
Decision: sonnet (b), effort high; difficulty standard, no design round (a validation bug, not a breach); risk high so the
review stage still goes to fable.
Consequences: if the fix grows beyond the two edits (e.g. touching throttles or token issuance), re-classify as security.

## 2026-10-16 — Classify: logic-check log-session point inflation goes to a design round (security, risk high)
Context: card `logic-check-log-session` (`log_session` credits an unknown game id up to 1000 points; a finished play can be replayed
60/h). The acceptance is narrow (unknown game id -> awarded 0 or 400), which on size alone is a standard sonnet fix.
Weighed: (a) standard, no design round, sonnet; (b) security -> `needsDesignRound: true`, `risk: high`, planModel fable, engine opus.
The card is explicitly "owner decision first" (refuse vs credit 0, and whether a play gets a one-time id the server checks, which is
a new client/server protocol), and it touches the AUTH-6 single points writer and the `score-submit` throttle surface; point
inflation by a forged client is abuse, which the rubric makes security work regardless of file count.
Decision: (b). Difficulty standard, areas backend only (the one-time play id, if chosen, may add frontend: the design round re-counts).
Consequences: the design round should resolve the owner question with the smallest option (unknown game -> 400/0 against the real game
id set, keep known games credited exactly their capped score) and park or split the play-id replay guard if it needs an owner call.
## 2026-10-04 — Remove 'Found n/m' counts from result screens: trivial/haiku vs standard/sonnet vs standard/opus
Context: P0 frontend card, Difficulty `standard`, spec names exact files/lines (FanFavorites.tsx:308, Rule 7.1 doc edit) and says "Engine: sonnet". Work is one label removal plus a grep sweep of renderer result states, a layout check (no gap, no height jump, Rule 6.2) and a doc wording change.
Weighed: (a) `trivial`/haiku — rejected: removing a visible UI element changes layout and needs a visual check, and the sweep is judgment over several renderers. (b) `standard`/sonnet as the spec asks — defensible (long-and-explicit, tiny change). (c) `standard`/opus — chosen: the 09-29 override sends a non-trivial P0 to opus, same as the LeContexto card.
Decision: `difficulty: standard`, `areas: frontend, ui, games`, `risk: low`, `engineModel: opus`, `planModel: sonnet`, `needsDesignRound: false`.
Consequences: the planner should tag the Fan Favorites removal, doc edit and screenshots `[sonnet]` and keep `[opus]` only for the cross-renderer sweep and the layout-gap judgment. WhoWouldWin is out of scope (separate card).

## 2026-10-04 — Friends tab text swap (SwapText adoption + polish): risk low vs high, standard vs hard, opus vs sonnet
Context: P1 frontend card, Difficulty `standard`, spec has numbered steps naming files across FriendsPanel, FriendPlay, FeedbackTab, OnlineMatch, Leaderboard, SwapText, motion tokens and a UI-20 doc note. Core work is motion (SwapText adoption, timing, reserveWidth).
Weighed: (a) `risk: high` because FriendsPanel.tsx is friends/blocking UI — rejected: the change modifies only presentational text rendering (labels, loading/empty states), not friends/blocking logic, backend, auth or throttles. (b) `hard` + design round because the spec spans six components — rejected: one area (frontend/ui), an existing shared component, and explicit steps; no protocol/security/data work. (c) engine `sonnet` — rejected: motion is always opus.
Decision: `difficulty: standard`, `areas: frontend, ui`, `risk: low`, `engineModel: opus`, `planModel: sonnet`, `needsDesignRound: false`.
Consequences: planner tags the doc note, token addition and mechanical per-site swaps `[sonnet]` and SwapText polish, merged Friends loading state and reduced-motion/no-height-jump judgment `[opus]`. If the merged loading state turns out to touch more than FriendsPanel (e.g. useFriends), the fix loop escalates.

## 2026-10-27 — Design: dependency patch ships to `dev` as one card, floors not a lock, `@lhci/cli` kept
Context: P0 card `patch-vulnerable-dependencies` (design `designs/2026-10-27-patch-vulnerable-dependencies.md`). The
spec left five owner questions unanswered; the owner moved the card to To Do, so the planner decided them under the
pipeline's standing rules.
Weighed (shipping path): (a) a one-off security hotfix from `main` (frontend + backend into main, back-merge to dev) —
rejected: the checker-findings exception does not cover it and the pipeline never ships to main on its own; (b) `dev`,
then the owner's explicit promote — chosen. The dev window doubles as the mixed-version test (new client against the
production relay and backend).
Weighed (bundle vs split backend): (a) frontend first, Django/DRF/Pillow a day later — rejected: two promotions for one
P0, and the DRF DoS and Pillow decoder bugs are the reachable ones; (b) all three services in one card, one commit per
part so each can be reverted alone — chosen, gated by `makemigrations --check` + an identical `showmigrations --plan`
before any push (dev and prod share the DB).
Weighed (Python pinning): (a) security floors only — chosen, it is the ticket's proposal and keeps future bumps cheap;
(b) a hashed full lock (`uv pip compile`) — deferred to the owner: it changes how every future dependency bump is made
and `uv` is not on the cloud box.
Weighed (`@lhci/cli`): dropping a tool is the owner's call; kept, with its 13 dev-only high findings recorded in the
design and the ship comment. The optional root `npm audit fix` pass is skipped (browserslist/caniuse bumps can change
autoprefixer output; the card is surgical).
Consequences: lockfiles are written by npm 10 only (CI parity); the moderation redeploy, the relay dispatch after
promotion, the production migrate log and the Supabase PG ≥ 14 check are owner actions listed in the design §7; the
`sweetalert2` jump (11.6.13 → 11.26.25) is proven by gate 2's Swal flow, with `^11.6.14` as the recorded fallback pin.

## 2026-10-27 — Design: refresh-cookie card ships Phase 1 backend only; CSP report endpoint and throttle raise deferred
Context: P1 hard card `move-the-refresh-token-into-a` (design `designs/2026-10-27-move-the-refresh-token-into-a.md`). The
spec is a five-phase programme whose owner questions are unanswered; Phase 0 is the owner's dashboard work and the card
has a 45-minute budget on one opus engine.
Weighed (scope): (a) Phase 1 + the frontend switch in one card — rejected: Phase 2 needs the `api.swishquest.com` and
`dev.swishquest.com` domains (Phase 0, owner) and three owner answers, and the spec itself wants ≥ 1 day between the two
promotions; (b) Phase 1 backend only, frontend and relay untouched — chosen: the spec says each phase ships alone, the
legacy `/api/token/refresh/` path keeps LC-AUTH-01..08 green, and the Django test module is the proof.
Weighed (CSP report endpoint inside Phase 1): (a) build it — rejected: a model + migration (AUTH-11 risk surface), a
custom parser, retention and an admin list with no producer until the Phase 2 Report-Only header exists, and it does not
fit the remaining budget; (b) a named follow-up card "CSP report endpoint (Phase 1.5)" — chosen.
Weighed (`auth-refresh` 60 → 120/h now): rejected for this card; it exists for per-tab refreshes that only the Phase 2
client makes, and LC-AUTH-06 pins `60/hour` (`scripts/logic-check/specs/api/auth.spec.mjs:139`), so raising it alone would
fail a checker. Phase 2 raises it with the check.
Weighed (`logout-all` CSRF check): the spec lists the Origin/`X-SQ-Session` rule for the two cookie endpoints; `logout-all`
is Bearer-only (not ambient), so it skips the check and only clears the cookie — chosen; noted in the design.
Decided under the spec's recommended defaults (owner questions unanswered): `SameSite=Strict`; the report endpoint will be
own-Django, not Sentry. The Vercel-plan question (money) stays with the owner.
Consequences: production behaviour is unchanged after this card (no client sends `X-SQ-Session` yet); follow-up cards are
listed in the design §7; gate 2 is one route smoke because the diff is backend-only.

## 2026-10-27 — Classify: replace real NBA team logos with badges (card replace-every-remaining-real)
Context: P1 frontend card, spec already carries a full design (API, colours, abbreviation table, per-placement swaps, guards, legal text, rollout). Touches ~15 src files, ui-check tooling, docs/legal, `package.json` (protected path) and a one-line `TERMS_VERSION` bump in `backend/users/consent.py`.
Weighed: (a) hard + design round (multi-area: frontend/ui/games/ci tooling/one backend constant) with fable plan; (b) standard, no design round, copy the spec's steps as the plan. Also sonnet vs opus: risk rubric makes `package.json` a protected path (risk high -> opus), versus a spec that leaves nothing to invent (sonnet).
Decision: (b) standard, needsDesignRound false, areas frontend/ui/games (the backend change is a version string kept equal to `legal.ts` by `check:legal`, no logic); risk high because of package.json + consent version; engine opus per the important+complex rule, planModel sonnet.
Consequences: if the engine stalls on the colour/contrast tuning or the ui-check detector, escalate to a design round on replan. Hidden-Heatmap and historical-abbreviation questions are the owner's; the engine takes the stated defaults.

## 2026-10-27 — No real team logos; badges + names; data keeps URLs (card replace-every-remaining-real)
Context: AdSense/IP review rates NBA logos the largest exposure (docs/legal/OPEN_ITEMS.md D.1), and every `cdn.nba.com/logos` request sent the visitor's IP to the NBA. The owner already approved "the name in its team's colours" for Name the NBA Club.
Weighed: (a) self-host the logos (still the NBA's trademark); (b) a generated crest for every team (loses identity); (c) a team-colour badge with the abbreviation (`TeamBadge`, `teamBadge.ts`, `TEAM_ABBR`) where the name is shown next to it, and the nickname in its colours (`TeamNameGradient`, new `hex` surface) where the name is the content (Heatmap hex).
Decision: (c). No `<img>` and no network request for a team anywhere; `logoForId`, `currentLogoUrl` and the image `TeamCrest` are deleted (`BasketballCrest` kept). Badge text >= 4.5:1 on the fill and ring >= 3:1 on its surface, both themes, computed in `teamBadge.ts`. Each badge takes the exact box of the crest it replaces; the abbreviation cross-fades opacity-only inside its fixed box (Rule 5.1). The data, backend and relay keep the `*_logo` URLs (the UI ignores them; types made optional); stripping them is a separate backend/pipeline ticket. Spec defaults taken for every open question (franchise colours for historical teams, badge only, nickname in the hex, nothing about logos in Terms §9, version bump `2026-10-27.1` without a 14-day notice). The Name the NBA Club scrambled puzzle stays.
Consequences: `npm run check:no-nba-logos` (in `lint`) and `npm run test:team-badge` guard it. The Series Winner tile keeps its 54px/14px span and drop shadow; the badge fills it (the `SwapText` moved inside `TeamBadge`, so only the abbreviation swaps). Historical abbreviations in `TEAM_ABBR` are unverified per row: owner review.

## 2026-10-29 — Classify: Terms of Service for an ad-funded site (card terms-of-service-for-an-ad)
Context: P2 fullstack card; owner answered every open question (2026-10-27), the spec carries draft text for each Terms section, and the acceptance list is explicit. The work is Terms copy in `src/app/terms/page.tsx`, a version bump (`legal.ts` + `TERMS_VERSION` in `backend/users/consent.py`), optional empty operator fields and docs under `docs/legal/`. No banner, no re-consent.
Weighed: (a) standard / risk low / sonnet; (b) standard / risk high / opus because `consent.py` is sign-up (auth-adjacent) production code, as the 2026-10-27 badge card was rated (that card also touched `package.json`, a protected path).
Decision: (a). The backend diff is one version string kept equal to `legal.ts` by `check:legal`, no logic branch, and sign-up behaviour is untouched (ConsentFields/consent.ts/check_consent/stamp_consent stay unchanged). Not a design round: a single-concern text change with numbered, file-named steps.
Consequences: if the engine ends up touching anything beyond the constant in `consent.py`, escalate the risk to high on replan.

## 2026-11-01 — Classify: ui-check regression cluster, online Tic-Tac-Toe (card ui-check-regression-online)
Context: P1 frontend check card, Target main, 4 findings (duel banner cut by MATCH_RESULT, 1.4 px stage flicker at phone-360, notice covering turn label/clock, 18 px Exit link). Three are CSS/placement fixes; UIC-001 defers the MATCH_RESULT dispatch in `MultiplayerContext.tsx` by ~1800 ms with a timer cancelled on leave/opponentLeft/matchRestart, and must make the mover see the banner too.
Weighed: (a) sonnet, the findings are the plan and every item has a file and acceptance check; (b) opus, because UIC-001 changes when a held banner plays versus when the state machine advances (timing/sequencing, stale-timer races) and UIC-003 needs a measured diagnosis of which box moves.
Decision: (b) standard, risk low (client-side handler only, relay and protocol untouched; if the engine ends up editing `multiplayer_server/`, escalate to high), engine opus/high, no plan, no design round.
Consequences: a fix round on sonnet is acceptable for the CSS-only findings (003, 006, 007) if QA fails only on them.

## 2026-11-02 — Classify: ui-check regression, online Tic-Tac-Toe banner + 3 UI fixes (card ui-check-regression-online)
Context: check card (Target main), 4 bundled findings: deferred MATCH_RESULT so the 1800 ms banner plays (client-side `MultiplayerContext.tsx` timer, no relay or protocol change), a 1.4 px stage flicker at phone-360, a notice placement, a tap-target CSS fix.
Weighed: engineModel sonnet (findings carry files, steps and acceptance) vs opus (the deferred-result timer with cancel on leave/opponentLeft/matchRestart is subtle multiplayer timing); risk low (client only) vs high (multiplayer).
Decision: sonnet, risk low, frontend only. The change adds a timer in the client handler and does not touch the socket protocol or the relay.
Consequences: if the fix loop shows stale-result races, escalate to opus on the next round.

## 2026-11-02 — Classify: ui-check footer shifts (CLS) on phones when the room closes or the host exits (card ui-check-footer-shifts-cls-0)
Context: check card (Target main), one finding (UIC-20261101-0226-005): the page gets hundreds of px shorter when the lobby/playing card collapses to idle on phones, so the footer moves (CLS 0.13-0.21, budget 0.1). Files: `MiniGame.tsx` (aside stacked under the stage), `MultiplayerPanel.tsx` (AutoHeight card). Fix options in the finding: a stable min-height on the page/grid, or aligning the stage and aside glides in one 0.3 s window.
Weighed: engineModel sonnet (first option is a CSS min-height with a measured acceptance check, UI-23) vs opus (second option changes when/how two glides animate, which the motion override sends to opus).
Decision: sonnet, standard, risk low, frontend only. The primary fix is layout (min-height), not authoring or retiming an animation; the timing option is only the fallback.
Consequences: if the engine has to retime the AutoHeight glides, or a fix round still shows CLS above 0.1, escalate to opus on the next round.

## 2026-11-02 — Classify: ui-check regression, log-in success hold (card ui-check-regression-after-a)
Context: check card (Target main), one finding (UIC-20261101-0226-002): the page behind the auth modal is usable 480 ms after the Welcome back pane on phone-390 (budget 400 ms); the hold constants and the finish() timer in `LogInSignUp.tsx` delay onClose. It regressed once already after commit 5e0538a.
Weighed: engineModel sonnet (one file, two constants, explicit acceptance check AC-BLOCK-03) vs opus (the motion/timing override: changing a hold, the exit and when the modal closes is sequencing judgment, and the earlier fix did not hold).
Decision: opus/high, standard, risk low (UI timing only; login/session logic and the auth API are untouched), frontend + ui, no plan, no design round.
Consequences: if the engine ends up changing the auth flow itself (not just timers/constants), escalate risk to high on replan.

## 2026-12-07 — Owner review agent, holds and automatic promotion; one quiet Slack channel
Context: the owner asked for an agent that reviews finished cards as he would, sends approved work to
production, sends rejected work back up to three times, and puts only what it cannot clear in Slack; for
Slack to be one channel with nothing he does not have to act on; and for one report a day at 17:30.
Decision: an owner agent (`stefan`, Opus) gives a verdict; a script (`scripts/team/owner-gate.mjs`)
decides ship, fix or hold from it, with a list of owner-only surfaces by path. Approved commits are
stamped `Owner-Review: agent <patch id>` by the script (the id ties the approval to that diff; a copied
or hand-written trailer clears nothing); `auto-promote.yml` promotes `dev` only when every commit `main`
lacks is cleared, pushes only the commit it checked, and runs with the gate and its switch from `main`.
An independent review of the first version found the approval was not tied to the diff or to the
promoted commit; that is why the trailer carries an id and the promotion a commit. Held work lives on `review/<slug>`, never on
`dev`. Slack posts are reduced to held cards, failures the triage hands to him, and one daily report.
Consequences: production no longer waits for him on ordinary cards. The agent cannot judge motion or
feel, so a change that is wrong in the hand can ship; the owner-only list, the production probes after
each promotion and the switch `ownerGate.autoPromote` bound that. Session work never carries the
trailer, so it still waits for his promote. Detail: `docs/team/PIPELINE.md` §17.

## 2026-12-07 — Model policy for the Claude 5 family; engines at medium effort
Context: the owner asked to align the pipeline with Anthropic's guide (Fable 5.2 hardest open-ended work,
Opus 5.5 everyday coding with judgment, Sonnet 5.5 well-scoped work, Haiku 5.5 high-volume and
sub-tasks) and to spend tokens where they buy accuracy.
Decision: orchestrator, classify, plans and well-scoped builds on Sonnet; default code review, owner
review, motion, risky builds and bugs with an unknown cause on Opus; design rounds, risky review and the
weekly direction review on Fable; trivial edits and report triggers on Haiku. Engine effort `high` →
`medium`. Close call: default reviewer Sonnet vs Opus. Opus won because review now gates production.
Consequences: review costs more per card, engines less. Watch `fixCycles` per card; if it rises, set
engine effort back to `high` before touching models. Detail: `docs/team/PIPELINE.md` §14.

## 2026-12-07 — No Notion, no Slack: the board is files on `team-state`, the owner is reached in chat
Context: the owner asked to drop Slack ("it doesn't make any difference to use Slack"), to remove the
Notion board, to get tickets from himself in a chat or from the owner agent, to hear what needs him
twice a day (07:30 and 17:30 Central European time) and answer in that chat, to see every division on
the admin page, and for everything he corrects to become a rule the pipelines follow.
Decision: tickets, the owner's inbox and one record per scheduled run are plain files on the branch
`team-state` (`docs/team/BOARD.md`; `scripts/board.mjs`, `scripts/notify.mjs`), written with git and the
job's own token, so no division needs a secret for it. Two scheduled chat sessions run the `team-report`
skill; his answer is recorded with `board.mjs decide`, which an unattended run may not call. The
`tickets` skill splits what he says into tickets in the prompt standard; the `owner-feedback` skill
writes a confirmed correction into `docs/team/OWNER_PROFILE.md`; the owner agent's daily step
(`owner-direction`) turns marketing proposals and Backlog tickets into a ticket, a question or a parked
no, at most five releases and three questions a day. The admin page reads the three index files through
`GET /api/admin/divisions/`.
Alternatives: keep Notion as a read-only view (two sources of truth, a token to rotate); a database table
for the board (migrations and an API for something scripts and Actions must write without the backend).
Consequences: the repository is public, so the backlog is too: nothing private goes on the branch, and a
security ticket says what to fix, not how to abuse it. Every scheduled run is now a commit on
`team-state`; Vercel is told not to build that branch. A question waits until the next report session
instead of pinging him at once. The agent decides more by itself, bounded by the owner-only list, the
daily caps and the switch `ownerGate.autoPromote`.

## 2026-12-12 — Classify: game-data freshness weekly, live probes twice a day (t-20261208-run-the-game-data-freshness-check)
Context: two cron lines and the docs/summary strings that state their frequency; CI is an owner-only surface.
Decision: standard / sonnet / risk high, no design round, no plan paragraph beyond the brief. Close call: trivial/haiku
vs standard/sonnet. Sonnet won because the edit is not only two cron lines: the freshness workflow's summary strings
("daily", "tomorrow's run tries again") and the testers/logic-check docs must be reworded to stay true, and the
grep-based done-checks need judgment about which "daily" lines (the daily smoke) are out of scope.
Consequences: held for the owner at review (workflow files); no motion or unknown-cause bug, so no opus.

## 2026-12-12 — Design: weekly security scan, 38 findings (t-20261212-security-weekly-scan-2026-12-12-38-new)
Context: 27 npm findings are almost all transitive dev dependencies whose named fix is a major the dependent does not
accept (ajv 8 under eslint 9, minimatch 10, glob 14, uuid 13, zod 4); the relay's roomGone() answers differently for a
live room code and an unknown one; the two leaked credentials are not in the tree at dev@b30b8bb (shallow checkout,
the scan reads every branch's history).
Decision 1, dependencies: a ladder — in-range update, newer dev parent inside its major, same-major `overrides`, then a
`.security/ignore.json` mute per fingerprint with `until: 2027-03-12` for what is dev-only and has no compatible fix.
A production lock entry is never muted. Alternatives: force every named version with `overrides` (breaks lint and the
lighthouse tooling); remove `@lhci/cli` and `lighthouse` (cleanest, but the 2026-10-27 call was that they stay, so it is
reported as a follow-up for the owner).
Decision 2, relay: the answer to a non-member is computed from the caller's own seat history (`seatHistory`), never
from whether the code is live; no throttle. Alternative: the card's second option, one uniform `roomLeft` counted in
the join window. It lost because it drops the "away too long" wording two tests rely on, and a stale screen's events
would use up the player's join attempts.
Decision 3, secrets: no code change and no mute for the two gitleaks fingerprints; they stay open until the owner
rotates and purges. Also fixed beyond the four flagged lines: the two other `str(e)` responses in `trivia/views.py`,
because the card's acceptance says no unauthenticated trivia endpoint.
Consequences: the re-scan still reports the two secret fingerprints; mutes report again after 2027-03-12; Rule BE-12 is
reworded in the same card so the next engine does not reintroduce `str(e)`.

## 2026-12-23 — Design: online play relay, dead room / Imposter finalize / idle draw (t-20261213-online-play-relay-dead-room-after)
Context: after a relay restart a player who only waits sends no room event, so nothing tells them the room is gone;
`finalizeImposter` has no guard of its own; an idle Tic-Tac-Toe draw paid 180 and the owner decided it pays 0.
Decision 1, dead room: the client adds its room code to `identify` while it shows a room, and the relay passes it to
the existing `roomGone(uid, code)` in the one branch of `onIdentified` where it does not seat the caller. No new
answer logic, so the 2026-12-12 rule (answer from the caller's own seat history, never from whether the code is live)
holds by construction. Alternatives: a new client event `checkRoom` sent after connect (a new event and a new handler
for what identify already does at the right moment); a client-side timer that gives up on a silent room (guesses, and
ends rooms that are only slow). The same socket identifying again ignores the code: it is not a reconnect.
Decision 2, Imposter: a latch on `room.turn` inside `finalizeImposter`, plus a phase guard in `resolveVote`. Reading
today's callers found no double call a client can cause (each is guarded by `awaitingGuess`, the phase or the single
reveal timer); the latch makes that true for any future caller and is what the card's test can pin down.
Decision 3, idle draw: score `0`, not `null`. Close call. `null` would skip the Django post entirely; `0` keeps one
settle path (0-0 tie, round logged, nothing awarded because `award` pays only for `score > 0`). An idle draw is a
draw declared by the four-timeouts rule, even after earlier moves (the brief's reading); a full or stuck board is
played out and keeps 180. No `turnState` field says why the draw paid 0; client copy for it is a follow-up.
Decision 4, tests: the turn-game checks go in `scripts/sim_turngames.js`, which already asserts the idle draw and
must change anyway. Alternative: an env override for the 25 s turn clock so an integration test can reach four
timeouts; rejected, it adds a production knob for a path the sim covers and existing tests cover from score to credit.
Consequences: held for the owner at review (relay). The client and the relay can deploy in either order. The next
card (server countdown, `photo_version`) edits other lines of the same files.

## 2026-12-22 — Engines on Opus 5.6 by default; every role on the current models
Context: the owner asked to update every pipeline model to the current release (Opus 5.6, Sonnet 5.6, Fable 5.2)
following Anthropic's "Where to start with Claude Opus 5.6" table, which puts common features and bug fixes, and
work on screenshots, on Opus 5.6 (features and fixes at medium effort).
Decision: engines on Opus at medium by default, Sonnet only for trivial and mechanical cards and steps, Fable for
fix round 3, no engine on Haiku; `browser-qa` and the `ui-check-*` judges on Opus; reviewers, the owner agent and the
growth lead stay on Opus; design rounds, the weekly direction, marketing strategy and SEO stay on Fable; the
orchestrator, classify, plans, triage and reports stay on Sonnet. The orchestrator is not the "large team of agents"
case: it follows a script with at most two lanes. Reviewer wording is unchanged; changing it needs Opus 5.6 run on
the last ten recorded reviews first.
Consequences: engines cost about twice as much per token. Compare `fixCycles` and run time over the first ten cards;
if fix rounds do not drop, the owner can move the default back. The CLI pin decides which version an alias means, so
it is raised with every model release. Detail: `docs/team/PIPELINE.md` §14.

## 2026-12-23 — Classify: Fan Favorites counts only on-board answers (t-20261222-fan-favorites-count-only-answers-on-the)
Context: filter the live standings to the board's answer list, plus one record-of-processing line. The goal speaks of faked answers.
Weighed: standard / risk low / no design round, against the security rule (abuse: risk high, fable design round).
Decision: standard, backend, risk low, sonnet, no design round. It is a bounded statistics filter on anonymous counts: no auth,
permissions, account or throttle code changes, and no stored data is rewritten.
Consequences: still held for the owner at review because of docs/legal. A change that limits who may log answers, or how often, is security work.

## 2026-12-23 — Classify: Difficulty T4 code part, `bands` map in the question index (t-20261207-difficulty-t4-code-part-question-levels)
Context: backend publisher plus one frontend picker; the card names its files and `docs/games/DIFFICULTY_PLAN.md` already holds the design.
Weighed: standard / no design round, against hard with a design round (the multi-area rule).
Decision: standard, backend + frontend + data, risk high (data pipeline), opus, sonnet plan, no design round. The design exists
and nothing is regenerated or published; the relay already ignores unknown index keys, so multiplayer is not an area.
Consequences: held for the owner at review if it touches `data_pipeline/`. A needed relay change stops the card.

## 2026-12-23 — Classify: held guest-streak card, owner changes (card daily-streak-for-guests-too)
Context: held card sent back with "start the home line with the streak count"; steps 1-11 are built. What remains is that
line, its ui-check scenario, and the hold's open points, including the legal version bump (`legal.ts` +
`consent.py TERMS_VERSION`), so the card modifies frontend and backend.
Weighed: needsDesignRound true (rubric: multi-area) vs false (the backend part is one version constant kept equal to
`legal.ts`, the steps are already named, the work is built).
Decision: false; standard, risk high (session-token reads in `Api.tsx`, consent version), engine opus.
Consequences: a held card whose second area is only a paired constant needs no design round.
Later the same day: dev gained the unpublished legal version 2026-12-22.1, so this card's own bump was dropped and the
streak row ships inside that version.

## 2026-12-23 — Design: turn clock from the server's remaining time, photos by URL (t-20261207-online-play-countdown-from-the-server-s)
Context: the turn countdown compared the relay's `deadlineTs` with the device clock, and `publicUser` put each
player's base64 photo in every room message. Relay, Django and site deploy separately, in any order; a sibling relay
change (`review/online-play-relay-dead-room`) was held when this was designed and is on dev now.
Decision 1, where the client uses `remainingMs`: `MultiplayerContext.tsx` moves `deadlineTs` onto the device clock
when the `turnState` arrives (`src/utils/onlineWire.ts`), by the smallest "receipt minus send" offset seen in the match
(send = `deadlineTs - remainingMs`), so a late delivery does not add time (code review); the renderers are not edited. Alternative: the
two renderers read `remainingMs` themselves. It lost because only the socket handler knows when a state arrived (a
board that remounts mid-turn would restart the count), renderers may not touch the socket (MP-13), and a renderer
diff wakes the game audit that the cloud QA lane cannot run for Tic-Tac-Toe (RETRO 2026-10-28, 2026-11-01).
Decision 2, where the relay computes it: at send, in the two functions that emit `turnState`, not stored on the
state. Alternative: set it beside every `deadlineTs` assignment. It lost because a resume mid-turn would replay a
stale value, and those eight lines sit next to the sibling branch's hunks.
Decision 3, photos: the client fills `profile_photo` with the photo URL at the same boundary, so no screen changes;
the relay sends version `1` for a player whose Django answer has a photo but no `photo_version` yet. Alternative:
`0` (default avatars) until Django is deployed. It lost because the photo endpoint already answers a stale `?v=` with
the current bytes, uncached, so `1` shows the right photo in every deploy order.
Consequences: `deadlineTs` inside `MpState` is device-clock time (written into MP-2); the countdown can run late by
the smallest delivery delay seen in the match; the relay still fetches and keeps the inline photo from `/api/me/` (follow-up); an old
client on the new relay shows default avatars until it reloads.

## 2026-12-23 — Classify: change-based check selection for releases (t-20261223-small-releases-run-only-the-affected)
Context: a script that maps `main..candidate` to the checks to run by following imports, with a run-everything
fallback; it ships as a new tool on `dev`, unwired, because the release gate it feeds is held on `review/`.
Decision: standard / opus / risk low, no design round, plan on sonnet. Close call: standard/opus vs hard/design round
(fable). Standard won because the card's seven numbered rules already fix the behaviour, the work is one area under
`scripts/`, and nothing consumes the output yet; opus because the change-to-service mapping is a new algorithm where
a wrong "small" answer lets a broken release through.
Consequences: if the build or review shows the mapping cannot be pinned by tests, replan before adding rounds; the
card that wires it into the gate is classified on its own.

## 2026-12-23 — Classify: online-play edge-case tests (t-20261223-online-play-tests-the-edge-cases-lost)
Context: new ui-check MP-* and LC-ROOMS checks only; they drive the relay but modify no product code.
Weighed: needsDesignRound false vs true (multi-area: backend test tooling plus multiplayer).
Decision: false; areas multiplayer only, standard, risk low, opus, sonnet plan. The card numbers its gaps and follows existing spec patterns.
Consequences: test-only checker work is one area; a needed product or relay change is its own ticket.

## 2026-12-27 — Test players exist only on the test site (owner)
Context: a finished card played a daily match on production with two hidden accounts.
Decision: dropped. The seeded players of the test site do login, solo and online checks there, with a rare sign-up that
is deleted. The game server runs as a free Vercel project (`relay-test`). Alternatives: Render free (sleeps, a new
account) and a second Railway service (can cost money).
Consequences: no check proves a full match on production; live keeps the read-only probes.

## 2026-12-27 — The checks run at the release, not on a push to dev (owner)
Context: every push to `dev` started the checks side by side and the test-site checks, before he had looked at the change.
Decision: a push to `dev` runs lint, secret scan and builds. "Push dev to main" runs what the changes since the live version can
touch; after a fix, what failed and what the fix touches. A visible change made after his word stops the release until he has
seen it. Automatic promotion is off. The separate release-gate jobs are gone: one engine (`checks-parallel.yml`).
Alternatives: checks on dev without blocking (he preferred none); everything at each release (slow, and he asked for less).
Consequences: a bug can sit on `dev` until the release; a hole in the mapping lets one through until the Sunday run.

## 2026-12-23 — Design: banned accounts hidden from friends, photo upload throttle, unban drops the boards (t-20261213-accounts-banned-players-out-of-friends)
Context: `friends_overview` is cached 60 s per player and a ban invalidates nobody's cache; the card wants a banned
account gone from friends at once. The same card adds a per-account photo upload limit and makes an unban drop the
cached boards. A sibling change is held on `review/online-play-countdown-from` and edits `user_payload`.
Decision 1, the cached overview: `friends.py` filters a cached payload against banned public ids on the way out
(one indexed query, none when the payload has no rows). Alternative: `ban_user` invalidates the overview of every
player with a request to or from the account, or a block on it. It lost because the admin API and `record_strike`
ban inside a transaction, so a read before the commit could cache the old rows again for 60 s; because it edits the
ban path, which the card puts out of scope; and because it needs a second copy of `account_data._counterpart_pks`.
Decision 2, unban: a new `leaderboard.restore(user)` (score first, cache drop last), called directly from
`unban_user`. Alternative: `transaction.on_commit`. It lost because the ban path drops the same caches directly
today and tests rely on that; changing one side only would leave two patterns. Both moving to `on_commit` is a
follow-up.
Decision 3, the receiver's actions: decline of a banned sender's request answers the unknown-request 404, like
accept. Alternative: leave decline working as tidy-up. It lost because a 404 on accept next to a 200 on decline for
the same id tells the receiver the sender is banned.
Consequences: a cached overview read costs one query when it has rows; after an unban other players see the restored
rows within 60 s; the photo limit is 10 an hour per account and counts every multipart request to `update-profile`,
also a refused one; two existing upload test classes now clear the cache in `setUp`, because SQLite reuses primary
keys across tests and the throttle bucket is keyed by them.

## 2026-12-28 — An unban drops the cached boards after the commit (follows the 2026-12-23 design, decision 2)
Context: `restore()` dropped the boards inside the admin transaction, so a visitor's read before the commit cached the
player as still banned for up to 60 s.
Decision: `restore()` registers the drop with `transaction.on_commit`, before it touches Redis, so a Redis error cannot
skip it. The ban path (`remove()`) keeps its direct drop.
Alternatives: move both sides now (touches the ban and account-deletion paths; left as a follow-up).
Consequences: tests that unban and read a board need `captureOnCommitCallbacks(execute=True)`.

## 2026-12-25 — Design: guest daily-play throttle and where the repeat-guess rule lives (t-20261207-small-follow-ups-from-the-2026-12-07)
Context: guests behind one address share the 20/hour daily-play bucket; the device id that could separate them is
chosen by the client. The owner's "Yes apply for all games" makes a repeated guess free in Starting Five, Wordle and
NBA Grid, and the card wants node tests on that rule.
Decision 1, the throttle: one class, two counters. A guest with a device id is checked against a per-address ceiling
(120/hour per game, new scopes `wordle-play-guest-ip` and `contexto-play-guest-ip`) and then against the device's own
bucket (20/hour, unchanged); the device counter is written only when the ceiling passed. Alternative: a second
throttle class beside the first on the view. Rejected because every class is asked on every request, so rotated ids
would each leave a counter in the cache even when refused. 120 and not 300 or more because each slot is a cache key an
anonymous caller can create, and the database cache tier keeps 300 entries by default.
Decision 2, the repeat rule: `src/utils/repeatGuess.ts` holds what counts as the same guess for the three games;
Starting Five's order of outcomes is `judgeGuess` in `src/utils/startingFive.ts`. Alternative: inline sets in each
renderer, as Career Path, Who Are Ya, Contexto and Fan Favorites do. Rejected because a renderer cannot be loaded by
a node test; those four are left as they are (out of scope).
Consequences: a device that hammers the endpoint uses up its address's ceiling (120 requests where 20 did it before);
the cache size on the database tier is reported as a follow-up, not changed here; the card is held for the owner.
Design: `docs/team/designs/2026-12-25-small-follow-ups-from-the.md`.

## 2026-12-23 — Design: upgrade check (t-20261223-upgrade-check-players-stay-signed-in)
Context: a dry check that a release from `main` to the candidate keeps players signed in and online play working
while site, API and relay run different versions, on Postgres. Design: `docs/team/designs/2026-12-23-upgrade-check.md`.
Decision 1, its own script (`scripts/upgrade-check/`), not a logic-check suite. Alternative: a `LC-UPG` Playwright
project in logic-check. It lost because the suites share one sqlite stack at one version and the weekly `--suite all`
would start it; the ids are still listed in `scripts/logic-check/CHECKS.md`.
Decision 2, the site and the API switch in place on the same ports. Alternative: old and new side by side on
different ports. It lost because `localStorage` is per origin and the API URL is inlined at build time, so a browser
moved to another port proves nothing about a signed-in player.
Decision 3, a settings overlay under `scripts/` drops `sslmode` for the job's Postgres. Alternative: TLS on the
service container. It lost on setup time and because product settings may not change in this card.
Decision 4, three `ci-test/` branches, one push each, after local proof on PostgreSQL 16. Alternative: one branch
pushed three times. It lost because the card asks for the two breaks on their own test branches and serial runs cost
30 minutes; the cost is three branches the owner has to delete.
Consequences: the old relay is whatever the last green relay deploy recorded (today equal to `main`); the workflow is
an owner-only surface, so the card is held; wiring into the release gate and the relay-restart case are follow-ups.

## 2026-12-24 — Design: rules from the owner's answers clear without him (t-20261223-new-rules-from-the-owner-s-answers-are)
Context: the nightly rules ticket was held every time because the owner profile and the agent guidelines are
owner-only. He chose "Save automatically". Design: `docs/team/designs/2026-12-24-new-rules-from-the-owner-s.md`.
Decision 1, the proof: the gate recomputes each doc from the rules filed on the board with the writer's own functions
and asks for byte equality. Alternative: match the added diff lines against the filed rule texts. It lost because a
line match needs its own rules for blank lines, numbering and position, and each of those is a way in.
Decision 2, production: the promote gate blocks any commit whose diff adds or removes a line with the rule marker
`(owner, <date>, <id>)`. Alternative: make every guideline target owner-only by path. It lost because it would hold
every other change to the game design doc and the agent files, which the card leaves as they are.
Decision 3, contradiction and sensitive subjects: a word list on the rule text, and a hold for any rule that shares
its subject with an entry standing in the same file. Alternative: let the owner agent say whether a rule contradicts
one. It lost because the card wants the proof in a script; the agent's verdict can still add a hold.
Consequences: the word tests are not a proof (a rule in other words, or against a rule in another file, passes); the
board is the trust root, so the class is dev only; a drop is a `decide --drop-rule` line, never an agent's edit.
