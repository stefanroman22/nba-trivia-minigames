// Claude Code hook (.claude/settings.json, PostToolUse on Edit and Write): after an edit to a game's scoring, the copies
// of its points are rewritten (npm run points:sync) and whatever is left to fix goes back to Claude. Any other file: nothing.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const file = String(JSON.parse(readFileSync(0, "utf8") || "{}").tool_input?.file_path ?? "").replace(/\\/g, "/");
const m = /^(.*)\/src\/utils\/(gameScoring|whoWouldWinPoints|GameUtils|gameContext)\.tsx?$/.exec(file);
if (m) {
  // The checkout the edited file is in, which can be another worktree than the session's.
  const r = spawnSync(process.execPath, ["scripts/check-game-points.mjs", "--sync"], { cwd: m[1], encoding: "utf8" });
  if (r.status !== 0) {
    console.error(`${r.stdout}${r.stderr}`.slice(0, 3000));
    process.exit(2); // shown to Claude
  }
  if (r.stdout.includes("updated")) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: r.stdout.trim() } }));
}
