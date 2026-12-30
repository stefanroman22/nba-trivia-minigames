import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal, type MultiplayerInfoContext } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useNavigate } from "../../hooks/useNavigate";
import { onlinePath } from "../../utils/onlineAsk";
import { Button } from "../ui";
import { fadeIn } from "../../motion/variants";
import SwapText from "../motion/SwapText";
import FriendPlay from "./FriendPlay";
import { useRoomInvite } from "./useRoomInvite";
import AutoHeight from "../motion/AutoHeight";
import { useCardInView } from "./useInView";
import type { Difficulty, Game } from "../../types/types";

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];
const swap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.24, ease: EASE },
};

/**
 * A game page's way into online play, which is all on Play online: that page with this game and its level picked, or a
 * private room for it ("Play with a friend" swaps the card's content for FriendPlay). Once a room is open the player
 * is taken there (MultiplayerContext).
 */
export default function MultiplayerPanel({ game, level, soloInProgress }: {
  /** None on the random page: Play online and a private room then start with a random game. */
  game?: Game;
  /** The level picked on the page (games with levels). */
  level?: Difficulty;
  /** A solo run is being played: started, and not yet over (result screen or ended in place). */
  soloInProgress: boolean;
}) {
  const { open } = useModal();
  const navigate = useNavigate();
  const { mp, guestNameProblem } = useMultiplayer();
  const [friendMode, setFriendMode] = useState(false);
  const [friendEntering, setFriendEntering] = useState(false);
  const onFriendMode = useCallback((m: "menu" | "enter") => setFriendEntering(m === "enter"), []);
  // The view the card really shows: it runs behind `friendMode` while the other one fades out.
  const [friendShown, setFriendShown] = useState(friendMode);

  // Opened from an invite link: the code entry shows with the code filled in.
  const { invite, dropInvite } = useRoomInvite(() => setFriendMode(true));

  // The (i) explains the screen it is pressed on.
  const infoContext: MultiplayerInfoContext = friendMode ? (friendEntering ? "friendEnter" : "friendMenu") : "choice";

  // What went wrong before a room opened. A refused guest name is explained at the name (GuestNameField).
  const notice = mp.phase === "idle" && mp.notice?.text !== guestNameProblem ? mp.notice : null;
  // Below the desktop layout the card sits under the game: the code entry glides into view when it opens, and so does
  // a message that answers the player there (MP-17). Never during a solo run, nor for the late "+N pts" of a match.
  const cardRef = useRef<HTMLDivElement | null>(null);
  const answers = friendMode && !soloInProgress && notice?.kind !== "points";
  useCardInView(cardRef, friendMode && friendEntering, answers && notice ? notice.text : null);

  return (
    <div ref={cardRef} className="aside-card mp-panel">
      <div className="aside-card-head">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 .01M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
        <h3 className="font-display" style={{ fontSize: 15, marginRight: "auto" }}>Multiplayer</h3>
        <button className="info-btn" aria-label="How multiplayer works" onClick={() => open("multiplayerInfo", { context: infoContext })}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
        </button>
      </div>

      {/* Glides to each state's height (choice -> friend menu -> code) instead of snapping. */}
      <AutoHeight className="mp-glide">
      <AnimatePresence mode="wait" onExitComplete={() => setFriendShown(friendMode)}>
        {friendMode ? (
          <motion.div key="friend" {...swap} className="mp-friend">
            <FriendPlay
              game={game}
              level={level}
              invite={invite}
              onBack={() => { setFriendMode(false); dropInvite(); }}
              onModeChange={onFriendMode}
            />
          </motion.div>
        ) : (
          <motion.div key="choice" {...swap} className="mp-choice">
            <div className="mp-row">
              <Button size="sm" onClick={() => navigate(onlinePath(game, level))}>Play online</Button>
              <Button variant="secondary" size="sm" onClick={() => setFriendMode(true)}>Play with a friend</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* It comes in under the view it belongs to: during the swap it would jump to the new view's end. */}
      <AnimatePresence initial={false}>
        {notice && friendShown === friendMode && (
          <motion.p key="mp-hint" className="fp-sub mp-hint" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <SwapText>{notice.text}</SwapText>
          </motion.p>
        )}
      </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
