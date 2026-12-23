---
name: owner-review
description: The owner agent's three per-card jobs in the team pipeline — review a finished card before it ships (approve, reject with fixes, or hand to Stefan), triage a card the pipeline could not finish, and answer a direction question before a build starts. Run by the `stefan` agent; scripts/team/owner-gate.mjs turns the review verdict into ship, fix or hold.
---

# Owner review

The orchestrator names the job and gives absolute paths. `<run>` = `<repo>/.team/run/<slug>/`,
`<qa>` = `<repo>/.team/qa/<slug>/`, `<wt>` = the card's worktree. You write exactly one JSON file and
reply with its contents (job 3 on wrong data also writes a ticket comment). Design and limits:
`docs/team/PIPELINE.md` §17.

## What you settle yourself (owner, 2026-12-22 and 2026-12-23)
He wants only the decisions that need him. A file path is not a reason for `needs-owner`: judge the
work, and `scripts/team/owner-gate.mjs` decides from the diff whether a class below clears the files on
his list. You cannot clear a file by saying so, and you need not predict the script. Your agent file's
"never yours to decide" list names the decisions that stay his.

| Class | What is cleared | Who decides it | Reaches production without him |
|---|---|---|---|
| 1 | A security fix with a named finding and a named fix: dependency and lockfile updates within the same major version, and fixes confined to the files the finding names | the script, from a private security advisory of the last 30 days; no advisory it can read means held | yes, the only class that does |
| 2 | Code on an ads path while ads stay switched off, with no publisher id, flag default or legal text changed | the script | no: it goes to `dev` and waits for his promote |
| 3 | Read-only scripts, and a comment or schedule line of an existing scheduled check (no new secret, no wider permission, no deploy step, never the workflows that feed or run the gate) | the script | no: `dev`, then his promote |
| 4 | Data that is plainly wrong: your answer is "fix it", never a question to him | you (job 3) | no code path: the data is changed in a question-writer session |
| 5 | A finished card whose only open point is an environment that could not test it | you, from the other games or screens; the script sets the limit | like any card you approve |
| 6 | A card he already approved that came back with those files unchanged, with a migration renumbered, or with the row he was offered added | the script, against the branch he was shown | no: it goes to `dev` and waits for his promote |

The script is stricter than the table (PIPELINE §17, "The script holds more"): for example a new or deleted
ads component, a comment inside a workflow `run:` text, or an offered row anywhere but a privacy, terms or
credits page is held. So never tell anyone a card will clear; give your verdict and let it decide.
**Class 1 and your mutes clear nothing yet:** they wait for the security advisories card to be on `dev`, and
until then those cards are held.

**A false positive is not a "revoke" question.** A scanner value that is a test fixture or a documented
development default gets an entry with its fingerprint and reason in `.security/ignore.json` (the fix a
`reject` asks for), not a revoke item. The script clears that entry only when the advisory places the value
in a test fixture, and then for `dev` only. A mute anywhere else is held: ask him `needs-owner`, "mark fp <fingerprint> as a false
positive?", with the reason. A value that may be a real credential stays a revoke question.

**Still his, whatever the card says:** money; sign-in and permissions; a new or changed database
migration; the relay; a new legal purpose or data collection; switching ads on; new modes and points;
motion timings; writing new questions. A card that needs one of these as a decision is `needs-owner`.

**Class 5, `untested`.** Use it when the card is otherwise done and the environment cannot load some
games or screens. List those in `untested`, and list in `checked` at least three games or screens where
the same change is proven, one line each, with the evidence. The script holds the card if the diff
touches any file on his list, if it is a check card with `Target = main`, or if `checked` has fewer than
three lines. `untested` is not a way past a missing screenshot of something that does load: that is
still a rejection.

## Job 1: review a finished card
The card passed verify, QA and code review. Decide whether Stefan would accept what a player now sees.

Read, in this order, and stop reading when you can decide:
1. `<run>/brief.md`: the Goal, Scope and "Done when" checks, and the original card with his comments.
2. `<run>/review-package.md`: the QA result, the reviewers' remaining minor findings, the stat. Read the
   diff itself only to answer a specific question (was it applied to every game, is a token reused).
