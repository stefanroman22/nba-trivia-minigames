import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer } from "../context/MultiplayerContext";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { fadeIn, reducedFade, slideDown } from "../motion/variants";
import { clearNote, noteNow, watchNote, type Note } from "../utils/notify";
import AutoHeight from "./motion/AutoHeight";
import SwapText from "./motion/SwapText";
import ChallengeCards from "./MultiPlayer/ChallengeNotice";
import "../styles/Notifications.css";

const CHALLENGE_NOTE_MS = 6000;

type Message = { kind: Note["kind"] | "points"; text: string };
type Source = "online" | "app" | "challenge";

/** Every passing message, over the page at the top of the screen (Stefan, 2026-12-30), and a friend's challenge above
 *  it. One at a time: the next one swaps its text in the same card. It never moves or covers for taps what is around it. */
export default function Notifications() {
  const { mp, guestNameProblem, clearNotice, challenges, clearChallengeNote } = useMultiplayer();
  const reduce = useReducedMotionSafe();
  const app = useSyncExternalStore(watchNote, noteNow, () => null);
  const { note } = challenges;

  // A refused guest name is explained at the name itself (GuestNameField).
  const atName = mp.notice !== null && mp.notice.text === guestNameProblem;
  const online = atName ? null : mp.notice;
  useEffect(() => { if (atName) clearNotice(); }, [atName, clearNotice]);
  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(clearChallengeNote, CHALLENGE_NOTE_MS);
    return () => window.clearTimeout(id);
  }, [note, clearChallengeNote]);

  // The one that came last is shown; once it goes, an error that was there before it is back.
  const [last, setLast] = useState<{ online: unknown; app: unknown; note: unknown; from: Source }>({ online: null, app: null, note: null, from: "online" });
  if (last.online !== online || last.app !== app || last.note !== note) {
    const from = online && last.online !== online ? "online" : app && last.app !== app ? "app" : note && last.note !== note ? "challenge" : last.from;
    setLast({ online, app, note, from });
  }
  const all: Record<Source, Message | null> = { online, app, challenge: note ? { kind: "info", text: note } : null };
  const from = all[last.from] ? last.from : (["online", "app", "challenge"] as const).find((s) => all[s]);
  const message = from ? all[from] : null;
  const close = from === "online" ? clearNotice : from === "app" ? clearNote : clearChallengeNote;

  return (
    <div className="nt">
      <ChallengeCards />
      <AnimatePresence mode="popLayout" initial={false}>
        {message && (
          // Outside, the place in the column (it moves up when a challenge above it goes); inside, the slide.
          <motion.div key={message.kind === "points" ? "points" : "message"} layout="position" className="nt-place" initial="hidden" animate="visible" exit="exit">
            <motion.div variants={reduce ? reducedFade : slideDown} role={message.kind === "error" ? "alert" : "status"} className={`nt-card nt-message is-${message.kind}`}>
              {message.kind === "points" ? message.text : (
                <>
                  <AutoHeight className="nt-text"><SwapText>{message.text}</SwapText></AutoHeight>
                  <AnimatePresence initial={false}>
                    {(message.kind === "error" || from === "challenge") && (
                      <motion.button key="x" type="button" className="nt-x" onClick={close} aria-label="Dismiss" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
                      </motion.button>
                    )}
                  </AnimatePresence>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
