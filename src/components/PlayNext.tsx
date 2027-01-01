import { PLAY_NEXT } from "../configurations/playNext";
import { games } from "../utils/GameUtils";
import AppLink from "./AppLink";

/** Two similar games and why, under a game's own page: always open, real links in the server HTML. */
export default function PlayNext({ gameId }: { gameId: string }) {
  const picks = PLAY_NEXT[gameId];
  if (!picks) return null;
  return (
    <section className="play-next" aria-labelledby="play-next-title">
      <h2 id="play-next-title" className="play-next-head">Play next</h2>
      <ul className="play-next-list">
        {picks.map(({ before, to, after }) => (
          <li key={to}>{before}<AppLink href={to}>{games.find((g) => g.urlPath === to)?.name}</AppLink>{after}</li>
        ))}
      </ul>
    </section>
  );
}
