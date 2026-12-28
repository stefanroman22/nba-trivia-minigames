import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { Button } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import { fadeIn } from "../../motion/variants";
import { GuestNameField } from "./GuestName";
import Play1v1Button from "./Play1v1Button";
import PlayerName from "./PlayerName";
import { useQuickMatch } from "./useQuickMatch";
import { useAuthStatus } from "../../hooks/useAuthStatus";
import defaultAvatar from "../../assets/default.png";
import type { Game } from "../../types/types";

/** The home page's way into a live match: who plays (a visitor types a name here), and Play 1v1, which looks for an
 *  opponent on the spot. The search shows on the game beside it; the match it finds opens on the game's own page. */
export default function MatchPitch({ game, titleId, soloInProgress }: { game?: Game; titleId: string; soloInProgress: boolean }) {
  const { self, guest, guestRefused } = useMultiplayer();
  const { open } = useModal();
  const match = useQuickMatch(game, soloInProgress);
  const auth = useAuthStatus();
  const refused = guest !== null && guestRefused;
  // Nobody yet in the server's HTML and until the session check: the row keeps its height.
  const who = guest ? (refused ? null : "guest") : self ? "player" : null;

  return (
    <div className="pitch">
      <div className="pitch-head">
        <p className="pitch-eyebrow">Live 1v1{auth !== "player" && <span className="pitch-guests">, no account needed</span>}</p>
        <h2 id={titleId} className="font-display pitch-title">Go head to head</h2>
        <p className="pitch-lead">You both guess the winners of the same playoff series: the higher score wins, and speed breaks a tie.</p>
      </div>

      <AutoHeight>
        <div className="pitch-vs">
          <div className="pitch-side">
            <AnimatePresence mode="wait" initial={false}>
              {who && (
                <motion.div key={who} variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                  {who === "guest" ? <GuestNameField locked={match.searching} quiet /> : self && (
                    <div className="pitch-who">
                      <img className="pitch-photo" src={self.profile_photo || defaultAvatar.src} alt="" />
                      <span className="pitch-id"><span className="pitch-label">You</span><PlayerName name={self.username ?? ""} /></span>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <span className="font-display pitch-mid" aria-hidden="true">VS</span>
          <div className="pitch-side pitch-side--them">
            <div className="pitch-who">
              <span className="font-display pitch-photo pitch-photo--open" aria-hidden="true">?</span>
              <span className="pitch-id"><span className="pitch-label">Opponent</span><SwapText>{match.searching ? "Looking..." : "The next player"}</SwapText></span>
            </div>
          </div>
        </div>
      </AutoHeight>

      <div>
        <div className="pitch-actions">
          {refused
            ? <Button size="lg" onClick={() => open("login")}>Log in to play online</Button>
            : <Play1v1Button match={match} size="lg" />}
          <Button size="lg" variant="secondary" href="/all-games">See all games</Button>
        </div>
        {/* The answer to a press here: why it can't start now, or what ended the search. */}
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
