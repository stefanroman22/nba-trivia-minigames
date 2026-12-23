/** What a game is, at the top of its admin card: who can play, points, questions and difficulty (utils/gameContext.ts). */
import { gameFacts } from "../../utils/gameContext";
import type { Game } from "../../types/types";

export default function GameFacts({ game }: { game: Game }) {
  const facts = gameFacts(game);
  if (!facts.length) return null;
  return (
    <dl className="admin-facts">
      {facts.map((f) => (
        <div key={f.label} className="admin-fact">
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
