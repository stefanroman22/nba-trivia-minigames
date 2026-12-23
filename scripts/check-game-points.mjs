// Every place that states what a game pays says the same as the code (part of `npm run lint`):
//   npm run check:game-points             all games
//   npm run check:game-points -- <game>   one game, with what it pays and every place that states it
// The truth is what the app itself runs: the Game entries (src/utils/GameUtils.tsx) and the scoring rules
// (src/utils/gameScoring.ts, whoWouldWinPoints.ts). The list of places, and what to do when one is wrong, is the
// game-points skill (.claude/skills/game-points/SKILL.md).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { awardRules } from "./logic-check/lib/awarding.mjs";
import { gamesWithContext } from "./difficulty/lib/games.mjs";
import { src } from "./difficulty/lib/ts-imports.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const S = await src("utils/gameScoring.ts");
const W = await src("utils/whoWouldWinPoints.ts");

/** Right answers in a perfect game, for a game that pays a fixed number per right answer. */
const ANSWERS = { "series-winner": S.SERIES_ROUNDS, "name-logo": 5, "guess-mvps": 5, "starting-five": 5 };
/** Games with their own formula: its maximum, and every number a text about the game may use. */
const FORMULA = {
  tictactoe: { max: S.TTT_SOLO_MAX, says: [S.TTT_CELL_POINTS, S.TTT_CLEAR_BONUS, 180, 45] }, // online draw and loss
  wordle: { max: S.wordlePoints(0, false), online: S.wordlePoints(0, true), says: [S.wordlePoints(0, true), S.WORDLE_SOLO_PER_GUESS, S.WORDLE_ONLINE_PER_GUESS] },
  "fan-favorites": { max: S.FAN_FAVORITES_MAX, says: [] },
  "career-path": { max: S.CAREER_PATH_MAX, says: [S.CAREER_PATH_COST, S.CAREER_PATH_MIN] },
  "who-are-ya": { max: S.WHO_ARE_YA_MAX, says: [S.WHO_ARE_YA_COST] },
  contexto: { max: S.CONTEXTO_MAX, says: [S.CONTEXTO_COST, S.CONTEXTO_MIN] },
  "who-would-win": { max: W.WWW_MAX_POINTS, says: [W.WWW_POINTS_MAJORITY, W.WWW_POINTS_MINORITY] },
};

/** Numbers a text gives as points: "20 points", "10 to 40 points", "+50 pts", "−40 per wrong guess". */
function pointsIn(text) {
  const out = [];
  for (const m of text.matchAll(/(\d[\d,]*)(?:\s*(?:to|or|-|–|\/)\s*(\d[\d,]*))?(?:\s*(?:\/\s*(\d[\d,]*)))?\s*(?:<\/?strong>)?\s*(?:points?|pts)\b(?! per game)/gi)) out.push(m[1], m[2], m[3]);
  for (const m of text.matchAll(/(?:minus|[−-])\s?(\d+)\s+(?:per|for each)\b/gi)) out.push(m[1]);
  return out.filter(Boolean).map((n) => Number(n.replace(/,/g, "")));
}

// Files that describe the app as it is now. Histories, old designs, test samples and other games' numbers are not read.
const SCAN = ["CLAUDE.md", "README.md", "docs", ".claude", "src", "scripts/ui-check", "scripts/logic-check", "multiplayer_server/src", "backend/trivia", "backend/users"];
const SKIP = /(^|\/)(fixtures|designs|notes|superpowers|migrations|tests|data|data_static|node_modules)\/|DECISIONS\.md|RETRO\.md|DIFFICULTY_PLAN\.md|research\.md|\/test_|\.test\.|owner-actions|competitors|advisories\.mjs/;
const TEXT = /\.(md|tsx?|mjs|js|py)$/;

const only = process.argv[2];
const games = (await gamesWithContext()).filter((g) => !g.hidden);
if (only && !games.some((g) => g.id === only)) {
  console.error(`no visible game "${only}": ${games.map((g) => g.id).join(", ")}`);
  process.exit(1);
}
const caps = awardRules(read("backend/trivia/awarding.py"))?.perGame ?? {};
const awarding = read("backend/trivia/awarding.py");
const relay = read("multiplayer_server/src/index.js");
const turnGames = read("multiplayer_server/src/turnGames.js");
const masterPlan = read("docs/games/MASTER_PLAN.md").split("\n");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...SCAN], { cwd: root, encoding: "utf8", maxBuffer: 32e6 })
  .split("\n").filter((f) => TEXT.test(f) && !SKIP.test(f) && f !== "src/utils/GameUtils.tsx");
const lines = files.flatMap((file) => {
  try {
    return read(file).split("\n").map((text, k) => ({ file, line: k + 1, text }));
  } catch {
    return []; // deleted, not yet committed
  }
});

