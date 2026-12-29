import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "../hooks/useNavigate";
import { playableGames, visibleGames } from "../utils/GameUtils";
import { RANDOM_CARD, pickRandom } from "../utils/randomGame";
import AutoHeight from "./motion/AutoHeight";
import { durations, easing } from "../motion/tokens";
import { reducedFade, swap } from "../motion/variants";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { useDailyCardState } from "../hooks/useDailyCardState";
import { isDailyLockGame } from "../utils/wordleDaily";
import { GameTile, SectionHeader, Field } from "./ui";

// A search result that stays glides to its new place on the same beat as the grid's height (AutoHeight).
const TILE_MOVE = { layout: { duration: durations.slow, ease: easing.out } };

// Every game, then Random game, then Coming soon.
const games = [
  ...playableGames,
  { ...RANDOM_CARD, maxPoints: 0, urlPath: undefined },
  ...visibleGames.filter((g) => !playableGames.includes(g)),
];

interface GamesGridProps {
  title: string;
  subtitle?: string;
  id?: string;
  /** The grid is the page (/all-games): the title is its h1, and on a phone the page scrolls instead of the grid. */
  page?: boolean;
}

/** Every game as a tile, with the search field (styles: LandPage.css). */
export default function GamesGrid({ title, subtitle, id, page = false }: GamesGridProps) {
  const navigate = useNavigate();
  // Opacity-only swap under reduced motion; null (pre-hydration) counts as not reduced (UI-20).
  const swapVariants = useReducedMotionSafe() ? reducedFade : swap;
  const [query, setQuery] = useState("");
  const dailyCards = useDailyCardState();
  const openGame = (gameId: string, urlPath: string) => navigate(urlPath, { state: { id: gameId } });
  // Any game but a daily already played today.
  const openRandom = () => {
    const g = pickRandom(playableGames.filter((x) => !dailyCards.card(x.id).locked));
    if (g) openGame(g.id, g.urlPath);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return games;
    return games.filter((g) => `${g.name} ${g.description}`.toLowerCase().includes(q));
  }, [query]);

  return (
    <section id={id} className={`games-section${page ? " games-section--page" : ""}`}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        page={page}
        action={
          <div className="games-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <Field search value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search games…" aria-label="Search games" />
          </div>
        }
      />
      {/* Grid <-> empty line cross-fade when the search crosses zero results. The query echo
          inside the empty line stays instant (typing feedback). The box glides to the new height (UI-23)
          and the tiles that stay slide to their new place, so the page below follows. */}
      <AutoHeight>
      <AnimatePresence mode="wait" initial={false}>
      {filtered.length === 0 ? (
        <motion.div key="empty" className="games-empty" variants={swapVariants} initial="hidden" animate="visible" exit="exit">No games match “<strong style={{ color: "var(--text)" }}>{query}</strong>”. Try another keyword.</motion.div>
      ) : (
        <motion.div key="grid" className="games-grid3" data-keep-scroll={page ? undefined : "games"} layoutScroll variants={swapVariants} initial="hidden" animate="visible" exit="exit">
          {/* Its own AnimatePresence: the outer initial={false} would also stop a tile that comes back later from fading in. */}
          <AnimatePresence mode="popLayout" initial={false}>
          {filtered.map((game, index) => {
            // Today's daily game (Wordle, Contexto) already played: grey tile + "Next Wordle in …" countdown.
            const daily = dailyCards.card(game.id);
            const playedLabel = daily.locked ? daily.label : null;
            const dailyPlayed = playedLabel !== null;
            return (
              <motion.div key={game.id} layout="position" layoutDependency={filtered} transition={TILE_MOVE}>
              <GameTile
                name={game.name}
                description={game.description}
                backgroundImage={game.backgroundImage}
                tag={game.tag}
                maxPoints={game.maxPoints}
                cta={game.id === "coming-soon" ? "Coming soon" : playedLabel ?? "Play now"}
                dimmed={dailyPlayed}
                ctaTone={dailyPlayed ? "muted" : "default"}
                ctaSwapKey={isDailyLockGame(game.id) ? (dailyPlayed ? "locked" : "play") : undefined}
                index={index}
                disabled={game.id === "coming-soon" || dailyPlayed}
                href={game.urlPath}
                onClick={() => (game.urlPath ? openGame(game.id, game.urlPath) : openRandom())}
              />
              </motion.div>
            );
          })}
          </AnimatePresence>
        </motion.div>
      )}
      </AnimatePresence>
      </AutoHeight>
    </section>
  );
}
