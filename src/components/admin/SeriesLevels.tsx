/**
 * Easy / Medium / Hard of Guess the Series Winner in the admin panel, read-only: the totals line of the game card
 * and the Level cell of its records. The level is the rule's (utils/seriesDifficulty.ts), the same one players get;
 * nothing is stored, so there is nothing to edit here.
 */
import { useEffect, useState } from "react";
import SwapText from "../motion/SwapText";
import { fetchWholePool } from "../../utils/pool";
import { seriesDifficulty } from "../../utils/seriesDifficulty";
import type { Difficulty, PlayoffSeries } from "../../types/types";
import { DIFFICULTY_LABEL } from "./questionsApi";

export function LevelTag({ level }: { level: Difficulty }) {
  return <span className={`admin-level admin-level--${level}`}>{DIFFICULTY_LABEL[level]}</span>;
}

/** "Easy 185 · Medium 472 · Hard 255" over every series the game deals from. */
export function SeriesLevelTotals() {
  const [text, setText] = useState("Counting…");

  useEffect(() => {
    let cancelled = false;
    fetchWholePool("playoff").then((res) => {
      if (cancelled) return;
      if (!res.success) return setText("Could not load the series");
      const n: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
      for (const s of res.data as PlayoffSeries[]) n[seriesDifficulty(s)] += 1;
      setText(`Easy ${n.easy.toLocaleString()} · Medium ${n.medium.toLocaleString()} · Hard ${n.hard.toLocaleString()}`);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="admin-section-label">Levels</div>
      <div className="admin-source">
        <div className="admin-source-row">
          <span className="admin-source-label tnum"><SwapText>{text}</SwapText></span>
          <span className="admin-source-meta">Set by the rule from your picks. View records shows each series.</span>
        </div>
      </div>
    </>
  );
}
