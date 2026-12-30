import type { ReactNode } from "react";
import "../../styles/Series.css";
import AnimatedNumber from "../motion/AnimatedNumber";
import CountdownBar from "./CountdownBar";
import PlayerName from "./PlayerName";
import type { LiveSeries } from "../../context/MultiplayerContext";
import LevelTag from "../LevelTag";
import type { SeriesTotals } from "../../utils/seriesView";

/** The standings of a series: both totals, every game with its level and result, and the game that comes next. */
export default function SeriesBoard({ series, opponent }: { series: LiveSeries; opponent: string }) {
  const next = series.done ? null : series.games[series.at];
  const ahead = Math.sign(series.you.points - series.them.points);
  return (
    <div className="sb">
      {series.table ? (
        <ol className="sb-table" aria-label="Standings">
          {series.table.map((r, i) => (
            <li key={r.id ?? r.username ?? i} className={`sb-row${i === 0 ? " is-lead" : ""}`}>
              <span className="sb-n tnum">{i + 1}</span>
              <span className="sb-name">{r.you ? "You" : <PlayerName name={r.username ?? "Player"} />}</span>
              <span className="sb-wins">{r.wins} won</span>
              <span className="sb-pts tnum font-display"><AnimatedNumber value={r.points} /></span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="sb-totals">
          <Total name="You" totals={series.you} lead={ahead > 0} />
          <Total name={<PlayerName name={opponent} />} totals={series.them} lead={ahead < 0} />
        </div>
      )}
      <ol className="sb-games" aria-label="Games of this series">
        {series.games.map((g, i) => (
          <li key={i} className={`sb-game${g.result ? "" : i === series.at ? " is-next" : " is-later"}`}>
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
      {next && (
        <div className="sb-next" role="status">
          <span className="sb-next-lbl">Next game</span>
          <span className="sb-next-name font-display">{next.name}</span>
          {series.nextAt !== null && <CountdownBar until={series.nextAt} />}
        </div>
      )}
    </div>
  );
}

function Total({ name, totals, lead }: { name: ReactNode; totals: SeriesTotals; lead: boolean }) {
  return (
    <div className={`sb-total${lead ? " is-lead" : ""}`}>
      <span className="sb-who">{name}</span>
      <span className="sb-pts tnum font-display"><AnimatedNumber value={totals.points} /></span>
      <span className="sb-wins">{totals.wins} {totals.wins === 1 ? "game" : "games"} won</span>
    </div>
  );
}
