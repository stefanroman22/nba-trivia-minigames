import { useContext, useEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { durations } from "../motion/tokens";
import { FeedbackSlotContext } from "../context/FeedbackSlotContext";
import { bringMessageIntoView } from "../utils/bringIntoView";
import { ON_BOARD } from "../constants/messages";

interface SubmitGuessPopupProps {
  /** controls mount/unmount so the exit animation actually plays */
  show: boolean;
  text: string;
  /** A colour token, or `ON_BOARD` for a right answer: heard, not drawn. */
  color: string;
  /** Optional per-message id: a new value re-mounts the line so a second message while the first
      is still showing enters again (and replaces it) instead of only swapping its text. */
  popKey?: number | string;
}

/**
 * In-game feedback line ("Not on the board", "It was X", …). A right answer (`ON_BOARD`) is only
 * spoken to screen readers: the board and the orange score show it (Rule 6.0). It portals into
 * the shell's feedback slot — a fixed spot in the gap just above the Exit button
 * — so it renders in the SAME place for every game and, being an overlay there
 * (pointer-events:none, no flow), never shifts the container or any element,
 * regardless of message length. Falls back to a 0-height inline overlay where there
 * is no slot (an online match) or for the brief moment before it mounts.
 *
 * It stays inside that gap: a long message steps its size down (`--fb-chars`, ui.css
 * .gf-feedback) and at the smallest size takes two tight lines, so it never covers the
 * answer row or the leave link. With the keyboard up the line stands above that. With the gap below the
 * screen the page moves just enough to show it with the answer row; in a game without one the line sticks
 * to the bottom of the screen (Rule 4.9).
 */
const SubmitGuessPopup = ({ show, text, color, popKey }: SubmitGuessPopupProps) => {
  const slot = useContext(FeedbackSlotContext);
  const heard = color === ON_BOARD; // spoken only: nothing to bring into view
  const inline = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const line = slot ?? inline.current;
    if (show && !heard && line) bringMessageIntoView(line);
  }, [show, heard, text, popKey, slot]);

  const content = heard ? (
    show && <span key={popKey} className="font-accent gf-feedback-heard">{text}</span>
  ) : (
    <AnimatePresence mode="wait">
      {show && (
        <motion.span
          key={popKey === undefined ? "score-feedback" : `score-feedback-${popKey}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: durations.base }}
          className="font-accent gf-feedback"
          style={{ color, "--fb-chars": text.length } as CSSProperties}
        >
          {text}
        </motion.span>
      )}
    </AnimatePresence>
  );

  if (slot) return createPortal(content, slot);

  return (
    // In the flow it takes no height; its rail runs along the whole frame (.gf).
    <div style={{ width: "100%", height: 0 }}>
      <div className="feedback-rail feedback-rail--inline">
      {/* pointer-events stays inline: the multiplayer ui-check finds this line by it (scripts/ui-check/lib/mp-play.mjs). */}
      <div ref={inline} role="status" aria-live="polite" aria-atomic="true" className="feedback-inline" style={{ pointerEvents: "none" }}>
        {content}
      </div>
      </div>
    </div>
  );
};

export default SubmitGuessPopup;