const problems = [];
for (const g of games) {
  const bad = (where, what) => { if (!only || only === g.id) problems.push(`${g.id}: ${where}: ${what}`); };
  const formula = FORMULA[g.id];
  const levels = (g.difficulties ?? []).filter((d) => d.points);
  const answers = ANSWERS[g.id];
  if (!formula && !answers) { bad("scripts/check-game-points.mjs", "add the game to ANSWERS or FORMULA"); continue; }

  // 1. The entry itself.
  const max = formula ? formula.max : Math.max(g.pointsPerCorrect, ...levels.map((d) => d.points)) * answers;
  if (g.maxPoints !== max) bad("src/utils/GameUtils.tsx", `maxPoints is ${g.maxPoints}, the scoring pays at most ${max}`);
  if (levels.length && levels.length !== g.difficulties.length) bad("src/utils/GameUtils.tsx", "some levels have points and others have none");
  const says = new Set([0, max, ...(formula ? formula.says : [g.pointsPerCorrect]), ...levels.flatMap((d) => [d.points, d.points * answers])]);

  // 2. What the player reads.
  const texts = { rules: g.rules.map((r) => r.t).join(" "), instruction: g.instruction, seoDescription: g.seoDescription ?? "", description: g.description, intro: g.intro };
  for (const [name, text] of Object.entries(texts)) {
    for (const n of pointsIn(text)) if (!says.has(n)) bad(`src/utils/GameUtils.tsx ${name}`, `says ${n} points; the game pays ${[...says].join(", ")}`);
  }
  for (const name of ["rules", "instruction"]) {
    if (levels.length) {
      for (const d of levels) if (!new RegExp(`\\b${d.points}\\b[^.]{0,40}\\bon ${d.label}\\b`).test(texts[name])) bad(`src/utils/GameUtils.tsx ${name}`, `does not say "${d.points} ... on ${d.label}"`);
      if (!new RegExp(`\\b${max}\\b`).test(texts[name])) bad(`src/utils/GameUtils.tsx ${name}`, `does not say the most a game can pay (${max})`);
    }
  }
  if (!pointsIn(`${texts.rules} ${texts.instruction}`).length) bad("src/utils/GameUtils.tsx rules", "do not say what the game pays");

  // 3. The servers: a lower cap silently takes points away.
  if (caps[g.id] !== max) bad("backend/trivia/awarding.py GAME_MAX_POINTS", `caps the game at ${caps[g.id]}, it pays up to ${max}`);
  if (formula?.online && !new RegExp(`MATCH_MAX_POINTS = \\{[^}]*"${g.id}": ${formula.online}\\b`).test(awarding)) bad("backend/trivia/awarding.py MATCH_MAX_POINTS", `should cap online play at ${formula.online}`);
  const relayMax = Number(/const MAX_SCORE = (\d+)/.exec(relay)?.[1]);
  if (!(relayMax >= max)) bad("multiplayer_server/src/index.js MAX_SCORE", `is ${relayMax}, below ${max}`);
  if (g.id === "tictactoe" && Number(/TTT_WIN_SCORE = (\d+)/.exec(turnGames)?.[1]) !== max) bad("multiplayer_server/src/turnGames.js TTT_WIN_SCORE", `is not ${max}`);

  // 4. The game list in the docs.
  const row = masterPlan.find((l) => l.includes(`| ${g.urlPath} |`));
  const listed = row?.split("|")[6]?.match(/\d+/)?.[0];
  if (!(g.id === "tictactoe" ? row?.includes(String(max)) : Number(listed) === max)) bad("docs/games/MASTER_PLAN.md status table", `says ${row ? row.split("|")[6].trim() : "nothing"}, the most is ${max}`);

  // 5. Everywhere else a line names the game and gives points.
  const named = new RegExp(`${g.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|(?<![\\w-])${g.id}(?![\\w-])`);
  const own = new RegExp(`references/games/${g.id}\\.md$|references/difficulty/${g.id}\\.md$|ui-check/games/${g.id}\\.mjs$`);
  const others = games.filter((o) => o !== g).map((o) => o.name);
  for (const l of lines) {
    if (!(own.test(l.file) || (named.test(l.text) && !others.some((o) => l.text.includes(o))))) continue;
    const found = pointsIn(l.text);
    for (const n of found) if (!says.has(n)) bad(`${l.file}:${l.line}`, `says ${n} points; the game pays ${[...says].join(", ")}`);
    if (only === g.id && found.length) console.log(`  states it: ${l.file}:${l.line}  ${l.text.trim().slice(0, 110)}`);
  }
  const adapter = lines.find((l) => l.file === `scripts/ui-check/games/${g.id}.mjs` && /^ {2}pointsPerCorrect: \d+/.test(l.text));
  if (adapter && (levels.length || Number(/\d+/.exec(adapter.text)[0]) !== g.pointsPerCorrect)) bad(`${adapter.file}:${adapter.line}`, `pointsPerCorrect is ${/\d+/.exec(adapter.text)[0]}`);
  if (only === g.id) console.log(`${g.name}: ${g.facts.find((f) => f.label === "Points").value}`);
}

if (problems.length) {
  console.error(`check:game-points\n  ${problems.join("\n  ")}\nFix them with the game-points skill (.claude/skills/game-points/SKILL.md).`);
  process.exit(1);
}
console.log(`check:game-points: ok (${only ?? `${games.length} games`})`);
