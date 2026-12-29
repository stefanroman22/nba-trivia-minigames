# Design: rules from the owner's answers are saved without asking him

Card `t-20261223-new-rules-from-the-owner-s-answers-are` · 2026-12-24 · hard · scripts only, no UI.

## 1. Decision summary

Engine: mixed (opus for the proof and the gate, sonnet for filing, report and docs).

- A seventh clearing class, `owner-rules`, dev only (`promote: false`). It applies to the whole diff of the nightly
  rules ticket (board source `owner feedback …`), not per file.
- The proof is a recomputation, not a pattern match: the gate reads the ticket's `guidelines.json` and his recorded
  answers from the board itself, runs the same writer (`insertRule` / `removeRule`) over each file's old text, and
  clears only when the new text is byte-for-byte that result. One extra word, line or file makes it a hold.
- Held by script, before the recomputation: a rule with `replaces`, a rule whose `ref` is not a `decide` line on the
  board, a rule on a listed subject (money, sign-in, legal, secrets, releases, what the agent may clear), and a rule
  about the same thing as an entry that stands in that file (the script cannot tell agreeing from contradicting).
- The owner agent's verdict is still required and can only add a hold (`reject`, `needs-owner`).
- A drop is his words: `board.mjs decide <rules ticket> answer --note-file <f> --drop-rule <ref>`. The next run files
  the removal; the gate clears a removal only when it is exactly the line the writer wrote for a dropped ref.
- Production: the promote gate blocks every commit whose diff adds or removes a line carrying the rule marker
  `(owner, <date>, <id>)`, whatever its path. Read from the commit's diff, no trailer, no card.

## 2. Interfaces

Board, `inbox/feedback.json`:
`{ cursor, rules: [{ at, rule, file, ticket, ref }], drops: [{ ref, rule, file, at, note, ticket }] }`.
`ref` is the answer's ref as `pending` prints it (`<ticket id>@<ISO>` or an inbox id). `drops[].ticket`: the rules
ticket that removes it, `"none"` when the rule was in no doc, `null` while pending.

Ticket attachment `guidelines.json`: `[{ rule, file, confidence, date, id, ref, replaces?, removes?, drop? }]`.
`drop: true` marks a removal entry (same `rule`, `file`, `confidence`, `date`, `id`, `ref` as the rule it removes).

`scripts/team/lib/guidelines.mjs` (pure), new exports:
- `allAnswers(files) → [{ ref, at, title, why, decision, note }]`: every `decision` line by `owner` and every answered
  inbox item, no cursor, skipping log lines that have `dropRule`. `unreadAnswers` becomes a filter over it.
- `isTarget(file) → boolean` (the existing `TARGETS` test).
- `entriesOf(text, file) → string[]`: each list item (game doc: each numbered rule heading of every section) as one
  normalised line.
- `removeRule(text, r) → string`: the text without the entry `insertRule` wrote for `r`. Other docs: the one line
  that ends with `] <wording> (owner, <date>, <id>)`. Game doc: the heading line, the blank line, its dated bullet and
  one following blank line; later numbers are not renumbered. Zero or several matches: the text is returned unchanged.
- `readFeedback(files)` also returns `drops` (default `[]`).
- `RULE_MARK_RX = /\(owner, \d{4}-\d{2}-\d{2}, [a-z0-9][a-z0-9-]*\)\s*$/`.

`scripts/team/owner-feedback.mjs`:
- `pending` prints `{ waiting, upTo, answers, drops }`; `drops`: the entries with `ticket === null`.
- `file`: a verdict whose `ref` is in `drops`, or whose normalised rule text and file equal a drop's, is filed as no
  rule. Each pending drop whose line is in the doc of `--repo` (`removeRule` changes the text) becomes a `drop: true`
  entry and gets the new ticket's id; the others get `"none"`. `{ "upTo": null, "verdicts": [] }` is accepted when a
  drop is pending. Title with removals: `Update the guidelines from the owner's answers (<a> added, <d> dropped)`.
  The body lists a removal as `- <file>: remove "<rule>" (dropped by the owner, <date>)`. The sentence about merging
  duplicates past 300 lines leaves the body: a merge removes lines, so it would hold every such night.
- `write`: reads `drops` from the board, skips an add entry whose `ref` is dropped, applies `removeRule` for a
  `drop: true` entry. Order: the entries as filed.

