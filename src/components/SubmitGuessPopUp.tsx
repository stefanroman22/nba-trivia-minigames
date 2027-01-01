import { useContext, useEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { durations } from "../motion/tokens";
import { FeedbackSlotContext } from "../context/FeedbackSlotContext";
import { bringMessageIntoView } from "../utils/bringIntoView";
import { IN_LIST, ON_BOARD } from "../constants/messages";

interface SubmitGuessPopupProps {
  /** controls mount/unmount so the exit animation actually plays */
  show: boolean;
  text: string;
  /** A colour token, or `ON_BOARD` (a right answer) or `IN_LIST` (a rank in LeContexto): heard, not drawn. */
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
 * It stays inside that gap, 4px clear of the field's focus ring and of what follows (Rule 6.1): it fades where it stands,
 * without a slide, and a long message steps its size down (`--fb-chars`, ui.css .gf-feedback). With the keyboard up the
 * line stands above that. With the gap below the screen the page moves just enough to show it, along with a growing board (Rule 4.9).
 */
const SubmitGuessPopup = ({ show, text, color, popKey }: SubmitGuessPopupProps) => {
  const slot = useContext(FeedbackSlotContext);
  const follows = color !== ON_BOARD; // a right answer brings nothing into view: the end does
  const heard = !follows || color === IN_LIST; // spoken only
  const inline = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const line = slot ?? inline.current;
    if (show && follows && line) return bringMessageIntoView(line);
  }, [show, follows, text, popKey, slot]);

  const content = heard ? (
    show && <span key={popKey} className={`font-accent gf-feedback-heard${follows ? " is-followed" : ""}`}>{text}</span>
  ) : (
    <AnimatePresence mode="wait">
      {show && (
        <motion.span
          key={popKey === undefined ? "score-feedback" : `score-feedback-${popKey}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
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
    <div className="feedback-room">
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
