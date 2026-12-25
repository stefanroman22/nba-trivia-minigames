"use client";
import type { ReactNode } from 'react';
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigate } from '../../hooks/useNavigate';
import { useDispatch } from 'react-redux';
import { games, playableGames, visibleGames, railBackground } from '../../utils/GameUtils';
import Navigation from '../../components/Navigation';
import { useModal } from '../../context/ModalContext';
import { useMultiplayer } from '../../context/MultiplayerContext';
import { useRoomGuard } from '../../hooks/useRoomGuard';
import GameResult from '../../components/GameResult';
// OnlineMatch's stylesheet stays here, in its old place in the import order: the CSS cascade is unchanged
// and FriendPlay's lobby uses its .om-dots before any match has loaded the chunk below.
import '../../styles/Multiplayer.css';
import MultiplayerPanel from '../../components/MultiPlayer/MultiplayerPanel';
import { renderGame, preloadGameRenderer } from '../../Game Renderers/RenderGame';
import type { AppDispatch } from '../../store';
import { applyAward, type AwardReceipt } from '../../store/userSlice';
import { showErrorAlert } from '../../utils/Alerts';
import type { Difficulty, Game, GameData } from '../../types/types';
import type { AnswerReview } from '../../types/review';
import { reviewRounds } from '../../utils/reviewRounds';
import { roundsShareText, type RoundMark } from '../../utils/shareResult';
import { useShareButton } from '../../hooks/useShareButton';
import { apiFetch, getAccessToken } from '../../utils/Api';
import { addGuestPoints } from '../../utils/guestPoints';
import { recordGuestStreak } from '../../utils/guestStreak';
import { flushSeenToServer, syncSeenFromServer } from '../../utils/seen';
import { BACKEND_ORIGIN } from '../../configurations/backend';
import SwapText from '../../components/motion/SwapText';
import AutoHeight, { AutoSize } from '../../components/motion/AutoHeight';
import DifficultySwitch from '../../components/DifficultySwitch';
import DailyStreakLine from '../../components/DailyStreakLine';
import { useDailyStreak } from '../../hooks/useDailyStreak';
import { GAME_IN_PROGRESS } from '../../constants/messages';
import { useDailyCardState } from '../../hooks/useDailyCardState';
import { useHoldHeightAfterRoom } from '../../hooks/useHoldHeightAfterRoom';
import { useDifficulty } from '../../hooks/useDifficulty';
import { levelPoints } from '../../utils/gameScoring';
import { DAILY_COPY, confirmLeaveDailyRun, dailyQid, fetchDailyStatus, formatDailyCountdown, isDailyLockGame, resumeDailyPlay, setDailyRunInProgress, type DailyLockGame, type DailyStatus } from '../../utils/wordleDaily';
import { beforeDailyReset, findDailyBoard, loadDailyBoard, saveDailyBoard, type DailyBoard } from '../../utils/dailyResume';
import { dailyRecheckDelay } from '../../utils/dailyCountdown';
import ErrorBoundary from '../../components/ErrorBoundary';
import { Stage, CourtLoader, Button, Chip } from '../../components/ui';
import { FeedbackSlotContext } from '../../context/FeedbackSlotContext';
import { FOCUSABLE } from '../../hooks/useFocusTrap';
import { fadeIn, reducedFade, swap } from "../../motion/variants";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { preloadable, whenIdle } from "../../utils/preloadable";
import AdSlot from "../../components/ads/AdSlot";
import "../../styles/MiniGame.css";

// The online match screen is needed only once a search, room or match starts: its own chunk, fetched when
// the page goes idle, when the player reaches for the Multiplayer card, or as soon as a match exists.
const OnlineMatch = preloadable(() => import("../../components/MultiPlayer/OnlineMatch"));
const preloadOnline = () => { OnlineMatch.preload().catch(() => undefined); };

// NOTE: there is deliberately no hand-maintained list of content-stage game ids here any more.
// Whether a game hugs its content or fills the stage is declared by the game
// itself via <GameFrame fill>, and `.playing-wrap` reads that with :has() (see
// MiniGame.css). The old hand-maintained id list drifted out of sync and left
// several games with 100-230px of dead space above the Exit button.

const RAIL_STRIP_KEY = "sq:rail-strip-x";
// Shortest time the loader stays up after Play (Rule 3.1), counted from the press while the data
// loads: the idle fade-out plus the loader's fade-in take 500 ms (Stage), so it is fully on screen
// for ~300 ms and never flashes.
const LOADING_HOLD_MS = 800;
// Where the player is typing: focus there is theirs, the board's input never takes it away.
const TEXT_FIELD = "input, textarea, select, [contenteditable]";
// How long Play waits for a daily game's played-today check before it shows anyway (the server still
// enforces the lock on the start request).
const DAILY_STATUS_WAIT_MS = 4000;

/** The spoiler-free Share result text of a game that ends on the full-screen result (Series Winner,
 *  Name the Club, Guess the Award Winner): one verdict per round read from its review, never a name. Undefined
 *  for every other game (the in-place games share from their own ScorePanel). */