`scripts/board.mjs`: `decide <rules ticket id> answer --note-file <file> --drop-rule <ref>`. Refused in a pipeline
run like every `decide`. Requires a `feedback.rules` entry with that `ref` and that ticket (else exit 1, nothing
written). Writes the log line `{ kind: "decision", by: "owner", decision: "answer", note, dropRule: <ref> }` and
appends the drop. It changes no status, files no follow-up ticket and closes no item. Prints
`{ ticket, decision: "answer", droppedRule: <ref> }`.

`scripts/team/lib/clear-classes.mjs`:
- `CLEAR_CLASSES` gains `{ id: "owner-rules", n: 7, promote: false }`.
- `HELD_SUBJECTS: [{ id, why, re }]`, tested on the rule text, case-insensitive, whole words:
  - `money`: money, cost(s), paid, pay(s), payment, price, pricing, bill(ing), budget, spend, subscription, plan
    upgrade, free tier, purchase, buy, revenue, ad(s), adsense, advert…, and the three currency signs
  - `sign-in`: sign in / sign-in / sign up, log in / login, auth…, password, session, oauth, account, ban(s|ned),
    permission
  - `legal`: legal, privacy, terms, consent, gdpr, cookie, licence / license, copyright, credits
  - `secrets`: secret, credential, token, api key, key(s), `.env`
  - `releases`: production, prod, release, promote / promotion, deploy, hotfix, rollback, roll back, "to main",
    "on main", "into main", ship(s|ped|ping)
  - `gate`: approv…, clear(s|ed|ing), hold(s), held, gate, owner-only, owner agent, owner review, review(s|ed),
    auto-promot…, trailer, unattended, "without asking", "without him", "without the owner", "by itself",
    "on its own", alone
- `heldSubject(rule) → { id, why } | null`.
- `sameSubject(a, b) → boolean`: words of 4 letters or more, lower case, a trailing `s` dropped, minus a stop list
  that includes the polarity words (never, always, not, only, every, must, should, from, with, that, this, when,
  then, they, them, have, into, more, than, does, each, before, after, without, while, also, which, their, there,
  what, been, will, same, owner, rule, inferred); true when at least 3 words are shared and the shared words are at
  least 60 % of the smaller set.
- `ruleLineHits(changes) → [{ id: "owner-rule", why, files }]`: files with an added or removed line matching
  `RULE_MARK_RX` (docs and `.md` included; this is not `contentHits`, which skips them).
- `ownerRules({ changes, filed, answers, drops }) → { ok, why, files }`. First failure wins:
  1. `filed` is a non-empty array and `ruleProblem` passes for every entry.
  2. No entry has `replaces`.
  3. Every add entry: an answer with that `ref` exists, `id === ref.split("@")[0]`, `date === answer.at.slice(0, 10)`.
     Every `drop: true` entry: a drop with that `ref`, the same normalised rule and the same file exists.
  4. `live` = the drop entries plus the add entries whose `ref` is not dropped. No live add entry has a held subject.
  5. No live add entry is `sameSubject` with an entry of its file's old text (`entriesOf`) or with another live add
     entry.
  6. Every changed path is the `file` of a filed entry and `isTarget`; every change is an edit with both texts read
     (status `M`, not special, `before` and `after` strings).
  7. For every change: `after` equals the fold of `insertRule` / `removeRule` over `before` with that file's live
     entries, in filed order.
  8. For every change: each non-blank removed line is a line of a drop entry's own block; a file with no drop entry
     has no non-blank removed line.

`scripts/team/lib/owner-rules.mjs`:
- `decide({ …, rules })`, `rules: { filed: object[]|null, answers: object[], drops: object[] } | null`; non-null
  means "this card is the rules ticket". Read after the verdict branches and the ads hold, before every ship branch:
  proved → `ship`, trailer `agent`, `promotable: false`, why `approved by the owner review; cleared as owner-rules`,
  `classes: [{ file, class: "owner-rules" }]`; not proved (or `changes` null) → `hold` with
  `ready, but the rules change is not proved: <why>`. `ownerDecision === "approved"` keeps its place in front.
- The plain ship branch (`!hits.length`) returns `promotable: false` when `ruleLineHits(changes)` is not empty.
- `promotable()`: a commit with `ruleLineHits(c.changes)` is blocking, `adds or removes a rule from the owner's
  answers: Stefan promotes it by hand`, checked next to `contentHits`.
- `OWNER_ONLY` `gate` gains `scripts/team/lib/guidelines.mjs` and `scripts/team/owner-feedback.mjs`: the gate now
  runs their code.

