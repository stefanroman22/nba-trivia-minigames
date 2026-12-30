import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { Button } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import { fadeIn } from "../../motion/variants";
import Play1v1Button from "./Play1v1Button";
import { useQuickMatch } from "./useQuickMatch";
import { useAuthStatus } from "../../hooks/useAuthStatus";
import type { Game } from "../../types/types";

/** The home page's way into a live match: Play 1v1 opens the game's own page, which looks for an opponent at once.
 *  Always on easy: it is most visitors' first match. */
export default function MatchPitch({ game, titleId, soloInProgress }: { game?: Game; titleId: string; soloInProgress: boolean }) {
  const { guest, guestRefused } = useMultiplayer();
  const { open } = useModal();
  const match = useQuickMatch(game, soloInProgress, "easy");
  const auth = useAuthStatus();
  const refused = guest !== null && guestRefused;

  return (
    <div className="pitch">
      <div className="pitch-head">
        <p className="pitch-eyebrow">Live 1v1{auth !== "player" && <span className="pitch-guests">, no account needed</span>}</p>
        <h2 id={titleId} className="font-display pitch-title">Go head to head</h2>
        <p className="pitch-lead">You both guess the winners of the same playoff series: the higher score wins, and speed breaks a tie.</p>
      </div>

      <div>
        <div className="pitch-actions">
          {refused
            ? <Button size="lg" onClick={() => open("login")}>Log in to play online</Button>
            : <Play1v1Button match={match} size="lg" />}
          <Button size="lg" variant="secondary" href="/all-games">See all games</Button>
        </div>
        {/* The answer to a press here: why it can't start now. */}
        <AutoHeight>
          <AnimatePresence initial={false}>
            {match.message && (
              <motion.p key="message" className="pitch-message" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                <SwapText>{match.message}</SwapText>
              </motion.p>
            )}
          </AnimatePresence>
        </AutoHeight>
      </div>
    </div>
  );
}
