---
name: assign-difficulty
description: Use when Stefan asks to give a Swish Quest game Easy / Medium / Hard levels, to label questions by difficulty, or to check, refine or correct the difficulty rules of a game that has them ("add difficulty to Who Are Ya", "are the levels right?", "Hard is too easy", "refine the rules", "/assign-difficulty career-path").
---

# Assign difficulty

You end with a level on every question of one game that matches how hard Stefan finds it, and a written guideline
that gives new questions their level without him. He labels as few questions as that takes: you choose which ones,
he says Easy, Medium or Hard, you find the reason behind his answers and apply it to the rest.

Two rules hold throughout. The meaning of a level comes only from Stefan's labels and words, never from your taste. A label he
gave is never changed by a rule; when the two differ, the rule is wrong or he changes the label himself.

This needs Stefan in the session. Running unattended, stop and say so.

## Tools

`npm run -s difficulty -- <command> <game>` (`scripts/difficulty/run.mjs`). It reads the live questions and writes nothing to production.

| Command | Gives |
|---|---|
| `context [game]` | what the game is: who can play, points, source, whether it has or suits levels, its rule and guide |
| `scan <game>` | every live question loaded; what each feature looks like; four examples |
| `ask <game> --axes a,b,c` | the questions to ask him, the minimum number, and the labeling page `.difficulty/<game>/label.html` |
| `save <game> <file>` | his pasted picks added to `scripts/difficulty/picks/<game>.txt` |
| `audit <game> --axes a,b,c` | counts per level, wrong patterns, and a hint: labels, guideline, both or nothing |

A feature is a fact about a question that could decide its level (season, fame of the answer). An axis is a feature
you think does. `--features <file>` adds features you computed, `--levels <file>` audits a draft rule's levels.

Start with `context <game>`. No level fits a daily game everyone shares, a vote, or a pool too small for 20 games per
level: tell him why and stop. No levels yet: **Create**. Levels exist: **Refine**.

## Create

1. **Read the questions.** Run `scan`, then read at least 40 questions across the range in
   `.difficulty/<game>/items.json`, and `references/games/<slug>.md` in the `nba-question-writer` skill. List what could make one hard.
2. **Choose the axes.** Two to four, the most important first, that do not repeat each other (fame and All-Star
   count are one axis). A reason nothing measures becomes a new feature: in `scripts/difficulty/lib/load.mjs` when it
   comes from the question, else through `--features`.
3. **Ask.** Run `ask` and read the chosen questions; a broken or unclear one is a finding for him, not a label. Send him the page
   (`SendUserFile` with `display: render`) and tell him the minimum, that extra ones are ready behind it and help,
   and to paste the copied picks (he can copy halfway and go on later). Do not tell him which level you expect.
4. **Save and look.** Put the paste in a file, run `save`, then `ask` again. It says how well the picks predict each other and
   how much of the game could still go either way. Agreement under about 80% means an axis is missing: compare
   questions that look alike but got different labels, and read his notes. Ask him about a pair only when you cannot find the reason.
5. **Ask again, smaller.** When `ask` gives a next set, send it. Stop when it says no question is worth asking, or
   after the second extra round. Usual total: 25 to 60 labels.
6. **Write the guideline** from `nba-question-writer/references/difficulty/_template.md` to
   `nba-question-writer/references/difficulty/<slug>.md`: what decides, then per level the signals with the pick that
   shows each, clear examples, near misses, the border. A reason that rests on one pick is written as such.
7. **Write the rule** as code that follows the guideline line by line, in words a person can check; never ship the
   tool's model. Run it on his picks first: every one must land on its level. A pick it misses is
   a missing reason or a named exception, not something to drop.
8. **Check the result.** Run `audit` with the rule's levels through `--levels`. No level below 15% or above 60% of
   the questions or under 20 games, or he accepts that number. Read 20 random questions with their level yourself.
9. **Show him** the guideline in a few lines, the counts per level and five questions of each. A correction is a new pick: save it and
   go back to the rule. Then ask for the go.
10. **Apply** (below), and set the game's `difficulty` in `src/utils/gameContext.ts` to `served` with its rule and guide.

## Refine

1. Read the guideline and the rule, then run `audit` on the axes the guideline names.
2. Look for these patterns, and read the questions behind each before believing it:
   - his pick and the level differ: the rule is wrong
   - levels his picks point away from, or a level nobody would defend when you read it
   - a group of questions without any pick, or a rule that rests on one pick
   - a level that is too small or too large, or that grows on its own with each new season
   - picks that do not fit his others: a missing reason
   - a kind of question that did not exist when the guideline was written
3. Decide what is needed; the hint is a start, the decision is yours.
   - **Nothing:** say so with the numbers. Do not invent work.
   - **Guideline only:** the picks already answer it. Propose each change as: what is wrong, the new line, which
     and how many questions move from which level to which. Work it out with him.
   - **New labels:** no pick answers it. Run `ask`; it takes the stored picks into account, so the set is smaller than a first one. To
     ask only about one group, pass a feature that marks the group as the first axis. Then steps 4 to 10 of Create.
4. Report before you change anything: the counts per level, the patterns found with an example each, and your proposal.
   Change the guideline and the rule together, after his yes.

## Apply

| The game's questions | Where the level lives |
|---|---|
| Question bank (`tictactoe`, `career-path`, `who-are-ya`) | a label with a reason per question: labels payload, dry run, his go, apply, publish (`nba-question-writer/references/production.md`). `apply` stores every label as `rule` and keeps the ones Stefan set in the admin panel. The reason is the guideline line, or "Stefan's pick" for a question he labeled |
| Published as whole records (`series-winner`, `guess-mvps`, `starting-five`, `fan-favorites`) | computed from the record in the client, like `src/utils/seriesDifficulty.ts`, with a test that holds the rule to all his picks (`scripts/test-series-difficulty.mjs`). A new record gets its level at once |

Players see levels only after a code change. It follows the repo's shipping rules, and `docs/GAME_DESIGN_CONSTRAINTS.md`
and `docs/games/DIFFICULTY_PLAN.md` come first:

- records: the game's `difficulties` in `src/utils/GameUtils.tsx`, its level function in `LEVEL_OF` (`src/utils/pool.ts`), and the
  level column in the admin panel (`levelOfRecord`, `src/components/admin/SeriesLevels.tsx`)
- question bank: `index_label` in `trivia/questions/games/<module>.py` as Tic-Tac-Toe does, the slug in
  `LABEL_GAMES` (`trivia/admin_questions.py`), and `difficulties`. Backend changes reach players only after his promote
- online rooms stay on all levels unless he asks
- points: every level pays the same unless he names points per level; then use the `game-points` skill
- a test that each level deals only its own questions, and the game's ui-check on all viewports

## Done when

- every live question has a level, and every stored pick has the level he gave it (`audit` shows no difference)
- the guideline, the rule and the picks file say the same, and `npm run lint` passes (`check:game-context` is part of it)
- he saw the counts and examples and said go; the report says what is live and what waits for his promote
