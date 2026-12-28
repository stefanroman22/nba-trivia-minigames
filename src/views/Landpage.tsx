"use client";
import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useNavigate } from "../hooks/useNavigate";
import { useSelector } from "react-redux";
import { AnimatePresence, motion } from "framer-motion";
import "../styles/LandPage.css";
import "../styles/GlobalStyles.css";
import { playableGames, visibleGames as games } from "../utils/GameUtils";
import { dailyGameId, parisDateKey } from "../utils/dailyGame";
import Navigation from "../components/Navigation";
import UserProfile from "../components/UserProfile";
import GuestPanel from "../components/GuestPanel";
import HomeGame from "../components/HomeGame";
import { StreakDays } from "../components/DailyStreakLine";
import Reveal from "../components/motion/Reveal";
import GamesGrid from "../components/GamesGrid";
import QuickPlay from "../components/QuickPlay";
import AdSlot from "../components/ads/AdSlot";
import AutoHeight from "../components/motion/AutoHeight";
import SwapText from "../components/motion/SwapText";
import { reducedFade, swap } from "../motion/variants";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { Button, Spinner } from "../components/ui";
import { useModal } from "../context/ModalContext";
import { useDailyCardState } from "../hooks/useDailyCardState";
import { useDailyStreak } from "../hooks/useDailyStreak";
import { DAILY_COPY } from "../utils/wordleDaily";
import { useAuthStatus } from "../hooks/useAuthStatus";
import { useLoginReveal } from "../hooks/useLoginReveal";
import type { RootState } from "../store";

// The Paris day, checked again when a tab returns to view and twice a minute, so an open page follows midnight.
const subscribeDay = (cb: () => void) => {
  const timer = window.setInterval(cb, 30_000);
  document.addEventListener("visibilitychange", cb);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", cb);
  };
};
const readDay = () => parisDateKey(new Date());

/** Runs before the first paint: a cached page from an earlier Paris day marks <html>, so LandPage.css hides that day's
 *  game name until today's has replaced it. Same date as `parisDateKey`, inline because no bundle has loaded yet. */
const oldDayScript = (renderedDay: string) =>
  `try{if(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())!=="${renderedDay}")document.documentElement.dataset.oldDay=""}catch(e){}`;

/** The same for a browser that holds a session (key: useAuthStatus): LandPage.css then never shows it the sign-up card. */
const PLAYER_SCRIPT = `try{if(localStorage.getItem("refreshToken"))document.documentElement.dataset.player=""}catch(e){}`;

/** `notice`: server-rendered bar above the hero (LegalChangeNotice), passed in so it stays a server component.
 *  `renderedDay`: the Paris day the server rendered this page for ("YYYY-MM-DD"), so its HTML names that day's game. */
