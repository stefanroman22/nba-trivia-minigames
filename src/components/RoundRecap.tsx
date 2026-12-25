import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { fadeInUp, reducedFade } from "../motion/variants";
import SwapText from "./motion/SwapText";

export interface RoundRecapRow {
  key: string;
  /** What was asked ("1998-99 MVP"), small above the answer. */
  question?: ReactNode;
  /** The right answer. */
  answer: ReactNode;
  /** A side fact ("4-2", "72% agreed"): beside the answer when there is room, else under it. */
  note?: ReactNode;
  points: number;
  /** `right` green, `wrong` red, `neutral` muted (skipped, no right answer). */
  state: "right" | "wrong" | "neutral";
}

interface RoundRecapProps {
  rows: RoundRecapRow[];
  /** Names the list for a screen reader ("Your rounds"). */
  label: string;
}

const SPOKEN = { right: "Right", wrong: "Wrong", neutral: "" } as const;

/**
 * The final board of a rounds game (Rule 7.3): one row per round, number · question and answer · points. It
 * hugs its content and never scrolls inside; long names wrap between words and are never cut. Goes in
 * `<GameFrame.Board>` in place of the round's board, with `EndSequence` → `ScorePanel` under it.
 */
export default function RoundRecap({ rows, label }: RoundRecapProps) {
  const reduce = useReducedMotionSafe();
  return (
    <motion.ol className="recap" aria-label={label} variants={reduce ? reducedFade : fadeInUp} initial="hidden" animate="visible">
      {rows.map((row, i) => (
        <li key={row.key} className={`recap-row is-${row.state}`}>
          <span className="recap-num tnum" aria-hidden="true">{i + 1}</span>
          <span className="recap-text">
            {row.question != null && <span className="recap-question">{row.question}</span>}
            <span className="recap-line">
              <span className="recap-answer">
                {SPOKEN[row.state] && <span className="recap-sr">{SPOKEN[row.state]}: </span>}
                {row.answer}
              </span>
              {row.note != null && <span className="recap-note">{typeof row.note === "string" ? <SwapText>{row.note}</SwapText> : row.note}</span>}
            </span>
          </span>
          <span className="recap-points tnum"><SwapText>{row.points > 0 ? `+${row.points.toLocaleString("en-US")}` : "0"}</SwapText></span>
        </li>
      ))}
    </motion.ol>
  );
}
