import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { challengeText } from "../../utils/challenge";
import { reducedFade, slideDown } from "../../motion/variants";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { Avatar, Button } from "../ui";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";
import CountdownBar from "./CountdownBar";
import "../../styles/Challenge.css";

/** At the top of every page, in Notifications: a friend's challenge with Accept and Decline, and your own while it waits. */
export default function ChallengeCards() {
  const { mp, challenges, answerChallenge, cancelChallenge } = useMultiplayer();
  const { close } = useModal();
  const reduce = useReducedMotionSafe();
  const { received, sent } = challenges;

  // The match begins at once, also behind an open window: that one goes.
  const before = useRef(mp.phase);
  useEffect(() => {
    if (before.current === "idle" && mp.phase === "intro") close();
    before.current = mp.phase;
  }, [mp.phase, close]);

  const card = { className: "nt-card ch-card", layout: true, variants: reduce ? reducedFade : slideDown, initial: "hidden", animate: "visible", exit: "exit" } as const;
  const [first] = received; // one at a time, the oldest first
  return (
    <div className="ch-cards" role="region" aria-label="Challenges" aria-live="assertive">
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
      </AnimatePresence>
    </div>
  );
}
