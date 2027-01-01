---
name: game-gap-finder
description: Use when Stefan wants a Swish Quest game checked for gaps, problems or possible improvements ("run the game gap finder on Wordle", "check Career Path for gaps", "what can be better in Who Are Ya"). Reviews one game in every way it can be played and gives one report with each finding as it is now and as it would look after the fix. Proposes only.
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
4. **Fix.** Spawn the two designers, each with its own ids and its own `fixes-<name>.json`. If one group is empty, skip it.
   They can run together when neither needs the other's ports; give the second one its own (`stack.mjs --web 5273`).
5. **Report.** `node scripts/game-gaps/report.mjs <run dir>` checks the files and writes `report.html`: one file with the pictures
   in it, made for a phone. Open it at 390 px and look at every picture pair: same screen, the change visible, nothing cut off.
6. **Hand over.** Give him the report and, in the message, the few findings that matter most with your advice on which to do
   first. Then wait for his pick. What he picks is built like any other change (CLAUDE.md: shown first, pushed when he says so).
   What he declines goes into the notes, so the next run leaves it out.
