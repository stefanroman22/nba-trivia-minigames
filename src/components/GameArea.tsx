"use client";
import type { ReactNode } from 'react';
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useDispatch } from 'react-redux';
import { games, playableGames, visibleGames, railBackground } from '../utils/GameUtils';
import { RANDOM_CARD, drawRandom, type RandomDraw } from '../utils/randomGame';
import { useModal } from '../context/ModalContext';
import { useMultiplayer } from '../context/MultiplayerContext';
import { useRoomGuard } from '../hooks/useRoomGuard';
import GameResult from './GameResult';
import SoloSeriesBoard from './SoloSeriesBoard';
// OnlineMatch's stylesheet stays here, in its old place in the import order: the CSS cascade is unchanged
// and FriendPlay's lobby uses its .om-dots before any match has loaded the chunk below.
import '../styles/Multiplayer.css';
import MultiplayerPanel from './MultiPlayer/MultiplayerPanel';
import { renderGame, preloadGameRenderer } from '../Game Renderers/RenderGame';
import type { AppDispatch } from '../store';
import { applyAward, clearRankUp, type AwardReceipt } from '../store/userSlice';
import { showErrorAlert } from '../utils/Alerts';
import type { Difficulty, Game, GameData } from '../types/types';
import type { AnswerReview } from '../types/review';
import { reviewRounds } from '../utils/reviewRounds';
import { apiFetch, getAccessToken } from '../utils/Api';
import { addGuestPoints } from '../utils/guestPoints';
import { recordGuestStreak } from '../utils/guestStreak';
import { setSoloRunSaver } from '../utils/soloRun';
import { flushSeenToServer, markPeekedSeen, markSeen, syncSeenFromServer } from '../utils/seen';
import { BACKEND_ORIGIN } from '../configurations/backend';
import SwapText from './motion/SwapText';
import LevelTag from './LevelTag';
import { levelName, type SeriesLength } from '../utils/seriesView';
import AutoHeight, { AutoSize } from './motion/AutoHeight';
import DifficultySwitch from './DifficultySwitch';
import DailyStreakLine from './DailyStreakLine';
import { useDailyStreak } from '../hooks/useDailyStreak';
import { useDailyCardState } from '../hooks/useDailyCardState';
import { useHoldHeightAfterRoom } from '../hooks/useHoldHeightAfterRoom';
import { useDifficulty } from '../hooks/useDifficulty';
import { levelPoints, SERIES_ROUNDS } from '../utils/gameScoring';
import { readFriendRound, type FriendRound } from '../utils/friendRound';
import { DAILY_COPY, confirmLeaveDailyRun, dailyQid, fetchDailyStatus, formatDailyCountdown, isDailyLockGame, resumeDailyPlay, setDailyRunInProgress, type DailyLockGame, type DailyStatus } from '../utils/wordleDaily';
import { keepRound, loadRound, type KeptRound } from '../utils/keptRound';
import { beforeDailyReset, findDailyBoard, loadDailyBoard, saveDailyBoard, type DailyBoard } from '../utils/dailyResume';
import { NEXT_GAME_ID, clearStart, requestSeries, requestStart, seriesRequested, startRequested, type SeriesAsk } from '../utils/nextGame';
import { keepBest, planSeries, recordGame, seriesDone, seriesTotal, swapNext, type SoloSeries } from '../utils/soloSeries';
import { randomLevel } from '../utils/randomLevel';
import { dailyRecheckDelay } from '../utils/dailyCountdown';
import ErrorBoundary from './ErrorBoundary';
import { Stage, CourtLoader, Button, Chip } from './ui';
import { FeedbackSlotContext } from '../context/FeedbackSlotContext';
import { RunEndContext, type RunEnd } from '../context/RunEndContext';
import { FOCUSABLE } from '../hooks/useFocusTrap';
import { fadeIn, reducedFade, swap } from "../motion/variants";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { preloadable, whenIdle } from "../utils/preloadable";
import { bringIntoView } from "../utils/bringIntoView";
import "../styles/MiniGame.css";

// The online match screen is needed only once a search, room or match starts: its own chunk, fetched when
// the page goes idle, when the player reaches for the Multiplayer card, or as soon as a match exists.
const OnlineMatch = preloadable(() => import("./MultiPlayer/OnlineMatch"));
const preloadOnline = () => { OnlineMatch.preload().catch(() => undefined); };

// NOTE: there is deliberately no hand-maintained list of content-stage game ids here any more.
// Whether a game hugs its content or fills the stage is declared by the game
// itself via <GameFrame fill>, and `.playing-wrap` reads that with :has() (see
// MiniGame.css). The old hand-maintained id list drifted out of sync and left
// several games with 100-230px of dead space above the Exit button.

