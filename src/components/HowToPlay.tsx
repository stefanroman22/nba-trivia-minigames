import { HOW_TO_PLAY, SECTION_RULES } from "../configurations/howToPlay";
import type { Game } from "../types/types";

const PARTS = ["example", "points", "tip"] as const;

/** Server-rendered "How to play" text for a game page: the intro and rules the (i) modal shows, some lines
 *  reworded for this section (SECTION_RULES), then its own example round, points and tip, all from
 *  configurations/howToPlay.ts and not in the modal, so crawlers and AI answers can read them without JavaScript.
 *  Sits below the shell, never in the stage. */
export default function HowToPlay({ game }: { game: Pick<Game, "id" | "name" | "intro" | "rules"> }) {
  const more = HOW_TO_PLAY[game.id];
  const reworded = SECTION_RULES[game.id];
  const intro = reworded?.intro ?? game.intro;
  // One closed row on a native <details>, so the text stays in the server HTML. It glides in CSS (MiniGame.css),
  // a deliberate exception to AutoHeight (UI-23): AutoHeight would make this a client component.
  return (
    <section className="how-to-play" aria-labelledby="how-to-play-title">
      <details className="how-to-play-details">
        <summary className="how-to-play-summary">
          <h2 id="how-to-play-title" className="how-to-play-head">{`How to play ${game.name}`}</h2>
          <svg className="how-to-play-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <div className="how-to-play-body">
          <div className="how-to-play-inner">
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
          </div>
        </div>
      </details>
    </section>
  );
}