function resultShareText(review: AnswerReview | undefined): string | undefined {
  if (!review) return undefined;
  const mark = (right: boolean): RoundMark => (right ? "hit" : "miss");
  switch (review.game) {
    case "series-winner":
      return roundsShareText({ game: review.game, marks: review.rounds.map((r) => mark(r.pick !== null && r.pick === r.winner)) });
    case "name-logo":
    case "guess-mvps":
      return roundsShareText({ game: review.game, marks: review.rounds.map((r) => mark(r.pick !== null && r.correct)) });
    default:
      return undefined;
  }
}

/** The saved unfinished board to resume for a daily-status answer: only on a locked day, and only for the
 *  `day` the server named (loading with that day also drops a board saved on another day). */
function resumableBoard(game: DailyLockGame, status: DailyStatus | null): DailyBoard | null {
  if (!status?.day) return null;
  const board = loadDailyBoard(game, status.day);
  return status.locked ? board : null;
}

function MiniGame({ children }: { children?: ReactNode }) {
  // Opacity-only idle swap under reduced motion; null (pre-hydration) counts as not reduced (UI-20).
  const swapVariants = useReducedMotionSafe() ? reducedFade : swap;
  const { count: streakCount, pending: streakPending } = useDailyStreak();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { open } = useModal();
  const { mp } = useMultiplayer();
  const { confirmLeave } = useRoomGuard();
  const pathname = usePathname();
  // Every game is routed at its urlPath, so the URL alone resolves the game —
  // deep-links and reloads included.
  const gameId = games.find(g => g.urlPath === pathname)?.id;
  const game = games.find(g => g.id === gameId);
  const [loading, setLoading] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);
  const [gameData, setGameData] = useState<GameData[]>([]);
  const [score, setScore] = useState(0);
  // The idle switch's pick (games with difficulties: saved per game, Medium by default); Play, Play again
  // and the instructions' Play deal it.
  const { difficulty, setDifficulty, ready: difficultyReady } = useDifficulty(game);
  const [showResult, setShowResult] = useState(false);
  // An in-place game (answers stay on screen) has ended: its ScorePanel now owns
  // the only "Close game", so the shell's leave link becomes "Report a problem" or is hidden (one per screen).
  const [endedInPlace, setEndedInPlace] = useState(false);
  // The finished game's answer review: which questions it dealt, for "Report a problem".
  const [review, setReview] = useState<AnswerReview | undefined>(undefined);
  // The shell feedback slot node (in .playing-wrap, above Exit) that every game's
  // "Correct! +10" popup portals into — one consistent spot across all games.
  const [feedbackSlot, setFeedbackSlot] = useState<HTMLDivElement | null>(null);
  // Epoch ms the current single-player play started (set when the stage
  // enters "playing") — feeds the session timer + duration logging.
  const playStartRef = useRef(0);
  // Pressing Play unmounts the focused button; hand focus to the playing board's first input (else its
  // first control). Callback ref: runs when .playing-wrap mounts, never on first page load (idle). A game
  // that waits for its names list first shows a Spinner, so the board (.gf) mounts later: watch for it,
  // rather than land on the only control already there, the shell's Close game.
  const focusWatchRef = useRef<MutationObserver | null>(null);
  const focusFirstIn = useCallback((el: HTMLDivElement | null) => {
    focusWatchRef.current?.disconnect();
    focusWatchRef.current = null;
    // Skip on touch devices: focusing an <input> there opens the soft keyboard and shrinks the 100dvh stage.
    if (!el || window.matchMedia("(pointer: coarse)").matches) return;
    // True once settled: focus handed to the board, or the player already put it in the board or a text
    // field themselves. Focus left on a button (the How to play (i) it returned to, say) is taken over.
    const settle = () => {
      const board = el.querySelector<HTMLElement>(".gf");
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body && (board?.contains(active) || active.matches(TEXT_FIELD))) return true;
      const target = board?.querySelector<HTMLElement>("input:not([disabled])") ?? board?.querySelector<HTMLElement>(FOCUSABLE);
      if (!target) return false;
      target.focus({ preventScroll: true });
      return true;
    };
    if (settle()) return;
    const watch = new MutationObserver(() => {
      if (!settle()) return;
      watch.disconnect();
      if (focusWatchRef.current === watch) focusWatchRef.current = null;
    });
    watch.observe(el, { childList: true, subtree: true });
    focusWatchRef.current = watch;
  }, []);
  const prevStageRef = useRef("idle");
  // Guarantees a finished game awards profile points exactly once — shared by
  // the result-overview and the in-place (answers-in-view) end paths.
  const awardedRef = useRef(false);
  // Bumped on every new run (Play / game switch) and read back when the
  // background log-session call lands, so a slow response from a previous run
  // can't surface an error alert over a run that's already been restarted.
  const runIdRef = useRef(0);
  // The run the playing board belongs to (state, so the renderer's onGameEnd carries its own run), and
  // the last run whose board left the stage. An onGameEnd from another run is dropped; one from the
  // retired run (Close game) only awards its decided result, once, and ends nothing.
  const [runKey, setRunKey] = useState(0);
  const retiredRunRef = useRef(0);
  const playingRunRef = useRef(0);
  // Daily games: the Paris day daily-play claimed this run for, sent back unchanged with its score.
  const runDayRef = useRef<string | undefined>(undefined);
  // The same day as state, set in the same batch as the run's data, so the board (the daily games' share
  // text and saved board) gets it as a prop without reading the ref during render.
  const [runDay, setRunDay] = useState<string | undefined>(undefined);
  // Games with difficulties: the level this run's board was dealt on, sent with its score (a pick
  // changed after Play must not relabel the finished game).
  const runDifficultyRef = useRef<Difficulty | undefined>(undefined);
  // The most this run can pay (its level's, when levels pay differently), for "/ N" and "perfect" on the result.
  const [runMaxPoints, setRunMaxPoints] = useState(0);
  // The guesses the running daily board starts from: a resumed run's saved ones, else none.
  const [runGuesses, setRunGuesses] = useState<string[]>([]);
  const mountedRef = useRef(false);
  const stageColRef = useRef<HTMLElement | null>(null);

  // Mobile game strip: keep the horizontal position the player left it at across game switches
  // (each switch mounts a fresh page), instead of jumping back to the first chip. Before paint, so
  // there's no visible jump; if the current game's chip would be off-screen, bring it into view.
  const railStripRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const strip = railStripRef.current;
    if (!strip) return;
    try {
      strip.scrollLeft = Number(sessionStorage.getItem(RAIL_STRIP_KEY)) || 0;
    } catch {
      // storage blocked: start at the beginning
    }
    const active = strip.querySelector<HTMLElement>('[aria-current="true"]');
    if (active) {
      const a = active.getBoundingClientRect();
      const box = strip.getBoundingClientRect();
      if (a.left < box.left || a.right > box.right) strip.scrollLeft += a.left - box.left - 16;
    }
  }, [gameId]);
  // Desktop games list: the open game is in view, clear of the bottom fade (the list's padding-bottom): centred
  // on load and on a game change, then moved only as far as needed while the list's height glides with the stage. Only the list scrolls, never
  // the page, and once the player has scrolled it (its position is not the one left here) it stays theirs.
  const railListRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const list = railListRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !active) return;
    const fade = parseFloat(getComputedStyle(list).paddingBottom);
    let left = list.scrollTop;
    const showActive = (center: boolean) => {
      if (Math.abs(list.scrollTop - Math.min(left, list.scrollHeight - list.clientHeight)) > 1) return;
      const top = active.offsetTop - list.offsetTop;
      const room = list.clientHeight - fade;
      const bottom = top + active.offsetHeight;
      if (top < list.scrollTop || bottom > list.scrollTop + room) {
        if (center) list.scrollTop = top - (room - active.offsetHeight) / 2;
        else list.scrollTop = top < list.scrollTop ? top : bottom - room;
      }
      left = list.scrollTop;
    };
    showActive(true);
    const ro = new ResizeObserver(() => showActive(false));
    ro.observe(list);
    return () => ro.disconnect();
  }, [gameId]);
  const saveRailStrip = () => {
    try {
      sessionStorage.setItem(RAIL_STRIP_KEY, String(railStripRef.current?.scrollLeft ?? 0));
    } catch {
      // storage blocked: the position just isn't remembered
    }
  };
  // Daily games only (Wordle, Contexto): whether this account/browser already played today's puzzle.
  // Re-checked every time we land on idle for one, so it's fresh both on
  // first load and after finishing a run (Close game). undefined = not known yet (Play waits for it,
  // so it never shows and then turns into the lock line); null = the check failed (Play shows, the
  // server still gates it).
  const [dailyStatus, setDailyStatus] = useState<DailyStatus | null | undefined>(undefined);
  // Today's unfinished board saved on this device (utils/dailyResume.ts), for the day the server says is
  // locked: Play then resumes it instead of the played-today note. Read only in effects (the page is
  // server-rendered), null on every other path.
  const [resumeBoard, setResumeBoard] = useState<DailyBoard | null>(null);
  const [, forceCountdownTick] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Arrival from a shared result (`?s=<game>`, src/utils/shareResult.ts): drop the marker from the address
  // bar without a reload, so a URL copied from here stays clean. Only `s` goes; other params and the hash
  // stay. No storage, cookie or request. Next's native-History integration does the rest: `null` data lets
  // its patched replaceState copy the router's own history state and sync usePathname/useSearchParams
  // (passing history.state, which carries `__NA`, would skip that sync and leave the router on `?s=`). The
  // patch is installed by the app router's effect, which runs after this child's on mount: hence the tick.
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (!params.has("s")) return;
        params.delete("s");
        const rest = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
      } catch {
        // History API refused (sandboxed frame): the marker just stays in the address bar.
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  // Code-split screens, fetched once the page is idle (after first paint): this game's board, so Play
  // never waits on it, and the online match screen.
  useEffect(() => whenIdle(() => {
    void preloadGameRenderer(gameId);
    preloadOnline();
  }), [gameId]);

  // An online match takes over the whole stage area. A friend-room lobby does
  // NOT — the stage stays idle (with Play disabled) while the room card waits.
  const inLobby = mp.phase === "lobby";
  const online = mp.phase !== "idle" && !inLobby;
  // A search, room or match exists (or was resumed): the match screen is next, fetch it now.
  const mpActive = mp.phase !== "idle";
  // ...and so is the match's board (the room's game, which the host can switch): a reload into a live match
  // fetches both at once instead of the board only after the match screen mounts.
  const mpGameId = mp.game?.id;
  useEffect(() => {
    if (!mpActive) return;
    preloadOnline();
    void preloadGameRenderer(mpGameId);
  }, [mpActive, mpGameId]);
  // The stacked page keeps its height after a room/match ends (the footer would jump up otherwise).
  const gridRef = useRef<HTMLDivElement | null>(null);
  useHoldHeightAfterRoom(gridRef, inLobby || online);

  // The run whose Play is still loading (0 = none): a second press of Play (a double click, or a press on
  // the idle screen while it fades out) is ignored instead of starting a second run, which for a daily
  // game hit the 423 lock and dropped the board of the run that had already claimed the day.
  const startingRef = useRef(0);
  const handleStart = async () => {
    if (!game || startingRef.current) return;
    setLoading(true);
    setGameStarted(true);
    setScore(0);
    setShowResult(false);
    setEndedInPlace(false);
    setReview(undefined);
    awardedRef.current = false;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    startingRef.current = runId;
    setRunKey(runId);
    runDayRef.current = undefined;
    setRunDay(undefined);
    runDifficultyRef.current = undefined;
    // A daily game's saved unfinished board for today (its play is already recorded): resumed, never claimed
    // again. Read again at the press, not from the state: another tab may have played on (its newer guesses
    // count) or finished it (save cleared: the claim below then answers "Already played today").
    // Past the reset that status named, its day is over: claim as usual (a day still locked resumes below).
    let resume = isDailyLockGame(game.id) && resumeBoard && beforeDailyReset(dailyStatus?.nextResetAt)
      ? loadDailyBoard(game.id, resumeBoard.day)
      : null;
    setResumeBoard(null);
    // The data loads during the hold: the account's seen set first (signed in, waited on for at most
    // 1.5 s), then the game's data.
    const hold = new Promise((resolve) => setTimeout(resolve, LOADING_HOLD_MS));
    const seen = syncSeenFromServer(game.id);
    try {
      // The board's code chunk comes first, for every game (usually already in from the idle preload):
      // the data request can spend something (a daily game's play is recorded by it), so it is sent only
      // once the board can be shown. A chunk that will not load ends the press with the usual error
      // notice and claims nothing; pressing Play again tries the chunk again.
      const chunkIn = await preloadGameRenderer(game.id);
      const dailyGame = isDailyLockGame(game.id) ? game.id : null;
      const load = async () => {
        if (resume) return resumeDailyPlay(resume);
        const claimed = await (game.difficulties ? game.fetchData({ difficulty }) : game.fetchData());
        // A fresh daily claim saves its empty board the moment it resolves (not after the loader's hold), so
        // a reload during the loader or before the first guess resumes too.
        if (dailyGame && claimed.success && claimed.day) {
          const qid = dailyQid(dailyGame, claimed.data?.[0]);
          if (qid) saveDailyBoard({ game: dailyGame, day: claimed.day, qid, guesses: [] });
        }
        // "Already played" with nothing resumed: the idle check may have missed today's saved board.
        if (dailyGame && claimed.locked) {
          resume = await findDailyBoard(dailyGame, () => fetchDailyStatus(dailyGame));
          if (resume) return resumeDailyPlay(resume);
        }
        return claimed;
      };
      const [result] = await Promise.all([chunkIn ? seen.then(load) : null, hold]);
      // The player switched games (or left) meanwhile: this run is gone, so is its answer.
      if (runIdRef.current !== runId || !mountedRef.current) return;
      if (!result) {
        game.handleError({ title: "Couldn't load the game", message: "Check your connection and try again." });
        setGameStarted(false);
      } else if (result.success) {
        setGameData(result.data ?? []);
        runDayRef.current = result.day;
        setRunDay(result.day);
        // The level fetchData dealt this board on (this press's pick, not the live switch).
        runDifficultyRef.current = game.difficulties ? difficulty : undefined;
        setRunMaxPoints(levelPoints(game, difficulty)?.max ?? game.maxPoints);
        setRunGuesses(resume?.guesses ?? []);
      } else {
        game.handleError(result.error ?? { title: "Something went wrong", message: "Please try again." });
        setGameStarted(false);
      }
      setLoading(false);
    } finally {
      if (startingRef.current === runId) startingRef.current = 0;
    }
  };

  const handleRestart = async () => {
    setGameStarted(false);
    setGameData([]);
    setScore(0);
    setShowResult(false);
    setEndedInPlace(false);
    setReview(undefined);
    // On a phone the game ran below the fold: once it closes and the stage is idle again, glide back up
    // if the stage is not fully in view (after the layout settles, so the check sees the idle stage).
    requestAnimationFrame(() => {
      const el = stageColRef.current;
      if (!el || !mountedRef.current) return;
      const r = el.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= window.innerHeight) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    });
  };

  const handleExit = () => {
    setGameData([]);
    setGameStarted(false);
    setLoading(false);
    // Close game while the board fades into a result screen lands on the idle card, not the result.
    setShowResult(false);
    setScore(0);
    setEndedInPlace(false);
    setReview(undefined);
  };

  useEffect(() => {
    setLoading(false);
    setGameStarted(false);
    setGameData([]);
    setScore(0);
    setShowResult(false);
    setEndedInPlace(false);
    setReview(undefined);
    awardedRef.current = false;
    runIdRef.current += 1;
    startingRef.current = 0;
  }, [gameId]);

  // Log a finished single-player game exactly once (guarded by awardedRef).
  // The session log is also what awards the points: the server records the
  // GameSession, clamps the score and credits the account in one step, then
  // reports back what it actually granted. We trust that number, not ours —
  // the client no longer tells the backend how many points it deserves.
  //
  // This runs in the background: the result screen never waits on it, so a
  // slow or failed request can't delay or break the reveal.
  const awardPoints = async (finalScore: number) => {
    if (awardedRef.current) return;
    awardedRef.current = true;
    if (!game) return;
    const runId = runIdRef.current;
    const day = runDayRef.current;
    const level = runDifficultyRef.current;
    // Guests have no account to credit: keep a display-only total for this tab (GuestPanel).
    const signedIn = !!getAccessToken();
    if (!signedIn) addGuestPoints(finalScore);
    // A guest's daily streak: kept on this device, recorded before the request so a slow or failed award can't lose it.
    if (!signedIn && day && isDailyLockGame(game.id)) recordGuestStreak(day, finalScore);
    try {
      // apiFetch only attaches the JWT when one exists, so guests log anonymously
      // and are simply awarded nothing.
      const response = await apiFetch(`${BACKEND_ORIGIN}/trivia/log-session/`, {
        method: "POST",
        body: JSON.stringify({
          game: game.id,
          mode: "single",
          score: finalScore,
          duration_ms: playStartRef.current ? Date.now() - playStartRef.current : 0,
          // Solo Wordle / Contexto: the day daily-play claimed, unchanged (never computed here).
          ...(day ? { day } : {}),
          // Games with difficulties only: the level the board was dealt on (none otherwise).
          ...(level ? { difficulty: level } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      // Only complain about the run the player is still looking at.
      const current = mountedRef.current && runIdRef.current === runId;
      if (data.error) {
        if (current) showErrorAlert(data.error, "Saving your score failed!");
      } else if (!response.ok) {
        // Refused without our own `error` body: a throttle (429) or a server failure. Say so, rather
        // than let the score vanish; a guest has nothing saved either way.
        const why = response.status === 429
          ? "You've played a lot in a short time, so this score wasn't saved. Take a short break, then play on."
          : typeof data.detail === "string" ? data.detail : "Please try again later.";
        if (current && signedIn) showErrorAlert(why, "Saving your score failed!");
      } else if (typeof data.awarded === "number") {
        // The server has already credited the account; the receipt carries its totals, the new rank
        // and progress, so applying it late (even after Play again) can't drift from the backend.
        dispatch(applyAward(data as AwardReceipt));
      }
    } catch (err) {
      console.error("Network error:", err);
    }
  };

  // A game is "locked in" while actively playing single-player, in an online
  // match, or waiting in a friend room. Locked rail/strip items stay pressable:
  // a press explains (solo) or asks before leaving (room or match).
  // A run that ended in place is over too (its ScorePanel shows), though the board stays on screen.
  const soloInProgress = gameStarted && !showResult && !endedInPlace;
  const inProgress = soloInProgress || online || inLobby;
  // Picking another game while in a room or match asks first (useRoomGuard), then goes;
  // searching and the "Match ended" screen just leave. The current game's own item does nothing.
  const goToGame = (g: Game) => {
    if (g.id === game?.id) return;
    if (mp.phase !== "idle") { void confirmLeave().then((ok) => { if (ok) navigate(g.urlPath, { state: { id: g.id } }); }); return; }
    if (inProgress) { showErrorAlert(GAME_IN_PROGRESS, "Game in progress", "Continue playing"); return; }
    navigate(g.urlPath, { state: { id: g.id } });
  };

  // ---- Derive the single-player stage phase ----
  let stage: "idle" | "loading" | "playing" | "result";
  if (showResult) stage = "result";
  else if (loading) stage = "loading";
  else if (gameStarted && gameData.length > 0) stage = "playing";
  else stage = "idle";

  // Stamp the play start whenever the stage transitions into "playing".
  useEffect(() => {
    if (stage === "playing" && prevStageRef.current !== "playing") {
      playStartRef.current = Date.now();
      playingRunRef.current = runKey;
    }
    // The board just left the stage (Close game, Play again, the result screen): its run is retired, so an
    // end beat that outlives it only awards (see onGameEnd below). The Stage keeps the board mounted
    // through its exit fade, so its own unmount cleanup (a pending end flushed by Close game) comes after
    // this effect. (Play again has already moved runKey on, hence the run recorded when the board came on.)
    if (prevStageRef.current === "playing" && stage !== "playing") retiredRunRef.current = playingRunRef.current;
    prevStageRef.current = stage;
  }, [stage, runKey]);

  // Daily games only: check the once-per-day gate whenever we land on idle for one. A locked day with a
  // saved unfinished board for the server's `day` is resumable; a board of another day is dropped.
  useEffect(() => {
    if (!isDailyLockGame(gameId) || stage !== "idle") { setDailyStatus(undefined); setResumeBoard(null); return; }
    let cancelled = false;
    fetchDailyStatus(gameId).then((status) => {
      if (cancelled) return;
      setDailyStatus(status);
      setResumeBoard(resumableBoard(gameId, status));
    });
    // A slow check (a cold backend) must not hold Play back: past the cap it counts as unknown (null), and
    // a late answer still lands and swaps to the lock line.
    const giveUp = window.setTimeout(() => { if (!cancelled) setDailyStatus((prev) => (prev === undefined ? null : prev)); }, DAILY_STATUS_WAIT_MS);
    return () => { cancelled = true; window.clearTimeout(giveUp); };
  }, [gameId, stage]);

  // While locked, ask again just after the reset, so an idle tab left open past Paris midnight offers
  // Play instead of a countdown stuck at zero. A check that fails, or still says locked (a device clock
  // ahead of the server's), tries again 30 s later. Coming back to the tab asks at once.
  useEffect(() => {
    if (!isDailyLockGame(gameId) || stage !== "idle" || !dailyStatus?.locked) return;
    let cancelled = false;
    const recheck = () => {
      fetchDailyStatus(gameId).then((status) => {
        if (cancelled) return;
        setDailyStatus((prev) => status ?? (prev ? { ...prev } : prev));
        if (status) setResumeBoard(resumableBoard(gameId, status));
      });
    };
    const id = window.setTimeout(recheck, dailyRecheckDelay(dailyStatus.nextResetAt));
    const onVisible = () => { if (!document.hidden) recheck(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearTimeout(id); document.removeEventListener("visibilitychange", onVisible); };
  }, [gameId, stage, dailyStatus]);

  const dailyCards = useDailyCardState();
  // A resumable day is not locked: the same Play button (same slot and key) resumes the saved board.
  const dailyLocked = isDailyLockGame(gameId) && !!dailyStatus?.locked && !resumeBoard;
  const dailyPending = isDailyLockGame(gameId) && dailyStatus === undefined;

  // A daily run in progress (its play is already recorded; the board is saved after each guess and can be
  // finished today): every way out asks first (Close game below, and useRoomGuard's confirmLeave behind
  // the Back arrow, the logo and the Games link) and the browser warns before a reload or closing the tab.
  const dailyRunGame = isDailyLockGame(gameId) && (stage === "loading" || stage === "playing") && !endedInPlace ? gameId : null;
  useEffect(() => {
    if (!dailyRunGame) return;
    setDailyRunInProgress(dailyRunGame);
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // older Chrome/Edge show the prompt only with returnValue set
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      setDailyRunInProgress(null);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dailyRunGame]);
  const requestExit = async () => {
    if (await confirmLeaveDailyRun()) handleExit();
  };

  // Tick the countdown copy once a minute while it's actually shown — the
  // deadline itself lives on the server response, this just forces a re-render.
  useEffect(() => {
    if (!dailyLocked) return;
    const id = setInterval(() => forceCountdownTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [dailyLocked]);

  // "Report a problem" (shell-owned, both end paths): the questions this game dealt, if any carry an id.
  const reportRounds = reviewRounds(review);
  const reportable = !!game && reportRounds.length > 0;
  const openReport = () => { if (game) open("reportQuestion", { game: game.id, rounds: reportRounds }); };
  // Share result on the full-screen result: this page is the solo path (an online match ends in OnlineMatch).
  const { shareLabel, share } = useShareButton();
  const shareText = resultShareText(review);
  const onShareResult = shareText ? () => share(shareText) : undefined;

  const pays = levelPoints(game, difficulty);
  const renderStage = () => {
    switch (stage) {
      case "idle":
        return (
          <div className="idle">
            <div className="idle-thumb" style={{ backgroundImage: game?.backgroundImage }} />
            <div className="idle-head">
              <p className="font-display" style={{ fontSize: 23, margin: 0 }}>{game?.name}</p>
              <p style={{ fontSize: 14, color: "var(--muted)", lineHeight: 1.5 }}>{game?.description}</p>
            </div>
            <div className="idle-chips">
              <Chip>{game?.roundsLabel ?? "5 rounds"}</Chip>
              {(game?.maxPoints ?? 0) > 0 && (
                <Chip>up to <span className="tnum" style={{ color: "var(--brand)", fontWeight: 700, marginLeft: 4 }}>{game?.maxPoints.toLocaleString("en-US")}</span> pts</Chip>
              )}
            </div>
            {/* The shell's difficulty switch (Rule 2.1): only a game that declares difficulties gets it
                (omitted otherwise, Rule 4.2a). A friend room, a locked daily game, or one whose lock
                check is still pending has no Play to pick for, so it fades out there and the stage's
                AutoHeight glides the gap away. */}
            <AnimatePresence initial={false}>
              {game?.difficulties && !inLobby && !dailyLocked && !dailyPending && (
                <motion.div key="difficulty" className="idle-diff-wrap" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                  <DifficultySwitch value={difficulty} onChange={setDifficulty} ready={difficultyReady} />
                  {/* Levels that pay differently say so. The line is always there, so a pick moves nothing; it is
                      hidden until the saved level is read, like the switch's thumb. */}
                  {pays && (
                    <p className={`idle-diff-pays${difficultyReady ? "" : " is-pending"}`} aria-live="polite">
                      <SwapText swapKey={difficulty}>{`${pays.each} points per correct answer, up to ${pays.max}`}</SwapText>
                    </p>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
            {/* One slot, three states: the Play button's height is reserved (.idle-action) so a
                swap never moves the chips; the countdown tick inside "locked" stays instant (timer). */}
            <div className="idle-action">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={inLobby ? "lobby" : dailyPending ? "pending" : dailyLocked && dailyStatus ? "locked" : "play"}
                  variants={swapVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  {inLobby ? (
                    <p className="idle-room-note">
                      You're in a private room.
                    </p>
                  ) : dailyPending ? null : dailyLocked && dailyStatus && isDailyLockGame(gameId) ? (
                    <>
                      <p className="idle-room-note">
                        Next {DAILY_COPY[gameId].puzzle} available in {formatDailyCountdown(dailyStatus.nextResetAt)}.
                      </p>
                      {/* The count can arrive after the note (the session check). A cached streak holds the line's
                          height until then, so the note stays put; otherwise the line fades in and the box glides. */}
                      <AutoHeight>
                        <AnimatePresence initial={false}>
                          {(streakCount > 0 || streakPending) && (
                            <motion.div key="streak" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                              <DailyStreakLine reserve={streakPending} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </AutoHeight>
                    </>
                  ) : (
                    <Button size="lg" onClick={handleStart}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg> Play
                    </Button>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        );
      case "loading":
        return <CourtLoader label="Warming up the court…" />;
      case "playing":
        return (
          <div className="playing-wrap" ref={focusFirstIn}>
            <FeedbackSlotContext.Provider value={feedbackSlot}>
              <ErrorBoundary inline>
              {renderGame({
                gameId: game?.id,
                gameData,
                pointsPerCorrect: game?.pointsPerCorrect,
                onGameEnd: (finalScore: number, opts?: { inPlace?: boolean; review?: AnswerReview }) => {
                  // A late end from another run (switched game, Play again) is dropped; the run that Close
                  // game just retired still gets its decided result awarded, below.
                  if (runKey !== runIdRef.current) return;
                  if (retiredRunRef.current === runKey) {
                    // Close game on a decided run: the Stage keeps the board mounted through its exit fade,
                    // so the renderer's end beat can still land in that window, or its unmount flush
                    // after it. Either way the screen is already idle, so only the award runs (once,
                    // awardedRef): no result screen, no end-in-place.
                    if (!awardedRef.current) {
                      void awardPoints(finalScore);
                      if (game) flushSeenToServer(game.id);
                    }
                    return;
                  }
                  setScore(finalScore);
                  setReview(opts?.review);
                  // Fire-and-forget: the reveal doesn't wait for the award.
                  void awardPoints(finalScore);
                  // The questions dealt this game, one batched request to the account.
                  if (game) flushSeenToServer(game.id);
                  if (opts?.inPlace) setEndedInPlace(true);
                  else setShowResult(true);
                },
                onPlayAgain: handleStart,
                onClose: handleRestart,
                // Solo daily run only: the Paris day the server claimed for it (the share text carries it, the
                // board is saved under it) and the saved guesses it resumes from.
                day: runDay,
                dailyGuesses: runGuesses,
                // Normally unused: Play preloads the board's chunk under the loading phase.
                fallback: <CourtLoader label="Warming up the court…" />,
              })}
              </ErrorBoundary>
            </FeedbackSlotContext.Provider>
            {/* Shell-owned feedback slot: game popups portal here so "Correct! +10"
                shows in one consistent spot in the gap above the leave link for every game.
                Hidden once an in-place game ends: the ScorePanel buttons take this spot (Rule 6.4). */}
            <div className={`feedback-slot${endedInPlace ? " is-ended" : ""}`} ref={setFeedbackSlot} role="status" aria-live="polite" aria-atomic="true" />
            {/* The one leave control while playing. Once an in-place game ends, its ScorePanel
                shows Play again + Close game, so this same link (same box, no shift) becomes
                "Report a problem"; a game with no reportable question hides and collapses it. */}
            <button
              className={`exit-link${endedInPlace ? (reportable ? " is-report" : " is-ended") : ""}`}
              onClick={endedInPlace && reportable ? openReport : requestExit}
            >
              <SwapText>{endedInPlace && reportable ? "Report a problem" : "Close game"}</SwapText>
            </button>
          </div>
        );
      case "result":
        // Wordle and Contexto are once per day: Play again would only hit the daily lock, so their result offers Close game alone.
        return <GameResult score={score} maxPoints={runMaxPoints} onPlayAgain={isDailyLockGame(gameId) ? undefined : handleStart} onClose={handleRestart} onReport={reportable ? openReport : undefined} onShare={onShareResult} shareLabel={shareLabel} />;
    }
  };

  return (
    <div className="app-shell">
      <Navigation type="back" />

      <main className="page game-page">
        {/* .game-layout is the grid from 820px up (.game-grid is display: contents there), so the How to play
            row (children) sits in the stage's own column. is-room: a private room is open (MiniGame.css) */}
        <div className="game-layout">
        <div ref={gridRef} className={`game-grid${inLobby ? " is-room" : ""}`}>
          {/* Mobile game strip */}
          <div className="rail-strip" ref={railStripRef} onScroll={saveRailStrip}>
            {visibleGames.map((g) => (
              <button
                key={g.id}
                aria-current={g.id === game?.id ? "true" : undefined}
                className={`rail-chip${g.id === game?.id ? " is-active" : ""}${inProgress && g.id !== game?.id ? " is-locked" : ""}`}
                disabled={g.id === "coming-soon" || dailyCards.card(g.id).locked}
                onClick={() => goToGame(g)}
              >
                {g.name}
              </button>
            ))}
          </div>

          {/* Desktop rail: sticky inside its own cell, which ends where the stage's rows end */}
          <div className="rail-cell">
          <aside className="rail" aria-label="All games">
            <div className="rail-head"><span>ALL GAMES</span><span>{playableGames.length}</span></div>
            <div className="rail-list" ref={railListRef}>
              {visibleGames.map((g) => (
                <button
                  key={g.id}
                  disabled={g.id === "coming-soon" || dailyCards.card(g.id).locked}
                  onClick={() => goToGame(g)}
                  aria-current={g.id === game?.id ? "true" : undefined}
                  className={`rail-item${g.id === game?.id ? " is-active" : ""}${dailyCards.card(g.id).locked ? " is-played" : ""}${inProgress && g.id !== game?.id ? " is-locked" : ""}`}
                >
                  <span className="rail-thumb" style={{ backgroundImage: railBackground(g) }} />
                  <span className="rail-meta">
                    <span className="rail-name">{g.name}</span>
                    <span className="rail-sub">
                      {dailyCards.card(g.id).label !== null
                        ? <SwapText swapKey="locked">{dailyCards.card(g.id).label}</SwapText>
                        : g.maxPoints > 0 ? `up to ${g.maxPoints.toLocaleString("en-US")} pts` : g.id === "coming-soon" ? "soon" : "opinion vote"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </aside>
          </div>

          {/* Center stage */}
          <section className="stage-col" ref={stageColRef}>
            <div className="stage-title">
              <h1 className="font-display" style={{ fontSize: "clamp(19px,2.6vw,26px)" }}>{game?.name}</h1>
              <button className="info-btn" aria-label="How to play" onClick={() => game && open("instructions", { game, onPlay: stage === "idle" && !dailyLocked && !dailyPending ? handleStart : undefined })}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
              </button>
              {/* One chip whose label swaps (SwapText): three conditional <Chip>s reused one element and
                  changed its text instantly (UI_SHELL_CONSTRAINTS "State labels swap, never snap"). */}
              <AutoSize axis="width" style={{ marginLeft: "auto" }}>
                <Chip variant="brand" dot>
                  <SwapText>
                    {online ? (mp.roomType === "friend" ? "PRIVATE MATCH" : "ONLINE 1V1") : inLobby ? "PRIVATE ROOM" : game?.tag}
                  </SwapText>
                </Chip>
              </AutoSize>
            </div>

            <Stage phaseKey={online ? "online" : stage}>
              {online ? (
                // A match screen whose chunk failed to load shows the stage's notice, not the full-page error;
                // Try again fetches the chunk first.
                <ErrorBoundary inline onRetry={OnlineMatch.preload}>
                  <OnlineMatch fallback={<CourtLoader label="Loading the game..." scale={0.8} />} />
                </ErrorBoundary>
              ) : renderStage()}
            </Stage>
          </section>

          {/* Aside: one merged Multiplayer card, same on mobile and desktop. */}
          {/* Reaching for the card (hover, press, keyboard focus) fetches the match screen if idle hasn't yet. */}
          <aside className="game-aside" aria-label="Multiplayer" onPointerEnter={preloadOnline} onPointerDown={preloadOnline} onFocus={preloadOnline}>
            <MultiplayerPanel game={game} soloInProgress={soloInProgress} />
          </aside>
        </div>
        {children}
        </div>
        {/* Ad slot (renders nothing while ads are off), RULE 10.1: below the whole game area (stage with its
            end-of-game panel, rail, Multiplayer card), never inside the stage; AdSlot owns the 150 px clearance. */}
        <AdSlot placement="game" />
      </main>
    </div>
  );
}

export default MiniGame;
