// Every place that states what a game pays says the same as the code:
//   npm run points:sync                   write the new points into the copies (server caps, game list, guides)
//   npm run check:game-points             fail when a place disagrees (part of `npm run lint`)
//   npm run check:game-points -- <game>   one game, with what it pays and every place that states it
// The truth is what the app itself runs: the Game entries (src/utils/GameUtils.tsx) and the scoring rules
// (src/utils/gameScoring.ts, whoWouldWinPoints.ts). The list of places, and what to do when one is wrong, is the
// game-points skill (.claude/skills/game-points/SKILL.md).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { awardRules } from "./logic-check/lib/awarding.mjs";
import { gamesWithContext } from "./difficulty/lib/games.mjs";
import { src } from "./difficulty/lib/ts-imports.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const S = await src("utils/gameScoring.ts");
const W = await src("utils/whoWouldWinPoints.ts");
const HOW_TO_PLAY_FILE = "src/configurations/howToPlay.ts";
const { HOW_TO_PLAY } = await src("configurations/howToPlay.ts");
const HOW_TO_PLAY_SOURCE = read(HOW_TO_PLAY_FILE);

/** Right answers in a perfect game, for a game that pays a fixed number per right answer. */
const ANSWERS = { "series-winner": S.SERIES_ROUNDS, "name-logo": S.ANSWERS_PER_GAME, "guess-mvps": S.ANSWERS_PER_GAME, "starting-five": S.ANSWERS_PER_GAME };
/** Games with their own formula: its maximum (online too, when that pays less), and every other number a text may use. */
const FORMULA = {
  tictactoe: { max: S.tttScore(S.TTT_CELLS, S.TTT_POINTS.hard), online: S.TTT_ONLINE.win, says: Object.values(S.TTT_ONLINE) },
  wordle: { max: S.wordlePoints(0, false), online: S.wordlePoints(0, true), says: [S.WORDLE_SOLO_PER_GUESS, S.WORDLE_ONLINE_PER_GUESS] },
  "fan-favorites": { max: S.FAN_FAVORITES_MAX, says: [] },
  "career-path": { max: S.CAREER_PATH_MAX, says: [S.CAREER_PATH_COST, S.CAREER_PATH_MIN] },
  "who-are-ya": { max: S.WHO_ARE_YA_MAX, says: [S.WHO_ARE_YA_COST] },
  contexto: { max: S.CONTEXTO_MAX, says: [S.CONTEXTO_COST, S.CONTEXTO_HINT_COST, S.CONTEXTO_MIN] },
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
const SKIP = /(^|\/)(fixtures|designs|reviews|notes|superpowers|migrations|tests|data|data_static|node_modules)\/|DECISIONS\.md|RETRO\.md|DIFFICULTY_PLAN\.md|research\.md|\/test_|\.test\.|owner-actions|competitors|advisories\.mjs/;
const TEXT = /\.(md|tsx?|mjs|js|py)$/;

const args = process.argv.slice(2);
const only = args.find((a) => !a.startsWith("--"));
const games = (await gamesWithContext()).filter((g) => !g.hidden);
if (only && !games.some((g) => g.id === only)) {
  console.error(`no visible game "${only}": ${games.map((g) => g.id).join(", ")}`);
  process.exit(1);
}

// ------------------------------------------------------------------ the copies that a sync writes
const factOf = (g) => g.facts.find((f) => f.label === "Points").value;
const maxOf = (g) => FORMULA[g.id]?.max ?? Math.max(g.pointsPerCorrect, ...(g.difficulties ?? []).map((d) => d.points ?? 0)) * ANSWERS[g.id];
const guideOf = (g) => `.claude/skills/nba-question-writer/references/games/${g.id}.md`;
const MASTER_PLAN = "docs/games/MASTER_PLAN.md";
const AWARDING = "backend/trivia/awarding.py";
/** A file with the current points written in: { file: new text }. */
function synced() {
  const out = {};
  const edit = (file, fn) => { out[file] = fn(out[file] ?? read(file)); };
  const cap = (table, id, n) => edit(AWARDING, (t) => t.replace(new RegExp(`(^${table} = \\{[^}]*"${id}": )\\d+`, "m"), `$1${n}`));
  for (const g of games) {
    if (!FORMULA[g.id] && !ANSWERS[g.id]) continue;
    cap("GAME_MAX_POINTS", g.id, maxOf(g));
    if (FORMULA[g.id]?.online) cap("MATCH_MAX_POINTS", g.id, FORMULA[g.id].online);
    edit(MASTER_PLAN, (t) => t.split("\n").map((l) => {
      const c = l.split("|");
      if (c[5]?.trim() !== g.urlPath) return l;
      c[6] = ` ${factOf(g)} `;
      return c.join("|");
    }).join("\n"));
    edit(guideOf(g), (t) => t.replace(/^\*\*Points:\*\* .*$/m, `**Points:** ${factOf(g)}.`));
  }
  return out;
}
if (args.includes("--sync")) {
  const changed = Object.entries(synced()).filter(([file, text]) => text !== read(file));
  for (const [file, text] of changed) writeFileSync(new URL(`../${file}`, import.meta.url), text);
  console.log(changed.length ? `points:sync: updated\n  ${changed.map(([f]) => f).join("\n  ")}` : "points:sync: nothing to update");
}

const caps = awardRules(read("backend/trivia/awarding.py"))?.perGame ?? {};
const awarding = read("backend/trivia/awarding.py");
const relay = read("multiplayer_server/src/index.js");
const turnGames = read("multiplayer_server/src/turnGames.js");
const masterPlan = read(MASTER_PLAN).split("\n");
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
  const max = maxOf(g);
  if (g.maxPoints !== max) bad("src/utils/GameUtils.tsx", `maxPoints is ${g.maxPoints}, the scoring pays at most ${max}`);
  if (levels.length && levels.length !== g.difficulties.length) bad("src/utils/GameUtils.tsx", "some levels have points and others have none");
  const says = new Set([0, max, ...(formula ? [formula.online ?? 0, ...formula.says] : [g.pointsPerCorrect]), ...levels.flatMap((d) => [d.points, S.levelPoints(g, d.key).max])]);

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

  // The longer "How to play" text: its points part is computed, never typed, and a game with levels names each one.
  const more = HOW_TO_PLAY[g.id]?.points;
  const typed = HOW_TO_PLAY_SOURCE.match(new RegExp(`^  "?${g.id}"?: \\{[\\s\\S]*?^    points:\\s*(.*)$`, "m"))?.[1].replace(/\$\{[^}]*\}/g, "").match(/\b[1-9]\d*\b/)?.[0];
  if (!more) bad(HOW_TO_PLAY_FILE, "has no points text for the game");
  if (typed) bad(HOW_TO_PLAY_FILE, `types the number ${typed} in the points text: compute it from src/utils/gameScoring.ts`);
  for (const d of more ? levels : []) if (!new RegExp(`\\b${d.points}\\b[^.]{0,40}\\bon ${d.label}\\b`).test(more)) bad(HOW_TO_PLAY_FILE, `does not say "${d.points} ... on ${d.label}"`);

  // 3. The servers: a lower cap silently takes points away.
  if (caps[g.id] !== max) bad("backend/trivia/awarding.py GAME_MAX_POINTS", `caps the game at ${caps[g.id]}, it pays up to ${max}: npm run points:sync`);
  if (formula?.online && !new RegExp(`MATCH_MAX_POINTS = \\{[^}]*"${g.id}": ${formula.online}\\b`).test(awarding)) bad("backend/trivia/awarding.py MATCH_MAX_POINTS", `should cap online play at ${formula.online}`);
  const relayMax = Number(/const MAX_SCORE = (\d+)/.exec(relay)?.[1]);
  if (!(relayMax >= max)) bad("multiplayer_server/src/index.js MAX_SCORE", `is ${relayMax}, below ${max}`);
  if (g.id === "tictactoe") {
    for (const [k, n] of Object.entries(S.TTT_ONLINE)) if (Number(new RegExp(`TTT_${k.toUpperCase()}_SCORE = (\\d+)`).exec(turnGames)?.[1]) !== n) bad("multiplayer_server/src/turnGames.js", `TTT_${k.toUpperCase()}_SCORE is not ${n} (TTT_ONLINE)`);
  }

  // 4. The game list and the question writer's guide: written by the sync.
  if (!masterPlan.some((l) => l.split("|")[5]?.trim() === g.urlPath && l.split("|")[6].trim() === factOf(g))) bad(MASTER_PLAN, `does not say "${factOf(g)}": npm run points:sync`);
  if (!read(guideOf(g)).includes(`**Points:** ${factOf(g)}.`)) bad(guideOf(g), `has no line "**Points:** ${factOf(g)}.": npm run points:sync`);

  // 5. Everywhere else a line names the game and gives points.
  const also = g.id === "tictactoe" ? "|Tic-Tac-Toe|TicTacToe" : "";
  const named = new RegExp(`${g.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|(?<![\\w-])${g.id}(?![\\w-])${also}`);
  const own = new RegExp(`references/games/${g.id}\\.md$|references/difficulty/${g.id}\\.md$|ui-check/games/${g.id}\\.mjs$`);
  const others = games.filter((o) => o !== g).map((o) => o.name);
  for (const l of lines) {
    if (!(own.test(l.file) || (named.test(l.text) && !others.some((o) => l.text.includes(o))))) continue;
    const found = pointsIn(l.text);
    for (const n of found) if (!says.has(n)) bad(`${l.file}:${l.line}`, `says ${n} points; the game pays ${[...says].join(", ")}`);
    if (only === g.id && found.length) console.log(`  states it: ${l.file}:${l.line}  ${l.text.trim().slice(0, 110)}`);
  }
  const adapter = lines.find((l) => l.file === `scripts/ui-check/games/${g.id}.mjs` && /^ {2}pointsPerCorrect: \d+/.test(l.text));
  if (adapter) bad(`${adapter.file}:${adapter.line}`, "writes its points as a number: import them from src/utils/gameScoring.ts");
  if (only === g.id) console.log(`${g.name}: ${factOf(g)}`);
}

if (problems.length) {
  console.error(`check:game-points\n  ${problems.join("\n  ")}\nFix them with the game-points skill (.claude/skills/game-points/SKILL.md).`);
  process.exit(1);
}
console.log(`check:game-points: ok (${only ?? `${games.length} games`})`);
