---
name: game-gap-finder
description: Use when Stefan wants a Swish Quest game checked for gaps, problems or possible improvements ("run the game gap finder on Wordle", "check Career Path for gaps", "what can be better in Who Are Ya"). Reviews one game in every way it can be played and gives one report with each finding before and after the fix and a Yes/No and comment for Stefan to fill in. Proposes only. Also use when Stefan has answered such a report.
---

# Game gap finder

One game in, one report out. Findings are proposals: nothing in the game changes until Stefan picks.

| Step | Who | Model (Stefan, 2027-01-01) |
|---|---|---|
| Analysis: play every way, find and prove | `game-gap-finder` | opus |
| Fix and picture for findings marked `complex` | `game-gap-designer` | spawn with `model: "fable"` |
| Fix and picture for all others | `game-gap-designer` | opus |
| Check and report | this session | - |

1. **Game.** Match his words to an id in `src/utils/gameContext.ts`. Two games: two runs, one after the other (they share ports).
2. **Run dir.** `.game-gaps/<game>-<date>/` (not committed: the repository is public). Put in `brief.md`: the game id, what earlier
   reviews and project notes already found, fixed or had declined about this game and about online play, and Stefan's screen
   preferences. Without it the agent reports things he already decided.
3. **Analyse.** Spawn the finder with the run dir. When it is back, read `findings.json` and check the high ones yourself: open the
   picture, follow the steps or read the code. Take out what does not hold.
4. **Fix.** Spawn the two designers, each with its own ids and its own `fixes-<name>.json`; skip an empty group. They can run together when
   each has its own copy and servers: `git worktree add --detach <run dir>/wt-<name> HEAD`, copy `node_modules`, `multiplayer_server/node_modules`
   and `public/data` into it (`cp -al` is quick; a link breaks `next dev`), then `stack.mjs start --web 5273 --django 8100 --socket 4100 --repo <copy>`.
   Tell them the ports, and to run scripts with `BASE=http://localhost:5273 UI_CHECK_REPO=<copy>`. Afterwards stop the servers and remove the copies.
5. **Report.** `node scripts/game-gaps/report.mjs <run dir>` checks the files and lengths and writes `report.html`: per finding the
   title, the impact, before and after, the fix in one sentence, Yes and No, and a comment field. Open it at 390 px and look at
   every pair: same moment, the change visible at that size, nothing important cut off. Shorten what needs a second reading.
6. **Hand over.** Publish `report.html` as an artifact (private to him) with the capability `db`; without it the page says that it cannot
   save. His taps and comments are saved at once in the collection `answers`: document `G01` = `{ "do": "yes" | "no" | "", "comment" }`.
   Check after publishing that you can list that collection. Give him the link and in two sentences what matters most. Nothing wakes you
   when he answers: ask him to write "done", and set a reminder to look yourself. A new version of the page keeps his answers, so never
   give an id to another finding.
7. **His answers.** Read `answers`. Comments go before the button: one that changes the fix is the order, one that asks something gets an
   answer. Yes is built like any other change (CLAUDE.md: shown first, pushed when he says so). No goes into the notes, so the next run
   leaves it out. No answer is not a yes: name those once.
