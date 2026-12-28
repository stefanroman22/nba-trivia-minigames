import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuthStatus } from "../hooks/useAuthStatus";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { reducedFade, fadeIn } from "../motion/variants";
import { visibleGames } from "../utils/GameUtils";
import { preloadable, whenIdle } from "../utils/preloadable";
import AppLink from "./AppLink";
import { Button, CourtLoader, SectionHeader } from "./ui";
import "../styles/QuickPlay.css";

// The whole game area is its own chunk, fetched once the section is close and the page is idle: the hero stays the
// first thing this page loads and paints.
const GameArea = preloadable(() => import("./GameArea"));

/** The game this section opens on, dealt and ready to pick. */
const FIRST_GAME = "series-winner";
/** How far below the screen the section already starts loading. */
const NEAR = "300px 0px";

/** The home page's playable game: the same area as a game page, where another game is swapped in on the spot. */
export default function QuickPlay() {
  const [gameId, setGameId] = useState(FIRST_GAME);
  // Only the opening game deals itself: any other game, or this one picked again, opens on its idle card.
  const [picked, setPicked] = useState(false);
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  // The game area is on the page: until then the section holds its height (QuickPlay.css).
  const [shown, setShown] = useState(false);
  // A player's Multiplayer card is shorter than a guest's: the reserved height follows.
  const player = useAuthStatus() === "player";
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

  const game = visibleGames.find((g) => g.id === gameId) ?? visibleGames[0];

  return (
    <section id="quick-play" className={`quick-play${player ? " is-player" : ""}`}>
      <div className="quick-play-head">
        <SectionHeader
          title="Play right here"
          action={<AppLink className="quick-play-link" href={game.urlPath} aria-label={`Open full page: ${game.name}`}>Open full page</AppLink>}
        />
      </div>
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
            {state === "ready" && (
              <GameArea gameId={game.id} onPickGame={(g) => { setPicked(true); setGameId(g.id); }} embedded dealOnMount={!picked} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