const RAIL_STRIP_KEY = "sq:rail-strip-x";
// The games of a solo series: not the daily puzzles, which can be played only once a day.
const SERIES_POOL = playableGames.filter((g) => !isDailyLockGame(g.id));
const drawLevel = (used: Difficulty[]) => randomLevel(Math.random, used);
// Shortest time the loader stays up after Play (Rule 3.1), counted from the press while the data
// loads: the idle fade-out plus the loader's fade-in take 500 ms (Stage), so it is fully on screen
// for ~300 ms and never flashes.
const LOADING_HOLD_MS = 800;
// Where the player is typing: focus there is theirs, the board's input never takes it away.
const TEXT_FIELD = "input, textarea, select, [contenteditable]";
// How long Play waits for a daily game's played-today check before it shows anyway (the server still
// enforces the lock on the start request).
const DAILY_STATUS_WAIT_MS = 4000;

/** The saved unfinished board to resume for a daily-status answer: only on a locked day, and only for the
 *  `day` the server named (loading with that day also drops a board saved on another day). */
function resumableBoard(game: DailyLockGame, status: DailyStatus | null): DailyBoard | null {
  if (!status?.day) return null;
  const board = loadDailyBoard(game, status.day);
  return status.locked ? board : null;
}

interface GameAreaProps {
  /** The page's game, or RANDOM_CARD.id: then every Play draws a game and a level, and plays it right here. */
  gameId?: string;
  /** Another game was picked in the rail or the chip strip, and nothing holds the player here. */
  onPickGame?: (game: Pick<Game, "id" | "urlPath">) => void;
  /** Rows under the stage, in its column (a game page's How to play). */
  children?: ReactNode;
  /** The area is one section of a page (home): one game with no list of others and no Multiplayer card, and closing the
   *  game never scrolls the page to its top. */
  embedded?: boolean;
  /** A solo run was started, or is over. */
  onSoloChange?: (inProgress: boolean) => void;
  /** The level for someone who never picked one for this game (Medium when left out). */
  defaultDifficulty?: Difficulty;
  /** Deal the first run on mount, with no press, no scroll and no focus. Until its first pick the run counts as
   *  not started: nothing is locked, no question is used up and nothing is timed. Never pass it for a daily game.
   *  An unfinished round of this session comes back instead of a new deal (utils/keptRound.ts). */
  dealOnMount?: boolean;
}

/** One game to play: the chip strip (phone), the rail (desktop), the stage and the Multiplayer card. The game pages
 *  (MiniGame) and the home page (QuickPlay) both render this one. */
