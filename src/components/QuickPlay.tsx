import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuthStatus } from "../hooks/useAuthStatus";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { reducedFade, fadeIn } from "../motion/variants";
import { preloadable, whenIdle } from "../utils/preloadable";
import { Button, CourtLoader } from "./ui";
import "../styles/QuickPlay.css";

// The whole game area is its own chunk, fetched once the section is close and the page is idle: the hero stays the
// first thing this page loads and paints.
const GameArea = preloadable(() => import("./GameArea"));

/** How far below the screen the section already starts loading. */
const NEAR = "300px 0px";

/** Runs before the first paint: a browser that holds a session marks <html>, so the player's Multiplayer card has its
 *  space from the start (QuickPlay.css). Same key as useAuthStatus, inline because no bundle has loaded yet. */
const PLAYER_SCRIPT = `try{if(localStorage.getItem("refreshToken"))document.documentElement.dataset.player=""}catch(e){}`;

/** The home page's playable game: Guess the Series Winner in the game pages' own area, dealt and ready to pick. */
export default function QuickPlay() {
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  // The game area is on the page: until then the section holds its height (QuickPlay.css).
  const [shown, setShown] = useState(false);
  // A player also gets the Multiplayer card: the reserved height follows.
  const auth = useAuthStatus();
  const player = auth === "player";
  // From here on the class says it.
  useLayoutEffect(() => { if (auth !== "unknown") delete document.documentElement.dataset.player; }, [auth]);
  const variants = useReducedMotionSafe() ? reducedFade : fadeIn;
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
    return () => { io.disconnect(); cancelIdle(); };
  }, []);

  return (
    <section id="quick-play" className={`quick-play${player ? " is-player" : ""}`} aria-label="Play a game">
      {/* Only in the server's HTML: a script rendered in the browser never runs. */}
      {auth === "unknown" && <script dangerouslySetInnerHTML={{ __html: PLAYER_SCRIPT }} />}
      <div ref={bodyRef} className={`quick-play-body${shown ? "" : " is-waiting"}`}>
        <AnimatePresence mode="wait" initial={false} onExitComplete={() => setShown(state === "ready")}>
          <motion.div key={state} className="quick-play-view" variants={variants} initial="hidden" animate="visible" exit="exit">
            {state === "waiting" && <CourtLoader />}
            {state === "failed" && (
              <>
                <p className="quick-play-note" role="alert">Couldn't load the game. Check your connection.</p>
                <Button variant="secondary" onClick={() => { setState("waiting"); void load(); }}>Try again</Button>
              </>
            )}
            {state === "ready" && <GameArea gameId="series-winner" embedded dealOnMount defaultDifficulty="easy" />}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
