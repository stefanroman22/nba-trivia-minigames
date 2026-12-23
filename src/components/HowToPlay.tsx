import { HOW_TO_PLAY, SECTION_RULES } from "../configurations/howToPlay";
import type { Game } from "../types/types";

const PARTS = ["example", "points", "tip"] as const;

/** Server-rendered "How to play" text for a game page: the intro and rules the (i) modal shows, some lines
 *  reworded for this section (SECTION_RULES), then its own example round, points and tip, all from
 *  configurations/howToPlay.ts and not in the modal, so crawlers and AI answers can read them without JavaScript.
 *  Sits below the shell, never in the stage. */
export default function HowToPlay({ game }: { game: Game }) {
  const more = HOW_TO_PLAY[game.id];
  const reworded = SECTION_RULES[game.id];
  const intro = reworded?.intro ?? game.intro;
  return (
    <section className="how-to-play" aria-labelledby="how-to-play-title">
      <h2 id="how-to-play-title" className="how-to-play-head">{`How to play ${game.name}`}</h2>
      {intro ? <p className="how-to-play-intro">{intro}</p> : null}
      {game.rules.length > 0 ? (
        <ol className="how-to-play-rules">
          {game.rules.map((rule) => (
            <li key={rule.n}>{reworded?.[rule.n] ?? rule.t}</li>
          ))}
        </ol>
      ) : null}
      {more
        ? PARTS.map((part) => (
            <p key={part} className="how-to-play-more" data-part={part}>{more[part]}</p>
          ))
        : null}
    </section>
  );
}
