import { useId, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { durations, easing } from "../motion/tokens";
import { fadeInUp, reducedFade } from "../motion/variants";
import Chevron from "./ui/Chevron";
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
  /** Show this many rounds, the others behind "View all N". Omitted = every round. */
  limit?: number;
}

const SPOKEN = { right: "Right", wrong: "Wrong", neutral: "" } as const;

function Row({ row, n }: { row: RoundRecapRow; n: number }) {
  return (
    <li className={`recap-row is-${row.state}`}>
      <span className="recap-num tnum" aria-hidden="true">{n}</span>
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
  );
}

/**
 * The final board of a rounds game (Rule 7.3): one row per round, number · question and answer · points. It
 * hugs its content and never scrolls inside; long names wrap between words and are never cut. Goes in
 * `<GameFrame.Board>` in place of the round's board, with `EndSequence` → `ScorePanel` under it.
 */
export default function RoundRecap({ rows, label, limit }: RoundRecapProps) {
  const reduce = useReducedMotionSafe();
  const [all, setAll] = useState(false);
  // The boxes around it follow the opening list instead of gliding after it (AutoHeight).
  const [gliding, setGliding] = useState(false);
  const restId = useId();
  const first = limit && rows.length > limit ? limit : rows.length;
  const rest = rows.slice(first);
  const enter = { variants: reduce ? reducedFade : fadeInUp, initial: "hidden", animate: "visible" } as const;
  const list = (
    <motion.ol className="recap" aria-label={label} {...enter}>
      {rows.slice(0, first).map((row, i) => <Row key={row.key} row={row} n={i + 1} />)}
    </motion.ol>
  );
  if (rest.length === 0) return list;
  return (
    <div className="recap-box">
      {list}
      <div id={restId} data-gliding={gliding || undefined}>
        <AnimatePresence initial={false} onExitComplete={() => setGliding(false)}>
          {all && (
            <motion.div
              key="rest"
              className="recap-rest"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              onAnimationComplete={() => setGliding(false)}
              transition={reduce ? { height: { duration: 0 }, opacity: { duration: durations.fast } } : { duration: durations.slow, ease: easing.out }}
            >
              <ol className="recap" start={first + 1} aria-label={`${label}, the rest`}>
                {rest.map((row, i) => <Row key={row.key} row={row} n={first + i + 1} />)}
              </ol>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <button type="button" className={`recap-more${all ? " is-open" : ""}`} aria-expanded={all} aria-controls={restId} onClick={() => { setGliding(true); setAll((v) => !v); }}>
        <SwapText>{all ? "Show less" : `View all ${rows.length}`}</SwapText>
        <Chevron />
      </button>
    </div>
  );
}
