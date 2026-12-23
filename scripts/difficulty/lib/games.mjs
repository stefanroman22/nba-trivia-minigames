// The game list as the app has it (src/utils/GameUtils.tsx), joined with src/utils/gameContext.ts.
import { src } from "./ts-imports.mjs";

export async function gamesWithContext() {
  const { games } = await src("utils/GameUtils.tsx");
  const { GAME_CONTEXT, gameFacts } = await src("utils/gameContext.ts");
  return games.filter((g) => g.id !== "coming-soon").map((g) => ({ ...g, context: GAME_CONTEXT[g.id], facts: gameFacts(g) }));
}