function GameArea({ gameId: pageId, onPickGame, children, embedded = false, onSoloChange, defaultDifficulty, dealOnMount = false }: GameAreaProps) {
  const random = pageId === RANDOM_CARD.id;
  // The random page's current run; null on its idle card, where no game is known yet.
  const [draw, setDraw] = useState<RandomDraw | null>(null);
  const gameId = random ? draw?.game.id : pageId;
  const dealFirst = dealOnMount && !isDailyLockGame(gameId);
  // The home page's Series Winner is kept until it is finished: leaving never ends it.
  const keeps = embedded && pageId === "series-winner";
  // Opened by a daily game's Next, or by Random game or Play series after a game (utils/nextGame.ts): Play is pressed already.
  const [firstSeries] = useState(() => (random ? seriesRequested() : null));
  const [startFirst] = useState(() => firstSeries !== null || (!embedded && startRequested(pageId)));
  // The series being played on the random page; the ref is what a run that is still loading reads.
  const [series, setSeriesState] = useState<SoloSeries<Game> | null>(null);
  const seriesRef = useRef<SoloSeries<Game> | null>(null);
  const setSeries = (s: SoloSeries<Game> | null) => { seriesRef.current = s; setSeriesState(s); };
  // Its standings are on the stage; and the best total on this device before it, for its end.
  const [standingsUp, setStandingsUp] = useState(false);
  const [seriesBest, setSeriesBest] = useState<number | null>(null);
  // Opacity-only idle swap under reduced motion; null (pre-hydration) counts as not reduced (UI-20).
  const swapVariants = useReducedMotionSafe() ? reducedFade : swap;
  const { count: streakCount, pending: streakPending } = useDailyStreak();
  const dispatch = useDispatch<AppDispatch>();
  const { open } = useModal();
  const { mp } = useMultiplayer();
  const { confirmLeave } = useRoomGuard();
  const dailyCards = useDailyCardState();
  const shownGame = games.find(g => g.id === gameId);
  const game = shownGame;
  // What the page says it is: the drawn game while one runs, else Random game itself.
  // An online game started here is played here too, whichever it is, and stays unknown until its intro says it.
  const shown = (random && mp.phase !== "lobby" && !mp.gameHidden && mp.game) || (game ?? (random ? RANDOM_CARD : undefined));
  const [loading, setLoading] = useState(dealFirst || startFirst);
  const [gameStarted, setGameStarted] = useState(dealFirst || startFirst);
  // The run was dealt by itself (dealOnMount) and nobody has picked an answer yet.
  const [untouched, setUntouched] = useState(dealFirst);
  // The same, for focusFirstIn: the board of a dealt run never takes the focus.
  const dealtRef = useRef(dealFirst);
  const [gameData, setGameData] = useState<GameData[]>([]);
  const [score, setScore] = useState(0);
  // The idle switch's pick (games with difficulties: saved per game); Play, Play again
  // and the instructions' Play deal it.
  const { difficulty, setDifficulty, ready: difficultyReady } = useDifficulty(game, defaultDifficulty);
  // A shared result's link names the round it came from (utils/friendRound.ts): Play opens that round, for no points,
  // until it has been finished once. Read before the first client paint, like the saved level.
  const [friendRound, setFriendRound] = useState<FriendRound | null>(null);
  useLayoutEffect(() => {
    setFriendRound(gameId === "series-winner" && !embedded ? readFriendRound(window.location.search) : null);
  }, [gameId, embedded]);
  // The friend's round this run is playing (null = a normal run), kept through the end screen.
  const [runFriend, setRunFriend] = useState<FriendRound | null>(null);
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
    if (!el || dealtRef.current || window.matchMedia("(pointer: coarse)").matches) return;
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
  // The points this run has earned so far, told by its board (onScore): saved when the player leaves halfway (settleRun).
  const runScoreRef = useRef(0);
  const noteScore = useCallback((points: number) => { runScoreRef.current = points; }, []);
  // The kept round being played (home page), and the points of this run that are saved already: a resumed run
  // saves only what it earns on top.
  const keptRef = useRef<KeptRound | null>(null);
  const [runPicks, setRunPicks] = useState<string[]>([]);
  const paidRef = useRef(0);
  const keep = (change: Partial<KeptRound>) => {
    if (!game || !keptRef.current) return;
    keptRef.current = { ...keptRef.current, ...change };
    keepRound(game.id, keptRef.current);
  };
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
  // What this run pays per right answer and at most: its level's points, when levels pay differently.
  const [runPays, setRunPays] = useState({ each: 0, max: 0 });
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
  }, [pageId]);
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
  }, [pageId]);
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

  // Code-split screens, fetched once the page is idle (after first paint): this game's board, so Play
  // never waits on it, and the online match screen.
  useEffect(() => whenIdle(() => {
    void preloadGameRenderer(gameId);
    // On the home page it comes with the search itself: most visitors there never play online.
    if (!embedded) preloadOnline();
  }), [gameId, embedded]);

  // An online match takes over the whole stage area. A friend-room lobby does
  // NOT — the stage stays idle (with Play disabled) while the room card waits.
  const inLobby = mp.phase === "lobby";
  const online = mp.phase !== "idle" && !inLobby;
  // A search, room or match exists (or was resumed): the match screen is next, fetch it now.
  const mpActive = mp.phase !== "idle";
  // The end of a series is about the series, not about the game it happened to end on.
  const seriesOver = mp.phase === "results" && Boolean(mp.series?.done);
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
  // The friend's round is over: Play and Play again deal normal games, and a reload does not bring it back.
  const dropFriendRound = () => {
    setFriendRound(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("r");
      url.searchParams.delete("b");
      window.history.replaceState(null, "", url);
    } catch {
      // History API refused (sandboxed frame): the address just keeps it
    }
  };
  // `drawn`: the random page's pick for this run, not in state yet.
  const startRun = async (dealt: boolean, drawn?: RandomDraw, game = drawn?.game ?? shownGame) => {
    if (!game || startingRef.current) return;
    if (drawn) setDraw(drawn);
    setUntouched(dealt);
    dealtRef.current = dealt;
    setLoading(true);
    setGameStarted(true);
    dispatch(clearRankUp());
    setScore(0);
    setShowResult(false);
    setStandingsUp(false);
    setEndedInPlace(false);
    setReview(undefined);
    awardedRef.current = false;
    runScoreRef.current = 0;
    paidRef.current = 0;
    keptRef.current = null;
    runIdRef.current += 1;
    const runId = runIdRef.current;
    startingRef.current = runId;
    setRunKey(runId);
    // The loader plays on the stage: bring it up when the page is scrolled past it (Play again under a tall board,
    // Rule 4.9). The board brings itself into view when it mounts (GameFrame).
    if (!dealt) requestAnimationFrame(() => { if (stageColRef.current) bringIntoView(stageColRef.current); });
    runDayRef.current = undefined;
    setRunDay(undefined);
    runDifficultyRef.current = undefined;
    const friend = dealt ? null : friendRound;
    setRunFriend(friend);
    // A daily game's saved unfinished board for today (its play is already recorded): resumed, never claimed
    // again. Read again at the press, not from the state: another tab may have played on (its newer guesses
    // count) or finished it (save cleared: the claim below then answers "Already played today").
    // Past the reset that status named, its day is over: claim as usual (a day still locked resumes below).
    let resume = isDailyLockGame(game.id) && resumeBoard && beforeDailyReset(dailyStatus?.nextResetAt)
      ? loadDailyBoard(game.id, resumeBoard.day)
      : null;
    setResumeBoard(null);
    // The unfinished round to go on with: on arrival the last one played, on Play the one on the chosen level.
    const kept = keeps ? loadRound(game.id, dealt ? undefined : difficulty) : null;
    // The data loads during the hold: the account's seen set first (signed in, waited on for at most
    // 1.5 s), then the game's data.
    const hold = new Promise((resolve) => setTimeout(resolve, kept && dealt ? 0 : LOADING_HOLD_MS));
    const seen = kept ? Promise.resolve() : syncSeenFromServer(game.id);
    try {
      // The board's code chunk comes first, for every game (usually already in from the idle preload):
      // the data request can spend something (a daily game's play is recorded by it), so it is sent only
      // once the board can be shown. A chunk that will not load ends the press with the usual error
      // notice and claims nothing; pressing Play again tries the chunk again.
      const chunkIn = await preloadGameRenderer(game.id);
      const dailyGame = isDailyLockGame(game.id) ? game.id : null;
      const load = async (): ReturnType<Game["fetchData"]> => {
        if (kept) return { success: true, data: kept.data as GameData[], difficulty: kept.level as Difficulty };
        if (resume) return resumeDailyPlay(resume);
        if (friend) return game.fetchData({ ids: friend.ids });
        const claimed = await (game.difficulties ? game.fetchData({ difficulty: drawn?.level ?? difficulty, peek: dealt }) : game.fetchData());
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
        if (swapSeriesGame()) return;
        if (!dealt) game.handleError({ title: "Couldn't load the game", message: "Check your connection and try again." });
        setGameStarted(false);
        setDraw(null);
        if (seriesRef.current) setStandingsUp(true);
      } else if (result.success) {
        setGameData(result.data ?? []);
        runDayRef.current = result.day;
        setRunDay(result.day);
        // The level fetchData dealt this board on (this press's pick, not the live switch; a friend's round has its own).
        const level = result.difficulty ?? drawn?.level ?? difficulty;
        runDifficultyRef.current = game.difficulties ? level : undefined;
        setRunPays(levelPoints(game, level) ?? { each: game.pointsPerCorrect, max: game.maxPoints });
        setRunGuesses(resume?.guesses ?? []);
        setRunPicks(kept?.picks ?? []);
        if (keeps) {
          keptRef.current = kept ?? { level, data: result.data ?? [], picks: [], paid: 0 };
          paidRef.current = keptRef.current.paid;
          keep({});
          if (kept && !dealt) markKeptSeen();
        }
      } else if (drawn && result.locked) {
        // A daily played today after all (in another tab): draw again.
        startingRef.current = 0;
        startRandom();
        return;
      } else {
        if (swapSeriesGame()) return;
        if (result.gone) dropFriendRound(); // the next Play is a normal game
        if (!dealt) game.handleError(result.error ?? { title: "Something went wrong", message: "Please try again." });
        setGameStarted(false);
        setDraw(null);
        if (seriesRef.current) setStandingsUp(true);
      }
      setLoading(false);
    } finally {
      if (startingRef.current === runId) startingRef.current = 0;
    }
  };

  // The random page: any game but the one just played and a daily already played today.
  const lastDrawRef = useRef<string | undefined>(undefined);
  const drawnDailiesRef = useRef(new Set<string>());
  const startRandom = () => {
    if (startingRef.current) return;
    const next = drawRandom(playableGames.filter((g) =>
      g.id !== lastDrawRef.current && !dailyCards.card(g.id).locked && !drawnDailiesRef.current.has(g.id)));
    if (!next) return;
    setSeries(null);
    lastDrawRef.current = next.game.id;
    if (isDailyLockGame(next.game.id)) drawnDailiesRef.current.add(next.game.id);
    void startRun(false, next);
  };
  // A solo series, on the random page: from any other page it opens there. Every game is drawn beforehand.
  const startSeries = ({ games: count, level }: SeriesAsk) => {
    if (startingRef.current) return;
    setSeries(planSeries(SERIES_POOL, count, level, drawLevel));
    playSeriesGame();
  };
  const playSeriesGame = () => {
    const s = seriesRef.current;
    if (s) void startRun(false, s.plan[s.results.length]);
  };
  // A series game that would not load is replaced once; if that fails too, the standings offer to try again.
  const swapSeriesGame = () => {
    const swapped = seriesRef.current && swapNext(seriesRef.current, SERIES_POOL, drawLevel);
    if (!swapped) return false;
    setSeries(swapped);
    startingRef.current = 0;
    playSeriesGame();
    return true;
  };
  const showStandings = () => {
    setStandingsUp(true);
    setGameStarted(false);
    setDraw(null);
    setGameData([]);
    glideToIdle();
  };
  const handleStart = () => (random ? startRandom() : void startRun(false));

  // A kept round dealt before a reload: what it peeked is forgotten, so its questions are marked by their ids.
  const markKeptSeen = () => {
    if (game && keptRef.current) markSeen(game.id, (keptRef.current.data as { match_id: string }[]).map((s) => s.match_id));
  };

  // Its first pick makes it a run like any other: its questions count as shown and its time starts now.
  const touchRun = () => {
    if (game) markPeekedSeen(game.id);
    markKeptSeen();
    playStartRef.current = Date.now();
    setUntouched(false);
  };

  // Back on the idle card (Close game, mid-game or after the end): the game may have run below the fold.
  const glideToIdle = () => {
    // After the layout settles, so the check sees the idle stage.
    requestAnimationFrame(() => {
      const el = stageColRef.current;
      if (!el || !mountedRef.current) return;
      if (embedded) return bringIntoView(el);
      const r = el.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= window.innerHeight) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "instant" : "smooth" });
    });
  };

  const handleRestart = async () => {
    dispatch(clearRankUp());
    setSeries(null);
    setStandingsUp(false);
    setGameStarted(false);
    setDraw(null);
    setGameData([]);
    setScore(0);
    setShowResult(false);
    setEndedInPlace(false);
    setReview(undefined);
    glideToIdle();
  };

  // The stage back on its idle card, whatever was on it.
  const closeRun = () => {
    setSeries(null);
    setStandingsUp(false);
    setGameData([]);
    setGameStarted(false);
    setDraw(null);
    setLoading(false);
    // Close game while the board fades into a result screen lands on the idle card, not the result.
    setShowResult(false);
    setScore(0);
    setEndedInPlace(false);
    setReview(undefined);
  };
  const handleExit = () => {
    settleRun();
    closeRun();
    glideToIdle();
  };

  // Another game under the same area: its first render is already its own idle card, so the last game's data never
  // reaches this one's board.
  const [shownPage, setShownPage] = useState(pageId);
  if (shownPage !== pageId) {
    setShownPage(pageId);
    setSeriesState(null);
    setStandingsUp(false);
    setDraw(null);
    setLoading(false);
    setGameStarted(false);
    setUntouched(false);
    setGameData([]);
    setScore(0);
    setShowResult(false);
    setEndedInPlace(false);
    setReview(undefined);
    setDailyStatus(undefined);
    setResumeBoard(null);
  }
  useEffect(() => {
    dispatch(clearRankUp()); // the previous game's result is left
    seriesRef.current = null;
    awardedRef.current = false;
    runScoreRef.current = 0;
    runIdRef.current += 1;
    startingRef.current = 0;
  }, [pageId, dispatch]);

  // The dealt run, or the one another page asked for (Next game, a random game, a series), once the saved level is
  // read (it decides what is dealt). After the reset above, which would drop a run started before it.
  const startReady = random || difficultyReady || !game?.difficulties;
  useEffect(() => {
    clearStart();
    if (!startReady || !(dealFirst || startFirst)) return;
    if (firstSeries) startSeries(firstSeries);
    else if (random) startRandom();
    else void startRun(!startFirst);
    // Once per mount: the run itself changes nothing this depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealFirst, startFirst, startReady]);

  // Log a finished single-player game exactly once (guarded by awardedRef).
  // The session log is also what awards the points: the server records the
  // GameSession, clamps the score and credits the account in one step, then
  // reports back what it actually granted. We trust that number, not ours —
  // the client no longer tells the backend how many points it deserves.
  //
  // This runs in the background: the result screen never waits on it, so a
  // slow or failed request can't delay or break the reveal.
  // `over` false: a kept round left halfway, which goes on later. `total` is the run's score so far.
  const awardPoints = async (total: number, over = true) => {
    if (awardedRef.current) return;
    awardedRef.current = over;
    if (!game) return;
    const paid = paidRef.current;
    const finalScore = total - paid;
    if (paid > 0 && finalScore <= 0) return; // all of it was saved when the player left
    paidRef.current = total;
    const runId = runIdRef.current;
    const day = runDayRef.current;
    const level = runDifficultyRef.current;
    // Guests have no account to credit: keep a display-only total for this tab, credited at signup (utils/guestPoints).
    const signedIn = !!getAccessToken();
    // A friend's round pays nothing, on the account or on this tab: it can be replayed knowing the answers.
    const friendly = !!runFriend;
    if (friendly) dropFriendRound();
    if (!signedIn && !friendly) addGuestPoints(finalScore);
    // A guest's daily streak: kept on this device, recorded before the request so a slow or failed award can't lose it.
    if (!signedIn && day && isDailyLockGame(game.id)) recordGuestStreak(day, finalScore);
    try {
      // apiFetch only attaches the JWT when one exists, so guests log anonymously
      // and are simply awarded nothing.
      const response = await apiFetch(`${BACKEND_ORIGIN}/trivia/log-session/`, {
        method: "POST",
        keepalive: true, // a score saved while the page closes still arrives
        body: JSON.stringify({
          game: game.id,
          mode: friendly ? "challenge" : "single",
          score: finalScore,
          duration_ms: playStartRef.current ? Date.now() - playStartRef.current : 0,
          // Solo Wordle / Contexto: the day daily-play claimed, unchanged (never computed here).
          ...(day ? { day } : {}),
          // Games with difficulties only: the level the board was dealt on (none otherwise).
          ...(level ? { difficulty: level } : {}),
        }),
      });
      if (friendly) return; // nothing was earned, so there is nothing to apply or to warn about
      const data = await response.json().catch(() => ({}));
      // Only complain about the run the player is still looking at.
      const current = mountedRef.current && runIdRef.current === runId;
      if (data.error) {
        if (current) showErrorAlert(data.error, "Your score wasn't saved");
      } else if (!response.ok) {
        // Refused without our own `error` body: a throttle (429) or a server failure. Say so, rather
        // than let the score vanish; a guest has nothing saved either way.
        const why = response.status === 429
          ? "You've played a lot in a short time, so this score wasn't saved. Take a short break, then play on."
          : typeof data.detail === "string" ? data.detail : "Please try again later.";
        if (current && signedIn) showErrorAlert(why, "Your score wasn't saved");
      } else if (typeof data.awarded === "number") {
        // The server has already credited the account; the receipt carries its totals, the new rank
        // and progress, so applying it late (even after Play again) can't drift from the backend.
        // Its rank-up line belongs to this run's result only.
        dispatch(applyAward(current ? data as AwardReceipt : { ...(data as AwardReceipt), rank_up: null, streak_bonus: 0 }));
      }
    } catch (err) {
      console.error("Network error:", err);
    }
  };

  // A solo run left halfway (another game, Close game, a 1v1 or room, another page, a reload, logging out) keeps the
  // points it had earned: they are saved like a finished game's, once per run (awardedRef). Not for a daily game (its
  // board is saved instead and finished later that day) nor a friend's round (it pays nothing). The home page's kept round
  // goes on after it, and later saves only what it earns on top. True when it saved.
  const settleRun = () => {
    if (!game || awardedRef.current || isDailyLockGame(game.id) || runFriend || runScoreRef.current <= paidRef.current) return false;
    void awardPoints(runScoreRef.current, !keeps);
    if (keeps) {
      keep({ paid: paidRef.current });
      playStartRef.current = Date.now(); // the time so far went with those points
    }
    flushSeenToServer(game.id);
    return true;
  };

  // A player in an online match or a friend room is held there: the other games look locked but stay pressable, and
  // a press asks before leaving. A solo run holds nobody.
  // A run that ended in place is over too (its ScorePanel shows), though the board stays on screen.
  const soloInProgress = gameStarted && !showResult && !endedInPlace && !untouched;
  const heldOnline = online || inLobby;
  // The latest render's functions, for the listeners and the unmount below.
  const leaveRef = useRef({ settleRun, closeRun });
  useLayoutEffect(() => { leaveRef.current = { settleRun, closeRun }; });
  // This page is left (any link, the browser's Back).
  useEffect(() => () => { leaveRef.current.settleRun(); }, []);
  // Left by a reload, by closing the tab or by going to another site; and the account's own end, logging out.
  useEffect(() => {
    if (!soloInProgress) return;
    let saved = false;
    const onHide = () => { saved = leaveRef.current.settleRun() || saved; };
    // Back on the same page out of the browser's cache: that run is paid, so it is over.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted && saved && !keeps) leaveRef.current.closeRun(); };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    setSoloRunSaver(() => { if (leaveRef.current.settleRun() && !keeps) leaveRef.current.closeRun(); });
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      setSoloRunSaver(null);
    };
  }, [soloInProgress, keeps]);
  // A search, a room or a match started: the solo run is over, and one still loading never comes up behind it.
  useEffect(() => {
    if (!mpActive || !soloInProgress) return;
    if (startingRef.current) { runIdRef.current += 1; startingRef.current = 0; }
    leaveRef.current.settleRun();
    leaveRef.current.closeRun();
  }, [mpActive, soloInProgress]);
  useEffect(() => { onSoloChange?.(soloInProgress); }, [onSoloChange, soloInProgress]);
  // Picking another game while in a room or match asks first (useRoomGuard), then goes;
  // searching and the "Match ended" screen just leave, and so does a solo run (settleRun). The current game's own item does nothing.
  // `start`: the game starts by itself on its page.
  const goToGame = (g: Pick<Game, "id" | "urlPath">, start = false) => {
    if (g.id === pageId) return;
    const pick = () => { if (start) requestStart(g.id); onPickGame?.(g); };
    if (mp.phase !== "idle") { void confirmLeave().then((ok) => { if (ok) pick(); }); return; }
    pick();
  };
  // A daily game cannot be played again today: its end and its locked idle card offer one other game instead.
  const nextGame = isDailyLockGame(gameId) && !random ? visibleGames.find((g) => g.id === NEXT_GAME_ID) : undefined;
  const playNext = () => { if (nextGame) goToGame(nextGame, true); };

  // ---- Derive the single-player stage phase ----
  let stage: "idle" | "loading" | "playing" | "result" | "standings";
  if (standingsUp && series) stage = "standings";
  else if (showResult) stage = "result";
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

  // A resumable day is not locked: the same Play button (same slot and key) resumes the saved board.
  const dailyLocked = isDailyLockGame(gameId) && !!dailyStatus?.locked && !resumeBoard;
  const dailyPending = isDailyLockGame(gameId) && dailyStatus === undefined;

  // A daily run in progress (its play is already recorded; the board is saved after each guess and can be
  // finished today): Close game below says so first, and the browser warns before a reload or closing the tab.
  // Going to another game or page does not ask: the saved board stays, so nothing is lost.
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

  const pays = levelPoints(game, difficulty);
  // What the end of a run offers (ScoreActions). Inside a series only its next step.
  const playSeries = (ask: SeriesAsk) => {
    if (random) return startSeries(ask);
    requestSeries(ask);
    goToGame(RANDOM_CARD);
  };
  const seriesOn = series !== null && !(standingsUp && seriesDone(series));
  const runEnd: RunEnd = seriesOn ? {
    again: seriesDone(series) ? { label: "See results", onPlay: showStandings } : { label: "Next game", onPlay: playSeriesGame },
    series: `Series: ${seriesTotal(series)}/${series.results.length * 100} after ${series.results.length} of ${series.plan.length} games`,
  } : {
    again: series ? { label: "Play again", onPlay: () => startSeries({ games: series.plan.length as SeriesLength, level: series.level }) }
      : random ? { label: "Random again", onPlay: startRandom }
        : nextGame && { label: "Next game", onPlay: playNext },
    onChangeGame: () => open("gamePicker", { solo: true, currentId: random ? undefined : pageId, onPick: (g: Game) => goToGame(g), onRandom: () => (random ? startRandom() : goToGame(RANDOM_CARD, true)) }),
    onSeries: () => open("matchOptions", { title: "Play series", solo: true, onPick: (count, level) => playSeries({ games: count, level }) }),
  };
  const renderStage = () => {
    switch (stage) {
      case "idle":
        return (
          <div className="idle">
            {/* Two groups, one under the other; side by side on a phone held sideways (MiniGame.css), so Play is
                on the first screen at every size (Rule 2.1). */}
            <div className="idle-about">
            <div className="idle-thumb" style={{ backgroundImage: shown?.backgroundImage }} />
            <div className="idle-head">
              <p className="idle-name font-display">{shown?.name}</p>
              <p style={{ fontSize: 14, color: "var(--muted)", lineHeight: 1.5 }}>{shown?.description}</p>
            </div>
            <div className="idle-chips">
              <Chip>{random ? `${playableGames.length} games` : game?.roundsLabel ?? "5 rounds"}</Chip>
              {random && <Chip>random level</Chip>}
              {friendRound ? <Chip>no points</Chip> : (game?.maxPoints ?? 0) > 0 && (
                <Chip>up to <span className="tnum" style={{ color: "var(--brand)", fontWeight: 700, marginLeft: 4 }}>{game?.maxPoints.toLocaleString("en-US")}</span> pts</Chip>
              )}
            </div>
            </div>
            <div className="idle-go">
            {/* The shell's difficulty switch (Rule 2.1): only a game that declares difficulties gets it
                (omitted otherwise, Rule 4.2a). A friend room, a locked daily game, or one whose lock
                check is still pending has no Play to pick for, so it fades out there and the stage's
                AutoHeight glides the gap away. */}
            <AnimatePresence initial={false}>
              {game?.difficulties && !inLobby && !dailyLocked && !dailyPending && (
                <motion.div key="difficulty" className="idle-diff-wrap" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                  {friendRound ? (
                    <p className="idle-friend">
                      A friend got <span className="tnum">{friendRound.hits} of {SERIES_ROUNDS}</span> right on this round. Can you {friendRound.hits === SERIES_ROUNDS ? "match" : "beat"} that?
                    </p>
                  ) : (
                    <DifficultySwitch value={difficulty} onChange={setDifficulty} ready={difficultyReady} />
                  )}
                  {/* Levels that pay differently say so. The line is always there, so a pick moves nothing; it is
                      hidden until the saved level is read, like the switch's thumb. */}
                  {pays && !friendRound && (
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
                      {nextGame && <Button className="idle-next" onClick={playNext}>Next: {nextGame.name}</Button>}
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
          </div>
        );
      case "loading":
        // The random page names what was drawn while it loads.
        return <CourtLoader label={draw ? `${draw.game.name}${draw.level ? `, ${levelName(draw.level)}` : ""}` : "Warming up the court…"} />;
      case "playing":
        return (
          <div className="playing-wrap" ref={focusFirstIn} data-untouched={untouched || undefined}>
            <RunEndContext.Provider value={runEnd}>
            <FeedbackSlotContext.Provider value={feedbackSlot}>
              <ErrorBoundary inline>
              {renderGame({
                gameId: game?.id,
                gameData,
                pointsPerCorrect: runPays.each,
                onScore: noteScore,
                levelTag: random && draw?.level && <LevelTag level={draw.level} />,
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
                  // Its first end only, like the award.
                  if (series && !awardedRef.current) {
                    const played = recordGame(series, finalScore, runPays.max);
                    setSeries(played);
                    if (seriesDone(played)) setSeriesBest(keepBest(played));
                  }
                  // Fire-and-forget: the reveal doesn't wait for the award.
                  void awardPoints(finalScore);
                  // The questions dealt this game, one batched request to the account.
                  if (game) flushSeenToServer(game.id);
                  if (opts?.inPlace) setEndedInPlace(true);
                  else setShowResult(true);
                },
                onPlayAgain: handleStart,
                onClose: handleRestart,
                onFirstPick: untouched ? touchRun : undefined,
                picks: runPicks,
                onPicks: keeps ? (picks) => keep({ picks }) : undefined,
                // Solo daily run only: the Paris day the server claimed for it (the share text carries it, the
                // board is saved under it) and the saved guesses it resumes from.
                day: runDay,
                dailyGuesses: runGuesses,
                friendHits: runFriend?.hits,
                // Normally unused: Play preloads the board's chunk under the loading phase.
                fallback: <CourtLoader label="Warming up the court…" />,
              })}
              </ErrorBoundary>
            </FeedbackSlotContext.Provider>
            </RunEndContext.Provider>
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
      case "standings":
        return series && (
          <RunEndContext.Provider value={runEnd}><SoloSeriesBoard series={series} best={seriesBest} onClose={handleRestart} /></RunEndContext.Provider>
        );
      case "result":
        // Wordle and Contexto are once per day: Play again would only hit the daily lock, so their result offers Close game alone.
        return <RunEndContext.Provider value={runEnd}><GameResult score={score} maxPoints={runPays.max} onPlayAgain={isDailyLockGame(gameId) && !random ? undefined : handleStart} onClose={handleRestart} onReport={reportable ? openReport : undefined} /></RunEndContext.Provider>;
    }
  };

  // One chip whose label swaps (SwapText): three conditional <Chip>s reused one element and
  // changed its text instantly (UI_SHELL_CONSTRAINTS "State labels swap, never snap").
  const roomChip = (
    <Chip variant="brand" dot>
      <SwapText>
        {online ? (mp.roomType === "friend" ? "PRIVATE MATCH" : "ONLINE 1V1") : inLobby ? "PRIVATE ROOM" : series && stage !== "standings" ? `GAME ${Math.min(series.plan.length, series.results.length + (endedInPlace || showResult ? 0 : 1))} OF ${series.plan.length}` : shown?.tag}
      </SwapText>
    </Chip>
  );

  // .game-layout is the grid from 820px up (.game-grid is display: contents there), so the How to play
  // row (children) sits in the stage's own column. is-room: a private room is open (MiniGame.css)
  return (
    <div className="game-layout" data-dealing={(untouched && stage !== "idle") || undefined}>
    <div ref={gridRef} className={`game-grid${inLobby ? " is-room" : ""}`}>
      {!embedded && (
      <>
      {/* Mobile game strip */}
      <div className="rail-strip" ref={railStripRef} onScroll={saveRailStrip}>
        <button aria-current={random ? "true" : undefined} className={`rail-chip is-random${random ? " is-active" : ""}${heldOnline ? " is-locked" : ""}`} onClick={() => goToGame(RANDOM_CARD)}>{RANDOM_CARD.name}</button>
        {visibleGames.map((g) => (
          <button
            key={g.id}
            aria-current={g.id === pageId ? "true" : undefined}
            className={`rail-chip${g.id === pageId ? " is-active" : ""}${heldOnline && g.id !== pageId ? " is-locked" : ""}`}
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
        {/* Above the scrolling list, so it is there however far down the current game is. */}
        <button aria-current={random ? "true" : undefined} className={`rail-item is-random${random ? " is-active" : ""}${heldOnline ? " is-locked" : ""}`} onClick={() => goToGame(RANDOM_CARD)}>
          <span className="rail-thumb" style={{ backgroundImage: RANDOM_CARD.railImage }} />
          <span className="rail-meta">
            <span className="rail-name">{RANDOM_CARD.name}</span>
            <span className="rail-sub">{RANDOM_CARD.note}</span>
          </span>
        </button>
        <div className="rail-list" ref={railListRef}>
          {visibleGames.map((g) => (
            <button
              key={g.id}
              disabled={g.id === "coming-soon" || dailyCards.card(g.id).locked}
              onClick={() => goToGame(g)}
              aria-current={g.id === pageId ? "true" : undefined}
              className={`rail-item${g.id === pageId ? " is-active" : ""}${dailyCards.card(g.id).locked ? " is-played" : ""}${heldOnline && g.id !== pageId ? " is-locked" : ""}`}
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
      </>
      )}

      {/* Center stage */}
      <section className="stage-col" ref={stageColRef}>
        <div className="stage-title">
          {embedded
            ? <h2 className="font-display stage-name">{game?.name}</h2>
            : <h1 className="font-display" style={{ fontSize: "clamp(19px,2.6vw,26px)" }}>{seriesOver ? <SwapText>Series</SwapText> : random ? <SwapText>{shown?.name}</SwapText> : shown?.name}</h1>}
          {!embedded && !seriesOver && (
            <button className="info-btn" aria-label="How to play" onClick={() => shown && open("instructions", { game: shown, onPlay: stage === "idle" && !heldOnline && !dailyLocked && !dailyPending ? handleStart : undefined })}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
            </button>
          )}
          <AutoSize axis="width" style={{ marginLeft: "auto" }}>
            {embedded ? (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={mpActive ? "room" : "all"} className="stage-side" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                  {mpActive && roomChip}
                </motion.div>
              </AnimatePresence>
            ) : roomChip}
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
      {!embedded && (
        <aside className="game-aside" aria-label="Multiplayer" onPointerEnter={preloadOnline} onPointerDown={preloadOnline} onFocus={preloadOnline}>
          <MultiplayerPanel game={random ? undefined : game} random={random} soloInProgress={soloInProgress} />
        </aside>
      )}
    </div>
    {children}
    </div>
  );
}

export default GameArea;
