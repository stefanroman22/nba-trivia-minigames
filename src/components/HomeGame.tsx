import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "../hooks/useNavigate";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { reducedFade, fadeIn } from "../motion/variants";
import { preloadable, whenIdle } from "../utils/preloadable";
import { Button, CourtLoader } from "./ui";
import "../styles/QuickPlay.css";

// The whole game area is its own chunk, fetched once a game is close and the page is idle: the hero stays the
// first thing this page loads and paints.
const GameArea = preloadable(() => import("./GameArea"));

/** How far below the screen a game already starts loading. */
const NEAR = "300px 0px";

/** A game on the home page: the game pages' own area in one card, dealt on Easy and ready for the first press. Its code
 *  and its questions are fetched only when it is near; until then the card holds its height (QuickPlay.css). */
export default function HomeGame({ gameId }: { gameId: string }) {
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  // The game area is on the page: from here on it holds its own height.
  const [shown, setShown] = useState(false);
  const variants = useReducedMotionSafe() ? reducedFade : fadeIn;
  const navigate = useNavigate();
  const bodyRef = useRef<HTMLDivElement>(null);

  const load = () => GameArea.preload().then(() => setState("ready"), () => setState("failed"));
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    let cancelIdle = () => {};
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      cancelIdle = whenIdle(() => void load());
    }, { rootMargin: NEAR });
    io.observe(el);
    // The floating Play online button makes way for a run that is on the screen (PlayOnlineButton.css).
    const seen = new IntersectionObserver(([e]) => { el.toggleAttribute("data-on-screen", e.isIntersecting); });
    seen.observe(el);
    return () => { io.disconnect(); seen.disconnect(); cancelIdle(); };
  }, []);

  return (
    <div ref={bodyRef} className={`home-game${shown ? "" : " is-waiting"}`}>
      <AnimatePresence mode="wait" initial={false} onExitComplete={() => setShown(state === "ready")}>
        <motion.div key={state} className="home-game-view" variants={variants} initial="hidden" animate="visible" exit="exit">
          {state === "waiting" && <CourtLoader />}
          {state === "failed" && (
            <>
              <p className="home-game-note" role="alert">Couldn't load the game. Check your connection.</p>
              <Button variant="secondary" onClick={() => { setState("waiting"); void load(); }}>Try again</Button>
            </>
          )}
          {state === "ready" && <GameArea gameId={gameId} embedded onPickGame={(g) => navigate(g.urlPath, { state: { id: g.id } })} dealOnMount defaultDifficulty="easy" />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