const Landpage = ({ notice, renderedDay }: { notice?: ReactNode; renderedDay: string }) => {
  const navigate = useNavigate();
  // Opacity-only swap under reduced motion; null (pre-hydration) counts as not reduced (UI-20).
  const swapVariants = useReducedMotionSafe() ? reducedFade : swap;
  const { user } = useSelector((state: RootState) => state.user);
  // "unknown" in the server's HTML and until hydration: what oldDayScript and the hero's swap key need to know.
  const heroAuth = useAuthStatus();
  // The profile card fades in on a fresh login only (never on a cold load of an existing session).
  const profileReveal = useLoginReveal();
  // From here on React knows who is looking.
  useLayoutEffect(() => { if (heroAuth !== "unknown") delete document.documentElement.dataset.player; }, [heroAuth]);
  // A solo Tic-Tac-Toe is running: a 1v1 found meanwhile would end it, so the banner's button waits.
  const [ticTacToeRuns, setTicTacToeRuns] = useState(false);
  const { open } = useModal();
  const dailyCards = useDailyCardState();
  // A player with a streak and a daily left today gets one line: the streak, then the daily still open.
  const { count: streak } = useDailyStreak();
  const openDaily = streak > 0 ? dailyCards.openDaily : null;

  const openGame = (id: string, urlPath: string) => navigate(urlPath, { state: { id } });
  // The hero's main button names today's game and opens the game it names. The page is cached, so its HTML can be from
  // an earlier day: oldDayScript then hides that name before the first paint, until the right one is here.
  const day = useSyncExternalStore(subscribeDay, readDay, () => renderedDay);
  const todaysGame = useMemo(() => {
    const id = dailyGameId(games, new Date(day));
    return games.find((g) => g.id === id) ?? games[0];
  }, [day]);
  useLayoutEffect(() => {
    if (day === readDay()) delete document.documentElement.dataset.oldDay;
  }, [day]);

  return (
    <div className="app-shell">
      {/* Only in the server's HTML: a script rendered in the browser never runs. */}
      {heroAuth === "unknown" && <script dangerouslySetInnerHTML={{ __html: oldDayScript(renderedDay) + PLAYER_SCRIPT }} />}
      <Navigation type="full" />

      <main className="page">
        {notice}
        {/* ===== HERO ===== */}
        <section id="play" className="hero">
          <div className="hero-grain" aria-hidden="true" />
          <div className="hero-inner">
            {/* Hero entrances are slide-only (no opacity fade): these elements
                are server-rendered, and starting them at opacity 0 would make
                the static page paint incomplete until hydration. */}
            <motion.div className="hero-badge" role="note" aria-label="FREE · NO SIGN-UP NEEDED · NEW GAME EVERY WEEK" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
              <span className="hero-badge-dot" />
              <span className="hero-badge-t-full">FREE · NO SIGN-UP NEEDED · NEW GAME EVERY WEEK</span>
              <span className="hero-badge-t-mid" aria-hidden="true">FREE · NO SIGN-UP · NEW GAME WEEKLY</span>
              <span className="hero-badge-t-short" aria-hidden="true">FREE · NO SIGN-UP · WEEKLY GAMES</span>
            </motion.div>
            {/* LCP element: slide-only entrance (no opacity fade) so its first
                paint isn't deferred to the animation — keeps mobile LCP honest. */}
            <motion.h1 className="font-display hero-h1" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.4, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}>
              Test your <span className="hero-h1-iq">hoops IQ.</span><br />Play one. Then play them&nbsp;all.
            </motion.h1>
            <motion.p className="hero-lead" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}>
              NBA trivia. Build a streak, climb the global board, and challenge friends when you're ready.
            </motion.p>
            <motion.div className="hero-cta-row" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.4, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}>
              <Button size="lg" className="hero-today" aria-label={`Play ${todaysGame.name}, today's game`} onClick={() => openGame(todaysGame.id, todaysGame.urlPath)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                {/* The key: a cached page's old name is replaced on the spot, never faded out in view; midnight still swaps. */}
                <SwapText key={heroAuth === "unknown" ? "server" : "browser"} className="hero-today-name">{`Play ${todaysGame.name}`}</SwapText>
              </Button>
              <Button size="lg" variant="secondary" href="/all-games">See all games</Button>
            </motion.div>
            <div className="hero-foot">
              <motion.div className="hero-stats" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.4, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}>
                <div className="hero-stat">
                  <span className="tnum font-display hero-stat-num" style={{ color: "var(--brand)" }}>{playableGames.length}</span>
                  <span className="hero-stat-lbl">GAMES</span>
                </div>
                {user && (
                  <>
                    <div className="hero-stat-sep" />
                    <div className="hero-stat">
                      <span className="tnum font-display hero-stat-num">{user.points.toLocaleString("en-US")}</span>
                      <span className="hero-stat-lbl">YOUR POINTS</span>
                    </div>
                  </>
                )}
              </motion.div>
              {/* Closed, the box is 0px tall, so the hero is as before for everyone without the line. */}
              <AutoHeight>
                <AnimatePresence mode="wait">
                  {openDaily && (
                    <motion.p key={openDaily} className="dstreak-home" variants={swapVariants} initial="hidden" animate="visible" exit="exit">
                      <SwapText swapKey={streak}>
                        <StreakDays count={streak} />. Today's {DAILY_COPY[openDaily].todays} is still open.
                      </SwapText>
                    </motion.p>
                  )}
                </AnimatePresence>
              </AutoHeight>
            </div>
          </div>
        </section>

        {/* ===== PLAY 1V1, AND THE SAME GAME TO TRY ALONE ===== */}
        <QuickPlay otherSolo={ticTacToeRuns} />

        {/* ===== ACCOUNT: a game to play alone, and the sign-up card (visitor) / profile ===== */}
        <section id="account" className="engage-section" aria-label="Play alone, and your account">
          <HomeGame gameId="tictactoe" onSoloChange={setTicTacToeRuns} />
          <Reveal id="account-card" className="engage-card">
            {user ? <motion.div className="profile-card" {...profileReveal}><UserProfile /></motion.div>
              : heroAuth === "player" ? <div className="profile-card is-waiting"><Spinner label="Loading your profile" /></div>
                : <GuestPanel />}
          </Reveal>
        </section>

        {/* ===== GAMES GRID ===== */}
        <GamesGrid id="games-grid" title="Pick a game" subtitle="Jump straight in." />

        {/* Ad slot between two sections, the games and the feedback band (renders nothing while ads are off),
            RULE 10.1: AdSlot owns the 150 px clearance from the tiles above and the band below. */}
        <AdSlot placement="landing" />

        {/* ===== FEEDBACK BAND ===== */}
        <section className="feedback-section">
          <Reveal amount={0.1}>
            <div className="feedback-band">
              <div className="feedback-band-left">
                <div className="feedback-band-icon">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
                </div>
                <div>
                  <h3 className="font-display" style={{ fontSize: 16 }}>Got 20 seconds?</h3>
                  <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 2 }}>Tell us what to build next. No login required.</p>
                </div>
              </div>
              <button className="feedback-band-btn" onClick={() => open("feedback")}>Share feedback</button>
            </div>
          </Reveal>
        </section>
      </main>
    </div>
  );
};

export default Landpage;
