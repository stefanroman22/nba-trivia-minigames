import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Spinner } from "./ui";
import { bringEndIntoView } from "../utils/bringIntoView";

/** `leaving`: the answer row is out and nothing is in yet. A game whose board is replaced at the end holds it until the
 *  board has faded, so the final board and what follows here arrive in one step and nothing on screen jumps. */
export type EndSequencePhase = "input" | "leaving" | "loader" | "score";

interface EndSequenceProps {
  phase: EndSequencePhase;
  /** The submission container (input + confirm) shown during play. */
  input: ReactNode;
  /** Quiet buttons on one line under it (Give up, a hint; Rule 4.8). Their row keeps its place through the end. */
  quiet?: ReactNode;
  /** The final score + Play again content, shown once the score settles. */
  score: ReactNode;
  loaderLabel?: string;
}

/** The result just appeared: the score and its buttons are brought into view (Rule 4.9), and the keyboard focus, lost
 *  with the answer row, lands on its main button (Play again; Next in the daily games). */
function ScoreSlot({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === document.body) (el.querySelector<HTMLElement>(".btn-primary") ?? el.querySelector("button"))?.focus({ preventScroll: true });
    return bringEndIntoView(el);
  }, []);
  return <div ref={ref} className="endseq-score">{children}</div>;
}

/**
 * Shared end-of-game bottom slot for every game that reveals correct answers at
 * the end. As the answers begin to appear the game flips `phase`
 * input → loader → score: the submission container fades out, a loader shows
 * while the score settles, then the score + Play again fade in. `mode="wait"`
 * guarantees the previous phase fully fades out before the next fades in — the
 * standard end-state structure across these games.
 */
export default function EndSequence({ phase, input, quiet, score, loaderLabel = "Calculating score…" }: EndSequenceProps) {
  return (
    <div className={`endseq${quiet ? " has-quiet" : ""}`}>
      {/* Mounted on the result itself (a rounds game, see its board swap): it still fades in. */}
      <AnimatePresence mode="wait" initial={phase === "score"}>
        {phase === "input" && (
          <motion.div
            key="input"
            className="endseq-slot"
            exit={{ opacity: 0, y: 3 }}
            // Shorter than a board's own exit (durations.fast), so the row is gone before the final board comes in.
            transition={{ duration: 0.12, ease: "easeInOut" }}
          >
            {input}
            {quiet && <div className="gf-quiet">{quiet}</div>}
          </motion.div>
        )}
        {phase === "loader" && (
          <motion.div
            key="loader"
            className="endseq-slot"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeInOut" }}
          >
            <Spinner label={loaderLabel} />
          </motion.div>
        )}
        {phase === "score" && (
          <motion.div
            key="score"
            className="endseq-slot"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <ScoreSlot>{score}</ScoreSlot>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
