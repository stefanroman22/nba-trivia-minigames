// The game list with the facts the shell shows, read from src/utils/GameUtils.tsx (images and JSX keep Node from
// importing it), joined with src/utils/gameContext.ts.
import { readFileSync } from "node:fs";
import { src } from "./ts-imports.mjs";

export function parseGames(text = readFileSync(new URL("../../../src/utils/GameUtils.tsx", import.meta.url), "utf8")) {
  const blocks = text.slice(text.indexOf("export const games")).split(/\n {2}\{\n(?= {4}id: ")/).slice(1);
  const pick = (b, re) => re.exec(b)?.[1];
  return blocks.map((b) => ({
    id: pick(b, /^ {4}id: "([^"]+)"/m),
    name: pick(b, /^ {4}name: "([^"]+)"/m),
    pointsPerCorrect: Number(pick(b, /^ {4}pointsPerCorrect: (\d+)/m)),
    maxPoints: Number(pick(b, /^ {4}maxPoints: (\d+)/m)),
    roundsLabel: pick(b, /^ {4}roundsLabel: "([^"]+)"/m),
    hidden: /^ {4}hidden: true/m.test(b) || undefined,
    difficulties: /^ {4}difficulties: \[/m.test(b) ? [...b.matchAll(/\{ key: "(\w+)", label: "(\w+)" \}/g)].map((m) => ({ key: m[1], label: m[2] })) : undefined,
  }));
}

export async function gamesWithContext() {
  const { GAME_CONTEXT, gameFacts } = await src("utils/gameContext.ts");
  return parseGames().filter((g) => g.id !== "coming-soon").map((g) => ({ ...g, context: GAME_CONTEXT[g.id], facts: gameFacts(g) }));
}
