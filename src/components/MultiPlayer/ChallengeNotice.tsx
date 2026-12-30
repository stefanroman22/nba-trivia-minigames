import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { challengeText } from "../../utils/challenge";
import { fadeInUp, reducedFade } from "../../motion/variants";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { Avatar, Button } from "../ui";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";
import CountdownBar from "./CountdownBar";
import "../../styles/Challenge.css";

const NOTE_MS = 6000;

/** At the top of every page: a friend's challenge with Accept and Decline, your own while it waits, and how it ended. */
export default function ChallengeNotice() {
  const { mp, challenges, answerChallenge, cancelChallenge, clearChallengeNote } = useMultiplayer();
  const { close } = useModal();
  const reduce = useReducedMotionSafe();
  const { received, sent, note } = challenges;

  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(clearChallengeNote, NOTE_MS);
    return () => window.clearTimeout(id);
  }, [note, clearChallengeNote]);

  // The match begins at once, also behind an open window: that one goes.
  const before = useRef(mp.phase);
  useEffect(() => {
    if (before.current === "idle" && mp.phase === "intro") close();
    before.current = mp.phase;
  }, [mp.phase, close]);

  const card = { className: "ch-card", layout: true, variants: reduce ? reducedFade : fadeInUp, initial: "hidden", animate: "visible", exit: "exit" } as const;
  const [first] = received; // one at a time, the oldest first
  return (
    <div className="ch-host" role="region" aria-label="Challenges" aria-live="assertive">
      <AnimatePresence mode="popLayout" initial={false}>
        {first && (
          <motion.div key={first.id} {...card}>
            <div className="ch-row">
              <Avatar initials={(first.from.username || "?").slice(0, 2).toUpperCase()} size={36} src={first.from.profile_photo ?? null} />
              <p className="ch-text">
                <strong><PlayerName name={first.from.username ?? "A friend"} /> challenged you</strong>
                <span>{challengeText(first)}</span>
              </p>
            </div>
            <div className="ch-actions">
              <Button size="sm" variant="secondary" disabled={first.answering} onClick={() => answerChallenge(first.id, false)}>Decline</Button>
              <Button size="sm" disabled={first.answering} onClick={() => answerChallenge(first.id, true)}>
                <SwapText reserveWidth={["Accept", "Starting…"]}>{first.answering ? "Starting…" : "Accept"}</SwapText>
              </Button>
            </div>
            <CountdownBar until={first.until} />
          </motion.div>
        )}
        {sent && (
          <motion.div key="sent" {...card}>
            <div className="ch-row">
              <p className="ch-text">
                <strong>Waiting for <PlayerName name={sent.to.username} /></strong>
                <span>{challengeText(sent)}</span>
              </p>
              <Button size="sm" variant="secondary" onClick={cancelChallenge}>Cancel</Button>
            </div>
            {sent.until !== null && <CountdownBar until={sent.until} />}
          </motion.div>
        )}
        {note && (
          <motion.div key={`note-${note}`} {...card}>
            <div className="ch-row">
              <p className="ch-text"><strong>{note}</strong></p>
              <button type="button" className="ch-close" aria-label="Dismiss" onClick={clearChallengeNote}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
