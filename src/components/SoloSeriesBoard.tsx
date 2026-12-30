import "../styles/Series.css";
import { seriesDone, seriesTotal, type SoloSeries } from "../utils/soloSeries";
import { standingsText } from "../utils/seriesView";
import type { Game } from "../types/types";
import AnimatedNumber from "./motion/AnimatedNumber";
import LevelTag from "./LevelTag";
import { ScoreActions } from "./ScorePanel";

/** A solo series between two games (only after one would not load) or finished: the total, and every game's points. */
export default function SoloSeriesBoard({ series, best, onClose }: { series: SoloSeries<Game>; best: number | null; onClose: () => void }) {
  const done = seriesDone(series);
  const total = seriesTotal(series);
  return (
    <div className="om-stage om-stage--results">
      {done
        ? <h2 className="font-display om-headline is-win">Series finished</h2>
        : <span className="om-eyebrow">{standingsText(series.plan.length - series.results.length)}</span>}
      <div className="sb is-solo">
        <div className="sb-total is-lead">
          <span className="sb-pts tnum font-display"><AnimatedNumber value={total} /></span>
          <span className="sb-wins tnum">out of {series.plan.length * 100} points</span>
          {done && <span className="sb-who">{best === null ? "Your first result to beat" : total > best ? `New best! It was ${best}` : `Your best: ${best}`}</span>}
        </div>
        <ol className="sb-games" aria-label="Games of this series">
          {series.plan.map((g, i) => (
            <li key={i} className={`sb-game${i > series.results.length ? " is-later" : ""}`}>
              <span className="sb-n tnum">{i + 1}</span>
              <span className="sb-name">{g.game.name}</span>
              <LevelTag level={g.level ?? null} />
              <span className="sb-res tnum">{series.results[i]}</span>
            </li>
          ))}
        </ol>
      </div>
      <ScoreActions onClose={onClose} />
    </div>
  );
}