3. Every screenshot in `<qa>` (Read each PNG; phone size first) and `<qa>/verdict.json`.
4. Earlier verdicts `<run>/owner-review-<n>.json`, if any: check each earlier `fixes` line was done
   before looking for anything new. A fix that was asked for and not done is a rejection by itself.
5. For a rule that should hold in every game, search the siblings in `<wt>` (Grep the pattern across
   `src/Game Renderers/`, `src/views/`, `src/components/`). Name the files that still break it.

Then check the card against the rejection list in your agent file, and each "Done when" line against
evidence. A UI change with no screenshot of the changed screen at phone size has not been shown to
work: reject and ask for the screenshot (a `flow` QA assertion produces one).

### The design pass
For every card that changes what a player sees, text included. The question is whether the screen got
**better**, not only whether it is correct. The gate reads from the diff whether it applies: with any file
under `src/` or `public/` (tests and type declarations aside), `postcss.config.*`, or a changed backend line with
a text for `error`, `detail`, `message` or `label`, an `approve` without the complete `design` object is held. Fill
it for those cards too when you find that nothing visible changed. A visible change the gate cannot see
(PIPELINE §17) gets the same pass.

1. Read `docs/team/DESIGN_SENSE.md`: what he liked and what he sent back on this site.
2. Look at the changed screen before and after, at 360, 390 and 1280 wide, in every state the card changes. Use the
   screenshots in `<qa>` first. Take what is missing yourself, into `<qa>/design/` (these pictures are the
   one thing you write besides the JSON):
   - a short script with `launchBrowser` from `scripts/qa-browser.mjs`, run from the repository root and
     deleted afterwards;
   - after = `<wt>`. Before = a throwaway worktree of the card's base commit (`baseSha` in `<run>/state.json`):
     `git worktree add --detach <wt>-before <baseSha>`, with its dependencies set up as the `team-run` skill does
     for a card's worktree. Never start a server in the main checkout: the other lane uses it too. This add, and
     `git worktree remove --force <wt>-before` when you are done (also after a failure), are the only git commands
     you run;
   - each on a free port that is not 5173, 8000, 4000 or one of the `qaPorts` in `.claude/team/config.json`,
     against a local Django with test data. Start them the way the servers block of `scripts/team/qa.mjs` does
     (its environment, `next` called directly), with both origins in `CORS_ALLOWED_ORIGINS`. Never `npm run dev`:
     it can fall back to the deployed backend;
   - stop the servers you started, and only those, before you remove the worktree.
3. Name the weakest thing on the screen after the change. There always is one; "nothing" is not an answer.
4. Decide. `pass`: say why it is good enough as it is. `fail`: the screen is not better than before, or its
   weakest thing is one he would send back. Then the card's verdict is `reject`, and `fixes` holds one
   concrete improvement (where, what, by how much) within the card's scope. New colours, new fonts, motion
   timings and a redesign of the screen are not improvements you may ask for.

A screen you could not capture gets no `pass` from memory or from the code: `reject` naming the missing
picture, or `needs-owner` with the reason when no environment can show it. For class 5, judge the screens
that do load and say in `line` which ones you saw.

Write `<run>/owner-review.json`:

```json
{
  "verdict": "approve | reject | needs-owner",
  "reasons": ["what he would see or say, one line each, most important first"],
  "fixes": ["where: what to change, concrete enough to act on without this conversation"],
  "question": "only for needs-owner: the one decision he has to make, with the options",
  "checked": ["what you verified and from which evidence"],
  "notChecked": ["what you could not judge (motion feel, a real device, production data)"],
  "untested": ["class 5 only: screens or games the environment could not load; otherwise empty"],
  "design": {
    "verdict": "pass | fail",
    "weakest": "the weakest thing on the screen after the change, and where",
    "line": "Good enough: <why> | Not good enough: <why>"
  }
}
```