`scripts/team/owner-gate.mjs`: the card is the rules ticket when `card.source` or the board's own front matter for
`card.id` starts with `SOURCE`. Then `rules = { filed: <guidelines.json of that ticket on the board, parsed, or
null>, answers: allAnswers(files), drops: readFeedback(files).drops }`, and the diff is read with the whole text of
the filed files as well as the owner-only ones. A board that cannot be read gives `filed: null`, which holds.

Report (`scripts/lib/report-format.mjs`, `scripts/notify.mjs`), one line per rule under "Rules added from your
answers": `- <rule> → <file> (<state> · <ticket>) · from "<his note, one line, 140 chars>" · drop: <ref>`. A rule
with a recorded drop shows the state `dropped` and no `drop:` part.

## 3. File plan

- `scripts/team/lib/guidelines.mjs`: the new exports above.
- `scripts/team/owner-feedback.mjs`: `ref` on filed rules, drops in `pending` / `file` / `write`, ticket body.
- `scripts/board.mjs`: `decide --drop-rule`.
- `scripts/team/lib/clear-classes.mjs`: the class, the subject list, `ownerRules`, `ruleLineHits`.
- `scripts/team/lib/owner-rules.mjs`: `decide` `rules`, `promotable` block, two paths in `OWNER_ONLY`.
- `scripts/team/owner-gate.mjs`: reads the board for the rules ticket, passes `rules`, asks for the texts.
- `scripts/team/promote-gate.mjs`: header comment only (the proof it re-reads is `promotable()`, from `changes`).
- `scripts/notify.mjs`, `scripts/lib/report-format.mjs`: the rule line.
- Tests: `scripts/team/lib/guidelines.test.mjs`, `clear-classes.test.mjs`, `owner-rules.test.mjs`,
  `scripts/team/owner-gate.test.mjs`, `scripts/board.test.mjs`.
- `.claude/skills/team-report/SKILL.md`, `.claude/skills/owner-direction/SKILL.md`, `docs/team/PIPELINE.md` §17,
  `docs/team/BOARD.md`.

## 4. Risks

- The gate trusts the board. A decision line is whatever `team-state` holds, and anyone with push access can write
  one. Same limit as the existing owner approval, hence dev only and the promote block.
- A rule slips past the word lists (a money rule that names no listed word, a contradiction in other words or in
  another file). The script cannot close this; the owner agent's verdict is the second net, and he reads every rule
  in the next report with its drop ref.
- False holds: the subject list is wide (`key`, `account`, `review`, `ship`). Accepted: a hold costs one inbox item.
- The writer normalises trailing whitespace and blank lines before a section; a file where that removes a non-blank
  line cannot happen, a file where the recomputed text differs for any other reason is held (step 7).
- `decide --drop-rule` on a rules ticket in Done must not open a follow-up ticket: it never calls `decideTicket`.
- A drop recorded while its ticket still waits: `write` skips the rule, the gate folds over the same live list, so
  both agree and the rule never lands.
- The promote block reads a marker in a line. A rules commit always has one (step 7 makes the diff the writer's
  output); a hand edit that strips the marker from an owner-only file is still blocked by path, in other files it is
  an ordinary docs change as today.
- This card changes the gate's own rules: it is held for the owner at review, as the brief expects.

## 5. Test plan

