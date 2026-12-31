import "../../styles/Series.css";
import AnimatedNumber from "../motion/AnimatedNumber";
import CountdownBar from "./CountdownBar";
import PlayerName from "./PlayerName";
import { useMultiplayer, type LiveSeries } from "../../context/MultiplayerContext";
import LevelTag from "../LevelTag";
import type { SeriesRow } from "../../utils/seriesView";
import type { Difficulty } from "../../types/types";

/** The game about to be played: under the players' cards, and under the standings the time left until it starts. */
export function NextGame({ label, name, level, until = null }: { label?: string; name: string; level: Difficulty | null; until?: number | null }) {
  return (
    <div className="sb-next" role="status">
      {label && <span className="sb-next-lbl">{label}</span>}
      <LevelTag level={level} />
      <span className="sb-next-name font-display">{name}</span>
      {until !== null && <CountdownBar key={until} until={until} />}
    </div>
  );
}

/** The standings of a series: every player's points, best first, and the game that comes next. The games after that stay
 *  unknown (Stefan, 2026-12-30); at the end the list shows them all with their results. */
export default function SeriesBoard({ series, opponent, over = false }: { series: LiveSeries; opponent: string; over?: boolean }) {
  const { self } = useMultiplayer();
  // `over`: a series that ended early has no next game.
  const next = series.done || over ? null : series.games[series.at];
  const pair: SeriesRow[] = [{ ...series.you, you: true }, { ...series.them, username: opponent, you: false }];
  const rows = series.table ?? pair.sort((a, b) => b.points - a.points);
  const ahead = rows.length > 1 && rows[0].points > rows[1].points;
  return (
    <div className="sb">
      <ol className="sb-table" aria-label="Standings">
        {rows.map((r, i) => (
          <li key={r.you ? "you" : r.id ?? r.username ?? i} className={`sb-row${i === 0 && ahead ? " is-lead" : ""}`}>
            <span className="sb-name">
              <span><PlayerName name={(r.you && self?.username) || r.username || "Player"} /></span>
              {r.you && <span className="om-st-you">YOU</span>}
            </span>
            <span className="sb-pts tnum font-display"><AnimatedNumber value={r.points} /></span>
          </li>
        ))}
      </ol>
      {series.done && (
        <ol className="sb-games" aria-label="Games of this series">
          {series.games.map((g, i) => (
            <li key={i} className="sb-game">
              <span className="sb-n tnum">{i + 1}</span>
              <span className="sb-name">{g.name}</span>
              <LevelTag level={g.level} />
              <span className="sb-res tnum">
                {g.result && series.table ? (
                  <b className={g.result.winner === "you" ? "is-win" : undefined}>
                    {g.result.winner === "you" ? "You" : g.result.winner === "tie" ? "Draw" : <PlayerName name={g.result.winnerName ?? "Player"} />}
                  </b>
                ) : g.result && (
                  <>
                    <b className={g.result.winner === "you" ? "is-win" : undefined}>{g.result.you}</b>
                    {" : "}
                    <b className={g.result.winner === "them" ? "is-win" : undefined}>{g.result.them}</b>
                  </>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {next && <NextGame label="Next game" name={next.name} level={next.level} until={series.nextAt} />}
    </div>
  );
}
