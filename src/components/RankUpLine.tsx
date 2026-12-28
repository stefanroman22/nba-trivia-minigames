import { useContext, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useSelector } from "react-redux";
import type { RootState } from "../store";
import { RankUpHereContext } from "../context/RankUpHereContext";
import AutoHeight from "./motion/AutoHeight";
import { fadeIn } from "../motion/variants";
import { keepEndInView } from "../utils/bringIntoView";
import { RANK_COLORS, rankUpText } from "../utils/ranks";

/**
 * "Rank up! You are now a Sixth Man", the line directly under a result's points (UI-38: a rank up never opens a window).
 * The award receipt lands after the result is on screen, so the empty slot glides open and the line fades in.
 * Shown rank-ups are kept in local state: the store is cleared when the next run or match starts (MiniGame,
 * MultiplayerContext), while this result may still be fading out.
 */
export default function RankUpLine() {
  const here = useContext(RankUpHereContext);
  const inStore = useSelector((s: RootState) => s.user.pendingRankUp);
  const pending = here ? inStore : null;
  const [shown, setShown] = useState(pending);
  if (pending && pending !== shown) setShown(pending);

  const slotRef = useRef<HTMLDivElement>(null);
  // Once the player scrolls, the page is theirs (GAME_DESIGN_CONSTRAINTS Rule 4.9).
  const scrolled = useRef(false);
  useEffect(() => {
    const onScroll = () => { scrolled.current = true; };
    window.addEventListener("wheel", onScroll, { passive: true });
    window.addEventListener("touchmove", onScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onScroll);
      window.removeEventListener("touchmove", onScroll);
    };
  }, []);
  useEffect(() => {
    if (shown && slotRef.current && !scrolled.current) return keepEndInView(slotRef.current);
  }, [shown]);

  return (
    <div ref={slotRef} className="rankup-slot" role="status">
      <AutoHeight>
        <AnimatePresence initial={false}>
          {shown && (
            <motion.p key="rank-up" className="rankup" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <span className="rankup-badge" style={{ background: RANK_COLORS[shown.to] ?? "var(--brand)" }} aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7L12 17.5l-6 3.3 1.3-6.7-5-4.6 6.8-.8z" /></svg>
              </span>
              {rankUpText(shown.to, shown.division)}
            </motion.p>
          )}
        </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
