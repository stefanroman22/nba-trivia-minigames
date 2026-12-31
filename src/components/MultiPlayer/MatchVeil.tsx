import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { preloadGameRenderer } from "../../Game Renderers/RenderGame";
import { backdropFade } from "../../motion/variants";
import { durations } from "../../motion/tokens";
import { CourtLoader } from "../ui";
import "../../styles/Challenge.css";

/** Long enough for the loader to be read rather than flash, short enough to leave the players' cards their time. */
const HOLD_MS = 900;
/** The new page has faded in by then. */
const SETTLE_MS = durations.slow * 1000;
/** A page that never arrives: the loader goes anyway. */
const GIVE_UP_MS = 8000;

/** The loading screen between the page you were on and the game's page, when a match starts somewhere else. */
export default function MatchVeil() {
  const { movingTo, mp } = useMultiplayer();
  const [shown, setShown] = useState<string | null>(null);
  const since = useRef(0);
  const knownRef = useRef(false);
  useEffect(() => { knownRef.current = mp.gameShown; }); // first, so the effect below reads this render's

  useEffect(() => {
    if (movingTo) {
      since.current = Date.now();
      // The match itself says which game it is, after its players.
      setShown(knownRef.current ? movingTo.name : "the match");
      const id = window.setTimeout(() => setShown(null), GIVE_UP_MS);
      return () => window.clearTimeout(id);
    }
    // Arrived (or called off).
    const id = window.setTimeout(() => setShown(null), Math.max(SETTLE_MS, since.current + HOLD_MS - Date.now()));
    return () => window.clearTimeout(id);
  }, [movingTo]);
  // The game page asks for these too: starting now, they are usually in before the loader leaves.
  useEffect(() => {
    if (!movingTo) return;
    void preloadGameRenderer(movingTo.id);
    import("./OnlineMatch").catch(() => undefined);
  }, [movingTo]);

  return (
    <AnimatePresence>
      {shown !== null && (
        <motion.div key="veil" className="mv" variants={backdropFade} initial="hidden" animate="visible" exit="exit">
          <CourtLoader label={`Starting ${shown}…`} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