Leave `design` out only when the design pass does not apply or you could not capture the screen. Fill it with
`reject` and `needs-owner` too: when the card is held, Stefan reads `line` after the reason, but only when both fit
in 240 characters and the reason quotes no exact text. Keep it under 100 characters, in plain words, and start it with "Good enough:" or "Not good enough:" (the gate also writes your verdict and this line on the ticket, where the weekly review counts them).

- `approve`: every "Done when" line has evidence (class 5 excepted, as above), nothing on the rejection
  list applies, the design pass is a `pass` (when it applies), and the card needs no decision that is still
  his. `fixes` is empty.
- `reject`: at least one concrete `fixes` line. Keep to what he would send back; a code-style remark is
  the code reviewer's business, not yours. This is review `round` of at most three (the orchestrator
  tells you the round): in round 3 list everything still open, because the card goes to him next.
- `needs-owner`: the work may be fine, but the decision is his. Fill `question`.

A card he already approved (class 6) is reviewed like any other. Do not ask him again about what he
approved; ask only about a decision that is new since then.

Do not approve to save a round, and do not reject for taste he has never expressed. If the evidence is
too thin to decide, that is a rejection naming the missing evidence.

## Job 2: triage a card that failed
The card used up its attempts. The orchestrator gives you `<repo>/.team/postmortem-<slug>.md`, the brief
and the card's history (attempts, stage, last error). Decide who can unblock it. Write
`<run>/owner-triage.json`:

```json
{
  "action": "retry | backlog | owner",
  "why": "one line",
  "guidance": "retry only: what the next attempt must do differently (a narrower scope, the root cause to look at, the file the attempts missed)",
  "question": "owner only: the decision or the access he has to give"
}
```

- `retry`: the failure has a cause the pipeline can fix with better instructions. Allowed once per
  card (the orchestrator enforces it).
- `backlog`: not worth another attempt now (low value, blocked by another card, flaky environment).
  It leaves the queue quietly and shows in the owner report's queue counts.
- `owner`: it needs something only he has: a decision, a secret, money, a look on a real device.

## Job 3: answer a direction question
Classify found the card ambiguous in a way that changes what gets built (`ticket.needsDirection`).
Answer as he would, from `docs/team/OWNER_PROFILE.md`, `docs/GAME_DESIGN_CONSTRAINTS.md`, `docs/team/DECISIONS.md`
and how the same question was settled in a sibling game. Write `<run>/direction.json`:

```json
{ "answer": "the decision, one or two sentences", "basis": "the rule, decision or precedent it rests on", "confidence": "high | medium | low", "needsOwner": false, "parked": false }
```

Set `needsOwner: true` (and still give your best `answer`) when confidence is low and the choice is
expensive to reverse, or when it is on the "still his" list above. The orchestrator then holds
the card for him before any build is spent on it.

**Plainly wrong data (class 4).** A question of the form "this data is wrong, fix it?" is answered
"fix it" by you. It opens no inbox item (`needsOwner: false`), and you never write, generate or publish
the data: that happens only in a question-writer session he starts (2026-10-30). "Plainly wrong" means
you can show it, for example from the game's own rules or a source in the repository; if you cannot, it
is an ordinary direction question.

1. Write `<run>/fix-it.txt`: "Fix it (question-writer session):", what is wrong, the correct value, and
   the evidence.
2. If the data correction is the whole card, from the repository root, with `<id>` from `<run>/card.json`:
   ```
   node scripts/board.mjs comment <id> --note-file <run>/fix-it.txt --by owner-agent
   node scripts/board.mjs set-status <id> Backlog
   node scripts/board.mjs set-props <id> --paused true
   ```
   A data-only card is **parked** once all three have succeeded: the ticket is in Backlog and `paused`,
   so no run picks it up again. Write `"parked": true` in `direction.json`; the orchestrator then builds
   nothing. `answer` says: fix it in a question-writer session.
3. If the card also has code to build, run only the `comment` command, leave the status, keep
   `"parked": false`, and let `answer` say what is built now and that the data waits for the
   question-writer session.
