"use client";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { fadeInUp, reducedFade } from "../motion/variants";
import { ONLINE_PATH } from "../utils/challenge";
import { Button } from "./ui";
import "../styles/PlayOnlineButton.css";

/** Not on the games' own pages, which have a Play online button beside the board. */
const PAGES = ["/", "/all-games", "/leaderboard", "/profile"];

/** The way to Play online from the bottom right corner (Stefan, 2026-12-30). Mounted once, in Providers. It fades away
 *  while the home page's game is being played and while someone types (PlayOnlineButton.css). */
export default function PlayOnlineButton() {
  const shown = PAGES.includes(usePathname());
  const variants = useReducedMotionSafe() ? reducedFade : fadeInUp;
  return (
    <AnimatePresence initial={false}>
      {shown && (
        <motion.div key="play-online" className="po" variants={variants} initial="hidden" animate="visible" exit="exit">
          <div className="po-fade">
            <Button href={ONLINE_PATH} className="po-btn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M16 4.2a4 4 0 0 1 0 7.6M18.5 14.6A7 7 0 0 1 22 21" />
              </svg>
              Play online
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
