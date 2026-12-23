import type { Game } from "../types/types";

/** Server-rendered "How to play" text for a game page: the same intro and rules the (i) modal shows,
 *  so crawlers and AI answers can read them without JavaScript. Sits below the shell, never in the stage. */
export default function HowToPlay({ game }: { game: Game }) {
  return (
    <section className="how-to-play" aria-labelledby="how-to-play-title">
      <h2 id="how-to-play-title" className="how-to-play-head">{`How to play ${game.name}`}</h2>
      {game.intro ? <p className="how-to-play-intro">{game.intro}</p> : null}
      {game.rules.length > 0 ? (
        <ol className="how-to-play-rules">
          {game.rules.map((rule) => (
            <li key={rule.n}>{rule.t}</li>
          ))}
        </ol>
      ) : null}
      {game.maxPoints > 0 ? (
        <p className="how-to-play-scoring">
          {`Scoring: ${game.roundsLabel ?? "5 rounds"} · up to `}
          <span className="tnum">{game.maxPoints}</span> points
        </p>
      ) : null}
    </section>
  );
}
