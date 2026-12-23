// Every game has an entry in src/utils/gameContext.ts and it matches the game (part of `npm run lint`):
//   npm run check:game-context
import { existsSync } from "node:fs";
import { gamesWithContext } from "./difficulty/lib/games.mjs";
import { src } from "./difficulty/lib/ts-imports.mjs";

const { GAME_CONTEXT } = await src("utils/gameContext.ts");
const games = await gamesWithContext();
const problems = [];
for (const g of games) {
  const c = g.context;
  if (!c) { problems.push(`${g.id}: no entry in GAME_CONTEXT`); continue; }
  const served = c.difficulty.status === "served";
  if (served !== !!g.difficulties) problems.push(`${g.id}: gameContext says difficulty "${c.difficulty.status}" but GameUtils ${g.difficulties ? "has" : "has no"} difficulties`);
  if (served) for (const k of ["rule", "guide"]) if (!existsSync(new URL(`../${c.difficulty[k]}`, import.meta.url))) problems.push(`${g.id}: ${k} file ${c.difficulty[k]} does not exist`);
}
for (const id of Object.keys(GAME_CONTEXT)) if (!games.some((g) => g.id === id)) problems.push(`${id}: in GAME_CONTEXT but not a game`);
if (games.length < 11) problems.push(`only ${games.length} games read from GameUtils.tsx: its layout changed, fix scripts/difficulty/lib/games.mjs`);
if (problems.length) {
  console.error(`check:game-context\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`check:game-context: ok (${games.length} games, ${games.filter((g) => g.difficulties).length} with levels)`);