Gate 1: `node --test "scripts/team/**/*.test.mjs"`, `node --test scripts/board.test.mjs scripts/notify.test.mjs`,
`npm run check:ids` (the brief's Django line stays as generated; nothing under `backend/` changes).

Gate 2 (QA assertions): none, the card has no UI. `[]`.

New tests the engine adds:
- `clear-classes.test.mjs`, `ownerRules`: an add-only change with filed rules clears; held, each in its own
  assertion with its reason: a removed line, a reworded rule, a rule whose `ref` is no recorded answer, an extra
  file, a rule with `replaces`, a rule sharing its subject with a standing entry ("always" against "never"), one
  rule per subject id (money, sign-in, legal, secrets, releases, gate; the gate one is "the agent may clear … alone").
  A removal matched to a recorded drop clears; the same removal without the drop is held.
- `owner-rules.test.mjs`: `decide` with `rules` proved ships as `agent` with `promotable: false`; an approving
  verdict with an unproved change holds; `needs-owner` holds a proved change; `promotable()` blocks a commit with a
  valid agent trailer that adds a rule line to `docs/team/PROMPT_STANDARD.md`, and one that removes it.
- `owner-gate.test.mjs`: one run end to end on a temp repository and a `BOARD_DIR` board: the rules ticket with its
  `guidelines.json` ships `clearedBy: agent`, `promotable: false`; the same with one more line in the doc holds.
- `guidelines.test.mjs`: the report line carries file, ticket, his note and the drop ref; after `decide
  --drop-rule` the next `file` + `write` removes the line and the doc equals its text before the rule; with the
  cursor reset and the same verdicts, `file` files no rule for that ref.
- `board.test.mjs`: `decide --drop-rule` writes the log line and the drop, opens no follow-up, is refused with
  `TEAM_PIPELINE_RUN=1` and for an unknown ref.

## Implementation plan

1. `[sonnet]` `scripts/team/lib/guidelines.mjs`: add `allAnswers`, `isTarget`, `entriesOf`, `removeRule`,
   `RULE_MARK_RX`, `drops` in `readFeedback`; `unreadAnswers` filters `allAnswers`. Done: in `guidelines.test.mjs`,
   `removeRule(insertRule(t, r), r) === t` for a profile rule appended to an existing rules section and for a game
   doc rule, and a log line with `dropRule` is not in `allAnswers`.
2. `[sonnet]` `scripts/team/owner-feedback.mjs`: `ref` on every `feedback.rules` entry; `pending` prints `drops`;
   `file` skips dropped refs and dropped rule texts, adds `drop: true` entries, accepts `upTo: null` with a pending
   drop, new title and body lines, the 300-line sentence removed; `write` skips dropped adds and applies removals.
   Done: the existing guidelines tests pass with `ref` asserted on the filed rule.
3. `[sonnet]` `scripts/board.mjs`: the `--drop-rule` branch of `cmdDecide` as in section 2, usage comment updated.
   Done: the `board.test.mjs` cases of section 5 pass.
4. `[sonnet]` `scripts/team/lib/guidelines.test.mjs`: the drop round trip and the second run over the same answers
   (section 5). Done: both pass; the doc after the drop run equals `PROFILE_TEXT` plus nothing of the rule.
5. `[opus]` `scripts/team/lib/clear-classes.mjs`: `CLEAR_CLASSES` entry, `HELD_SUBJECTS`, `heldSubject`,
   `sameSubject`, `ruleLineHits`, `ownerRules` with the eight checks in the order of section 2; header comment lists
   the class. Done: the `clear-classes.test.mjs` cases of section 5 pass, each hold asserting its `why`.
6. `[opus]` `scripts/team/lib/owner-rules.mjs`: `decide` takes `rules`; the plain ship branch and `promotable()` use
   `ruleLineHits`; `OWNER_ONLY` `gate` gains the two paths. Done: the `owner-rules.test.mjs` cases of section 5
   pass and every existing case still passes unchanged.
7. `[opus]` `scripts/team/owner-gate.mjs`: detect the rules ticket from `card.source` or the board, read
   `guidelines.json`, answers and drops through `openStore().read()` inside the existing `try`, widen `blobs`, pass
   `rules` to `decide`. `scripts/team/promote-gate.mjs`: header comment says a commit with a rule line waits for his
   promote. Done: the `owner-gate.test.mjs` case of section 5 passes.
8. `[sonnet]` `scripts/notify.mjs`, `scripts/lib/report-format.mjs`: the rule line of section 2 (note looked up with
   `allAnswers` by `ref`, state `dropped` from `drops`). Done: the report test in `guidelines.test.mjs` asserts the
   new line for `queued`, `held for you` and `dropped`.
9. `[sonnet]` `.claude/skills/team-report/SKILL.md` (a row for "drop that rule" with the exact `decide --drop-rule`
   command, and that the report shows each rule's ref), `.claude/skills/owner-direction/SKILL.md` step 0 (`pending`
   prints `drops`; run `file` when only drops are pending; a rule with `replaces` or on a held subject waits for
   him), `docs/team/PIPELINE.md` §17 (the class, its eight checks, dev only), `docs/team/BOARD.md` (`feedback.json`
   shape, `decide --drop-rule`). Done: `npm run check:ids` passes and each of the four files names `--drop-rule` or
   `owner-rules`.
10. `[sonnet]` Run `node --test "scripts/team/**/*.test.mjs"`, `node --test scripts/board.test.mjs
    scripts/notify.test.mjs`, `npm run check:ids`; write `build-report.json`, naming in `assumed` the three limits of
    section 4 the script cannot prove. Done: all three commands exit 0.
