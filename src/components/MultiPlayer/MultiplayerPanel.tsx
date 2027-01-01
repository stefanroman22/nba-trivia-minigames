import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal, type MultiplayerInfoContext } from "../../context/ModalContext";
import { useNavigate } from "../../hooks/useNavigate";
import { onlinePath } from "../../utils/onlineAsk";
import { Button } from "../ui";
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
export default function MultiplayerPanel({ game, level }: {
  /** None on the random page: Play online and a private room then start with a random game. */
  game?: Game;
  /** The level picked on the page (games with levels). */
  level?: Difficulty;
}) {
  const { open } = useModal();
  const navigate = useNavigate();
  const [friendMode, setFriendMode] = useState(false);
  const [friendEntering, setFriendEntering] = useState(false);
  const onFriendMode = useCallback((m: "menu" | "enter") => setFriendEntering(m === "enter"), []);

  // Opened from an invite link: the code entry shows with the code filled in.
  const { invite, dropInvite } = useRoomInvite(() => setFriendMode(true));

  // The (i) explains the screen it is pressed on.
  const infoContext: MultiplayerInfoContext = friendMode ? (friendEntering ? "friendEnter" : "friendMenu") : "choice";

  // Below the desktop layout the card sits under the game: the code entry glides into view when it opens (MP-17).
  const cardRef = useRef<HTMLDivElement | null>(null);
  useCardInView(cardRef, friendMode && friendEntering);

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
      <AnimatePresence mode="wait">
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
      </AutoHeight>
    </div>
  );
}
