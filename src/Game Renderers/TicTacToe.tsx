import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import ScorePanel from "../components/ScorePanel";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { Button, GameFrame, Spinner } from "../components/ui";
import SwapText from "../components/motion/SwapText";
import { playerKey, useMultiplayer } from "../context/MultiplayerContext";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { apiFetch } from "../utils/Api";
import { useNames } from "../hooks/useNames";
import { buildNameLookup } from "../utils/questions";
import { normalizeAnswer } from "../utils/answerMatch";
import type { Criterion, GridConfig, OnGameEnd, OnScore, TicTacToeQuestion } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import { tttReview } from "../utils/turnReview";
import { durations, easing } from "../motion/tokens";
import { errorShake, popIn, reducedFade } from "../motion/variants";
import { TTT_CELLS, tttScore } from "../utils/gameScoring";
import { boardShareText } from "../utils/shareResult";
import { widestPart } from "../utils/nameFit";
import { duelDecided, idleWhy, markOf, wonLines, type Mark } from "../utils/tttBoard";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { useShareButton } from "../hooks/useShareButton";
import "../styles/TicTacToe.css";
import { useAnswersShown } from "../context/BoardHoldContext";

const SOLO_SECONDS = 180; // 3-minute clock
const TURN_SECONDS = 25; // a turn of the duel (TTT_TURN_MS in multiplayer_server/src/turnGames.js)

/** One claimed cell in the server-authoritative duel (contract #6). */
export interface TttCell {
  ownerUid: string;
  playerName: string;
}

/** Full authoritative Tic-Tac-Toe turn state broadcast by the server (contract #6). */
export interface TttTurnState {
  board: (TttCell | null)[]; // 9 entries
  criteria: { rows: Criterion[]; cols: Criterion[] };
  /** Moves first and plays X (a relay from before "duelMoves" does not send it). */
  starterUid?: string;
  turnUid: string;
  deadlineTs: number; // epoch ms
  stealsLeft: Record<string, number>;
  winnerUid: string | null;
  draw: boolean;
  /** Whose clock ran out on the turn before this state; null after a move (MultiplayerContext says so to that player). */
  timedOutUid?: string | null;
  /** The draw that ends a duel nobody played: no result, no points. */
  idle?: boolean;
  /** Who left the running duel; `winnerUid` is the other player. */
  forfeitUid?: string | null;
}

/** A player's move (client emits, server validates and re-broadcasts); `select` only shows the other player the square. */
export type TttAction =
  | { type: "select"; cell: number | null; steal: boolean }
  | { type: "claim"; cell: number; playerName: string }
  | { type: "steal"; cell: number; playerName: string };

// Props stay compatible with the scaffolder's pre-staged RenderGame call site
// (turn: unknown, onTurnAction: (a: unknown) => void, multiplayer: boolean).
// The typed shapes above are used internally via casts.
export interface TicTacToeProps {
  gameInfo: (GridConfig | TicTacToeQuestion)[];
  /** Points per claimed cell on the level played (solo; the relay scores the duel). */
  pointsPerCorrect: number;
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  /** Solo only: the in-place end panel's "Play again". */
  onPlayAgain?: () => void;
  /** Solo only: closes the game and returns to idle (the in-place "Close game"). */
  onClose?: () => void;
  turn?: unknown; // present in the duel: the server's TttTurnState
  onTurnAction?: (action: unknown) => void;
  multiplayer?: boolean;
  /** The duel: the level of the match (LevelTag). */
  levelTag?: ReactNode;
}

interface GuessEntry {
  question_id: string;
  answer: string;
  correct: boolean;
  elapsed_ms: number;
}

// Opacity-only swap for the end-of-game answer reveal ("?" fades out, the name fades in).
const REVEAL_FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };
const REVEAL_START_MS = 300; // beat after the final board lands
const REVEAL_STEP_MS = 260; // one cell at a time, row by row
const MISS_S = 0.9; // the red over a wrongly answered square
const SELECT_SETTLE_MS = 80; // a square counts as picked once it stands this long: tapping around never floods the relay
const CLOCK_TIP_MS = 2500;
// A decided duel's board stays up this long: the last mark (0.4 s), the line (0.5 s), and 1.5 s to look at it. A draw has no
// line. The relay settles after the same time (turnGames.js TTT_END_HOLD_MS / TTT_DRAW_HOLD_MS): change them together.
const WIN_HOLD_MS = 2500;
const DRAW_HOLD_MS = 1800;
const RESULT_LATE_MS = 200; // the relay's result, a moment under way, still arrives while the board stands

/** What one board cell shows and how it behaves (derived per mode by the caller). */
interface TttBoardCell {
  /** Claimed player's name; absent/null while the cell is empty. */
  name?: string | null;
  mine?: boolean;
  theirs?: boolean;
  stealable?: boolean;
  /** Solo time-up: the answer shown for a cell the player never solved. */
  revealed?: boolean;
  /** Duel: the mark of whoever holds the square. */
  mark?: Mark;
  /** Duel: the opponent is on this square. */
  picked?: boolean;
  /** Duel: a wrong answer here just now; a new number is a new one. */
  missed?: number;
  disabled: boolean;
}

/** The line through a won three: drawn once the last mark stands. */
const WIN_LINE = {
  hidden: { pathLength: 0, opacity: 0 },
  visible: { pathLength: 1, opacity: 1, transition: { duration: 0.5, delay: durations.base * 2 + 0.05, ease: easing.inOut, opacity: { duration: 0.01, delay: durations.base * 2 + 0.05 } } },
};
const THIRD = 100 / 3;

/** Over the squares, from edge to edge of the three. On a board that was already won when it came up it just stands there. */
function WinLines({ lines }: { lines: number[][] }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {lines.map((line) => {
        const [from, , to] = line;
        const [x1, y1, x2, y2] = [from % 3, Math.floor(from / 3), to % 3, Math.floor(to / 3)];
        // A little past the outer squares' middles, inside their edges; down only as far as the X or O, above the name.
        const past = y1 === y2 ? 0.36 : 0.16;
        const out = (a: number, b: number, by: number) => `${(a + 0.5 + Math.sign(a - b) * by) * THIRD}%`;
        const at = { x1: out(x1, x2, 0.36), y1: out(y1, y2, 0.36), x2: out(x2, x1, past), y2: out(y2, y1, past) };
        return (
          <motion.svg key={line.join()} className={`ttt-won${y1 === y2 ? " is-row" : ""}`} aria-hidden="true" initial={reduce ? false : "hidden"} animate="visible">
            <motion.line {...at} variants={WIN_LINE} />
          </motion.svg>
        );
      })}
    </AnimatePresence>
  );
}

interface TttBoardProps {
  ariaLabel: string;
  rows: Criterion[];
  cols: Criterion[];
  cell: (index: number) => TttBoardCell;
  selectedCell: number | null;
  onSelect: (cell: number | null) => void;
  /** Solo only: the small pulse when a cell is claimed (off under reduced motion). */
  animateClaim: boolean;
  /** Squares are held by a drawn X or O with the player under it. */
  duel?: boolean;
  /** Duel: the opponent is on turn, so no square takes a press or the focus. */
  locked?: boolean;
  /** Duel: the three (or two threes) that won it. */
  won?: number[][];
}

// One stroke after the other, 0.4 s in all for either mark.
const stroke = (duration: number, delay = 0) => ({
  hidden: { pathLength: 0, opacity: 0 },
  visible: { pathLength: 1, opacity: 1, transition: { duration, delay, ease: easing.inOut, opacity: { duration: 0.01, delay } } },
});
const FIRST = stroke(durations.base);
const SECOND = stroke(durations.base, durations.base);
const ROUND = stroke(durations.base * 2);
const HELD_NAME = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { duration: durations.base, delay: durations.base } } };

/** X or O. Its strokes are drawn when a parent plays "hidden" to "visible"; on its own it just stands there. */
function MarkIcon({ mark }: { mark: Mark }) {
  return (
    <svg className="ttt-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" aria-hidden="true">
      {mark === "x" ? (
        <>
          <motion.path d="M5 5 19 19" variants={FIRST} />
          <motion.path d="M19 5 5 19" variants={SECOND} />
        </>
      ) : (
        <motion.path d="M12 3.6a8.4 8.4 0 1 1 0 16.8a8.4 8.4 0 1 1 0-16.8" variants={ROUND} />
      )}
    </svg>
  );
}

/** A duel square: "?" until someone holds it. The mark is drawn when it lands (never one that was there when the board
 *  came up); a stolen one leaves as the new one is drawn. */
function DuelSquare({ name, mark }: { name?: string | null; mark?: Mark }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      <motion.span
        key={name ? `${mark}:${name}` : "empty"}
        className={name ? "ttt-held" : "ttt-held is-empty"}
        initial={reduce ? false : "hidden"}
        animate="visible"
        exit={{ opacity: 0, transition: { duration: durations.fast, ease: easing.in } }}
      >
        {name && mark ? (
          <>
            <MarkIcon mark={mark} />
            <motion.span className="ttt-held-name" variants={HELD_NAME}><CellName name={name} /></motion.span>
          </>
        ) : (
          <span className="ttt-cell-blank" aria-hidden="true">?</span>
        )}
      </motion.span>
    </AnimatePresence>
  );
}

/** The red over a square after a wrong answer; the square shakes with it. */
function MissFlash() {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const shake = ref.current?.parentElement?.animate(
      errorShake.keyframes.x.map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: errorShake.transition.duration * 1000, easing: `cubic-bezier(${errorShake.transition.ease.join(",")})` },
    );
    return () => shake?.cancel();
  }, [reduce]);
  return (
    <motion.span
      ref={ref}
      className="ttt-miss"
      aria-hidden="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 0.75, 0.75, 0] }}
      transition={{ duration: MISS_S, times: [0, 0.12, 0.5, 1] }}
    />
  );
}

/** The time left for a move, beside Steal. Pressing it says what it is, over the board's answer row, until it has been
 *  read or anything else is pressed. */
function MoveClock({ seconds }: { seconds: number }) {
  const [tip, setTip] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!tip) return;
    const close = () => setTip(false);
    const id = setTimeout(close, CLOCK_TIP_MS);
    // Only listens: the press still does what it was for.
    const onPress = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(id);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [tip]);
  return (
    <span className="ttt-move" ref={ref}>
      <button
        type="button"
        className="ttt-clock ttt-move-clock tnum"
        aria-label={`Time to make a move: ${seconds} seconds left`}
        aria-expanded={tip}
        data-low={seconds <= 5 || undefined}
        // Keeps the answer field's keyboard up.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setTip((on) => !on)}
      >
        0:{String(seconds).padStart(2, "0")}
      </button>
      <AnimatePresence>
        {tip && (
          <span className="ttt-tip-at" key="tip">
            <motion.span className="ttt-tip" role="tooltip" variants={reduce ? reducedFade : popIn} initial="hidden" animate="visible" exit="exit">
              Time to make a move
            </motion.span>
          </span>
        )}
      </AnimatePresence>
    </span>
  );
}

/** A player in a square: the first name on its own line, the rest under it. The type steps down for a wide part
 *  ("Antetokounmpo"), so a name never breaks inside a word (TicTacToe.css .ttt-cell-name). */
function CellName({ name }: { name: string }) {
  const cut = name.indexOf(" ");
  const { em, letters } = widestPart(name);
  return (
    <span className="ttt-cell-name" style={{ "--ttt-em": em, "--ttt-letters": letters } as CSSProperties}>
      <span className="ttt-cell-text">{cut < 0 ? name : <>{name.slice(0, cut)} <span className="ttt-cell-last">{name.slice(cut + 1)}</span></>}</span>
    </span>
  );
}

/** A row or column heading: like a name, its type steps down only when its widest word would not fit. */
function CritLabel({ label }: { label: string }) {
  const { em, letters } = widestPart(label);
  return <span className="ttt-crit-text" style={{ "--ttt-em": em, "--ttt-letters": letters } as CSSProperties}>{label}</span>;
}

/** The single 3x3 criteria grid shared by solo and duel, so the two modes cannot drift.
 *  Empty cells show an orange "?" (aria-hidden; the button's aria-label carries the meaning).
 *  A group of plain toggle buttons (no grid role: there is no arrow-key navigation); the picked
 *  square is announced through aria-pressed. */
export function TttBoard({ ariaLabel, rows, cols, cell, selectedCell, onSelect, animateClaim, duel, locked, won }: TttBoardProps) {
  const onLine = new Set(won?.flat());
  return (
    <div className={`ttt-grid${locked ? " is-locked" : ""}`} role="group" aria-label={ariaLabel}>
      <span className="ttt-corner" aria-hidden="true" />
      {cols.map((c, i) => (
        <span key={`c${i}`} className="ttt-crit ttt-crit--col"><CritLabel label={c.label} /></span>
      ))}
      {rows.map((r, ri) => (
        <div key={`r${ri}`} className="ttt-rowgroup">
          <span className="ttt-crit ttt-crit--row"><CritLabel label={r.label} /></span>
          {[0, 1, 2].map((ci) => {
            const index = ri * 3 + ci;
            const { name, mine, theirs, stealable, revealed, mark, picked, missed, disabled } = cell(index);
            const selected = selectedCell === index;
            return (
              <motion.button
                key={index}
                type="button"
                aria-pressed={disabled ? undefined : selected}
                className={`ttt-cell${mine ? " is-mine" : theirs ? " is-theirs" : ""}${
                  selected ? " is-selected" : ""
                }${stealable ? " is-stealable" : ""}${revealed ? " is-revealed" : ""}${duel ? " is-duel" : ""}${picked ? " is-picked" : ""}${onLine.size === 0 ? "" : onLine.has(index) ? " is-on-line" : " is-off-line"}`}
                disabled={locked}
                aria-disabled={disabled || undefined}
                aria-label={`${r.label} and ${cols[ci].label}${
                  name ? `: ${name}${mine ? ", yours" : theirs ? ", opponent's" : revealed ? ", missed" : ""}` : ""
                }`}
                onClick={() => {
                  if (disabled) return;
                  onSelect(selected ? null : index);
                }}
                animate={animateClaim ? { scale: name ? [1, 1.06, 1] : 1 } : undefined}
                transition={{ duration: 0.3 }}
              >
                {duel ? <DuelSquare name={name} mark={mark} /> : <SwapText
                  swapKey={name ? `p:${name}` : "empty"}
                  className="ttt-cell-swap"
                  variants={revealed ? REVEAL_FADE : undefined}
                  duration={revealed ? 0.35 : undefined}
                >
                  {name ? (
                    <CellName name={name} />
                  ) : (
                    <span className="ttt-cell-blank" aria-hidden="true">
                      ?
                    </span>
                  )}
                </SwapText>}
                {missed ? <MissFlash key={missed} /> : null}
              </motion.button>
            );
          })}
        </div>
      ))}
      <WinLines lines={won ?? []} />
    </div>
  );
}

function TicTacToe({ gameInfo, pointsPerCorrect, onGameEnd, onPlayAgain, onClose, turn, onTurnAction, multiplayer, levelTag, onScore }: TicTacToeProps) {
  const isMultiplayer = multiplayer === true;
  const mpState = (turn ?? null) as TttTurnState | null;

  const [solved, setSolved] = useState<Record<number, string>>({}); // cell -> player name
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [stealMode, setStealMode] = useState(false);
  const [guess, setGuess] = useState("");
  const [finished, setFinished] = useState(false);
  // Solo time-up: answers for unsolved cells, filled in one by one (cell -> player name).
  const [revealed, setRevealed] = useState<Record<number, string>>({});
  const [showPopup, setShowPopup] = useState(false);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const [popKey, setPopKey] = useState(0);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentShownRef = useRef(false); // duel: the message on screen is "Sent…"
  const [now, setNow] = useState(() => Date.now());
  // Solo end (Rule 7.3, in place): the final board stays; the input row swaps to the score panel.
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [endState, setEndState] = useState<{ score: number; secondsLeft: number } | null>(null);
  const usedIdsRef = useRef<Set<number>>(new Set());
  const triedRef = useRef<Set<string>>(new Set()); // "cell:id" of every player who did not fit that square
  const guessLogRef = useRef<GuessEntry[]>([]);
  const endedRef = useRef(false);
  const sentCellRef = useRef<number | null>(null); // duel: the square of the answer the relay has not judged yet
  // The solo clock starts once the names list is in (the board is on screen); null until then.
  const soloDeadlineRef = useRef<number | null>(null);
  const startRef = useRef(Date.now());
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const { shareLabel, share } = useShareButton();

  const { self, mp: { turnPick, turnMiss }, duelMoves } = useMultiplayer();
  const selfUid = playerKey(self);

  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = null;
  };

  // Fire-and-forget guess log (the data flywheel; solo only — the server
  // validates multiplayer answers). apiFetch attaches the JWT only when present.
  const sendGuessLog = () => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return;
    apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
      method: "POST",
      body: JSON.stringify({ game: "tictactoe", entries }),
    }).catch(() => {
      /* analytics only */
    });
  };

  // Fresh state whenever a new board loads (play-again / rematch).
  useEffect(() => {
    clearTimers();
    setSolved({});
    setRevealed({});
    setSelectedCell(null);
    setStealMode(false);
    setGuess("");
    setFinished(false);
    setShowPopup(false);
    setBottomPhase("input");
    setEndState(null);
    usedIdsRef.current = new Set();
    triedRef.current = new Set();
    guessLogRef.current = [];
    endedRef.current = false;
    soloDeadlineRef.current = null; // armed by the effect below once the names list is in
    startRef.current = Date.now();
  }, [gameInfo]);

  // Unmount: cancel pending work, flush un-sent guesses (abandoned games still feed the flywheel).
  useEffect(
    () => () => {
      clearTimers();
      sendGuessLog();
    },
    [],
  );

  // Names (id-based validation truth + autocomplete suggestions).
  const names = useNames();
  const lookup = useMemo(() => (names ? buildNameLookup(names) : null), [names]);

  // Solo: the 3-minute clock runs from the moment the board can be played (the names list is in),
  // not from the mount: the "Loading players…" wait and a failed list never spend it.
  useEffect(() => {
    if (isMultiplayer || !names?.length || soloDeadlineRef.current != null) return;
    soloDeadlineRef.current = Date.now() + SOLO_SECONDS * 1000;
    startRef.current = Date.now();
    setNow(Date.now());
  }, [isMultiplayer, names, gameInfo]);

  const terminal = !!mpState && (mpState.winnerUid !== null || mpState.draw);
  // Shared half-second tick: drives the solo clock and the multiplayer deadline.
  useEffect(() => {
    if (terminal) return; // the board stays up: its clock stands
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [terminal]);

  const question = gameInfo && gameInfo.length > 0 ? (gameInfo[0] as TicTacToeQuestion) : null;
  const suggestions = useMemo(() => lookup?.suggestions ?? [], [lookup]);

  const flashPopup = (text: string, color: string) => {
    sentShownRef.current = false;
    setPopUpInfo({ Text: text, Color: color });
    setPopKey((k) => k + 1); // every answer enters again (Rule 6.1)
    setShowPopup(true);
    // One hide timer: a newer answer restarts the 1.4 s window instead of being hidden by the older timer.
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = setTimeout(() => setShowPopup(false), 1400);
  };

  // The relay has judged the name: "Sent…" goes, so it never stands beside what the relay says.
  const clearSent = () => {
    if (!sentShownRef.current) return;
    sentShownRef.current = false;
    setShowPopup(false);
  };

  // ---------- SOLO ----------
  const soloDeadline = soloDeadlineRef.current;
  const soloSecondsLeft = soloDeadline == null ? SOLO_SECONDS : Math.max(0, Math.ceil((soloDeadline - now) / 1000));
  const soloScore = tttScore(Object.keys(solved).length, pointsPerCorrect);
  const soloMax = tttScore(TTT_CELLS, pointsPerCorrect);
  useReportScore(soloScore, onScore);

  // Rule 7.2: only unearned answers are revealed. Row-major, one cell every REVEAL_STEP_MS;
  // prefer a player not used elsewhere so the board doesn't repeat one name.
  const revealRemaining = () => {
    if (!question || !lookup) return;
    const taken = new Set(usedIdsRef.current);
    let k = 0;
    for (let i = 0; i < 9; i++) {
      if (solved[i]) continue;
      const pool = question.valid[i] ?? [];
      const id = pool.find((p) => !taken.has(p)) ?? pool[0];
      if (id === undefined) continue;
      taken.add(id);
      const name = lookup.nameOf(id);
      if (!name) continue;
      later(() => setRevealed((prev) => ({ ...prev, [i]: name })), REVEAL_START_MS + k * REVEAL_STEP_MS);
      k++;
    }
  };

  // Ends in place (Rule 7.3): the final board stays on screen and the score panel takes the input row's place.
  // The clock running out says nothing of its own: it stands at 0:00 and the missed answers fade in (Rule 6.3).
  const finishSolo = (score: number, finalSolved: Record<number, string> = solved) => {
    if (endedRef.current) return;
    endedRef.current = true;
    setFinished(true);
    setSelectedCell(null);
    revealRemaining();
    sendGuessLog();
    // The solo answer review: the dealt grid (its qid), the cells you filled; a cleared board is the win.
    const review: AnswerReview | undefined = question
      ? {
          game: "tictactoe",
          qid: question.qid,
          rows: question.rows,
          cols: question.cols,
          cells: Array.from({ length: 9 }, (_, i) => ({ name: finalSolved[i] ?? null, mine: !!finalSolved[i] })),
          result: Object.keys(finalSolved).length === 9 ? "win" : "loss",
        }
      : undefined;
    onGameEnd?.(score, { inPlace: true, review });
    setEndState({ score, secondsLeft: soloSecondsLeft });
    setBottomPhase("score");
  };

  // Clock expiry ends the solo game exactly once.
  useEffect(() => {
    if (isMultiplayer || !question || finished || soloDeadlineRef.current == null) return;
    if (soloSecondsLeft <= 0) finishSolo(soloScore);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soloSecondsLeft, finished, question, isMultiplayer]);

  const handleSoloSubmit = () => {
    if (!question || finished || selectedCell == null || solved[selectedCell]) return;
    const raw = guess;
    setGuess("");
    const qid = `${question.qid}:${selectedCell}`;
    const elapsed = Date.now() - startRef.current;
    // Namesakes (two Eddie Johnsons): the one who fits this cell and is not used yet wins. resolveIds, not
    // toIds: an exact name is only that player, so "Gary Payton" never claims a Gary Payton II cell.
    const ids = lookup?.resolveIds(raw) ?? [];
    const id = ids.find((x) => question.valid[selectedCell].includes(x) && !usedIdsRef.current.has(x)) ?? ids[0] ?? null;
    if (id === null) {
      guessLogRef.current.push({ question_id: qid, answer: normalizeAnswer(raw), correct: false, elapsed_ms: elapsed });
      flashPopup(FEEDBACK.notFound, "var(--muted)");
      return;
    }
    const displayName = lookup!.nameOf(id) ?? raw;
    // One square per player: a right answer of another square.
    if (usedIdsRef.current.has(id)) {
      flashPopup(FEEDBACK.alreadyFound, "var(--muted)");
      return;
    }
    if (triedRef.current.has(`${selectedCell}:${id}`)) {
      flashPopup(FEEDBACK.alreadyTried, "var(--muted)");
      return;
    }
    const ok = question.valid[selectedCell].includes(id);
    guessLogRef.current.push({ question_id: qid, answer: displayName, correct: ok, elapsed_ms: elapsed });
    if (!ok) {
      triedRef.current.add(`${selectedCell}:${id}`);
      flashPopup(FEEDBACK.notAFit, "var(--bad)");
      return;
    }
    usedIdsRef.current.add(id);
    const nextSolved = { ...solved, [selectedCell]: displayName };
    setSolved(nextSolved);
    setSelectedCell(null);
    const cleared = Object.keys(nextSolved).length === TTT_CELLS;
    // The ninth square also pays the cell extra of a full board.
    flashPopup(FEEDBACK.correct(cleared ? soloMax - soloScore : pointsPerCorrect), ON_BOARD);
    if (cleared) finishSolo(soloMax, nextSolved);
  };

  // ---------- MULTIPLAYER (server authoritative) ----------
  const mpBoard: GridConfig | null = mpState
    ? { qid: question?.qid ?? "mp", rows: mpState.criteria.rows, cols: mpState.criteria.cols }
    : null;
  const myTurn = !!mpState && mpState.turnUid === selfUid && mpState.winnerUid == null && !mpState.draw;
  const myStealsLeft = mpState ? mpState.stealsLeft?.[selfUid] ?? 0 : 0;
  // `now` ticks twice a second, so it can be older than a turn that just began: never more than the turn has.
  const mpSecondsLeft = mpState ? Math.min(TURN_SECONDS, Math.max(0, Math.ceil((mpState.deadlineTs - now) / 1000))) : 0;
  const myCells = mpState ? mpState.board.filter((c) => c?.ownerUid === selfUid).length : 0;

  // New server snapshot => a move landed; clear local selection/steal intent.
  useEffect(() => {
    if (!isMultiplayer) return;
    setSelectedCell(null);
    setStealMode(false);
    setGuess("");
    sentCellRef.current = null;
    clearSent();
  }, [isMultiplayer, mpState?.turnUid, mpState?.board]);

  // The opponent sees the square you are on. Nothing goes out when it is not your turn, or to a relay that can't pass it on.
  const shownPickRef = useRef<number | null>(null);
  useEffect(() => {
    if (!myTurn || !duelMoves) { shownPickRef.current = null; return; }
    if (selectedCell === shownPickRef.current) return;
    const id = setTimeout(() => {
      shownPickRef.current = selectedCell;
      onTurnAction?.({ type: "select", cell: selectedCell, steal: stealMode } satisfies TttAction);
    }, SELECT_SETTLE_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurn, duelMoves, selectedCell]);

  // A wrong answer reddens its square: the opponent's, or your own (the relay's "no" to the name just sent).
  const [missed, setMissed] = useState<{ cell: number; n: number; mine: boolean } | null>(null);
  const missSeenRef = useRef(turnMiss?.n);
  useEffect(() => {
    if (!isMultiplayer || !turnMiss || turnMiss.n === missSeenRef.current) return;
    missSeenRef.current = turnMiss.n;
    if (turnMiss.cell === null) clearSent();
    const cell = turnMiss.cell ?? sentCellRef.current;
    if (cell === null) return;
    setMissed({ cell, n: turnMiss.n, mine: turnMiss.cell === null });
    sentCellRef.current = null;
  }, [isMultiplayer, turnMiss]);
  // A new snapshot: that turn is over, and so is what was said about its wrong answer.
  useEffect(() => { setMissed(null); }, [mpState?.turnUid, mpState?.board]);

  // Terminal state: hold the banner, then hand the score back exactly once.
  useEffect(() => {
    if (!isMultiplayer || !terminal || endedRef.current) return;
    endedRef.current = true;
    if (mpState?.forfeitUid) return; // the opponent left: the result is here already, no board to read first
    const hold = mpState?.draw ? DRAW_HOLD_MS : WIN_HOLD_MS;
    answersShown?.(hold + RESULT_LATE_MS);
    // The final board is the duel's answer review (both players finish at once, so nothing leaks).
    const review = mpState ? tttReview(mpState, selfUid) : undefined;
    later(() => onGameEnd?.(myCells * pointsPerCorrect, { review }), hold); // game-results: online-duel
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMultiplayer, terminal]);

  const handleMpSubmit = () => {
    if (!mpState || !mpBoard || !myTurn || selectedCell == null) return;
    const occupant = mpState.board[selectedCell];
    // claim: an empty cell; steal: an opponent cell with steals remaining.
    if (!stealMode && occupant) return;
    if (stealMode && (!occupant || occupant.ownerUid === selfUid || myStealsLeft <= 0)) return;
    if (!lookup) {
      flashPopup("Still loading players — try again in a moment", "var(--muted)");
      return;
    }
    const id = lookup?.toId(guess) ?? null;
    const p = id !== null ? lookup!.getEntry(id) : null;
    setGuess("");
    if (!p) {
      flashPopup(FEEDBACK.notFound, "var(--muted)");
      return;
    }
    if (stealMode && occupant && normalizeAnswer(occupant.playerName) === normalizeAnswer(p.full_name)) {
      flashPopup("Name a different player to steal", "var(--muted)");
      return;
    }
    // Local fit pre-check is gone with the players-index pool — the server
    // remains authoritative and re-validates every claim/steal.
    const action: TttAction = { type: stealMode ? "steal" : "claim", cell: selectedCell, playerName: p.full_name };
    sentCellRef.current = selectedCell;
    onTurnAction?.(action);
    flashPopup("Sent…", "var(--muted)");
    sentShownRef.current = true;
  };

  // ===================== RENDER =====================

  // ---- Multiplayer duel ----
  if (isMultiplayer) {
    if (!mpState || !mpBoard) return <Spinner label="Waiting for the match…" />;
    const winnerIsMe = mpState.winnerUid === selfUid;
    const decided = duelDecided(mpState);
    const squareName = (i: number) => `${mpBoard.rows[Math.floor(i / 3)].label} and ${mpBoard.cols[i % 3].label}`;
    const picked = !myTurn && !terminal ? turnPick : null;
    // What the opponent does, for who can't see it (your own moves and "no"s are announced already).
    const told = picked !== null
      ? `Opponent ${mpState.board[picked] ? "wants to steal" : "is on"} ${squareName(picked)}${missed && !missed.mine && missed.cell === picked ? ". Wrong answer" : ""}`
      : myTurn ? "Your turn" : "";
    return (
      <GameFrame>
        <GameFrame.Status
          left={
            <GameFrame.Label>
              <span className={`ttt-turn${myTurn ? " is-you" : ""}`}>
                <SwapText swapKey={terminal ? "end" : myTurn ? "you" : "them"} className="ttt-turn-in">
                  {!terminal && <MarkIcon mark={markOf(mpState, mpState.turnUid)} />}
                  {terminal ? "FINAL" : myTurn ? "YOUR TURN" : "THEIR TURN"}
                </SwapText>
              </span>
            </GameFrame.Label>
          }
          center={levelTag}
          right={<GameFrame.Score value={myCells} label="SQUARES" />}
        />

        <GameFrame.Board>
          <div className="ttt-board">
            <TttBoard
              ariaLabel="Tic-tac-toe duel board"
              rows={mpBoard.rows}
              cols={mpBoard.cols}
              cell={(i) => {
                const occ = mpState.board[i];
                const mine = occ?.ownerUid === selfUid;
                const selectable = myTurn && !terminal && (stealMode ? !!occ && !mine : !occ);
                return {
                  name: occ?.playerName,
                  mine,
                  theirs: !!occ && !mine,
                  mark: occ ? markOf(mpState, occ.ownerUid) : undefined,
                  picked: picked === i,
                  missed: missed?.cell === i ? missed.n : undefined,
                  stealable: stealMode && selectable,
                  disabled: !selectable,
                };
              }}
              selectedCell={selectedCell}
              onSelect={setSelectedCell}
              animateClaim={false}
              duel
              locked={!myTurn && !terminal}
              won={mpState.winnerUid === null ? undefined : wonLines((i) => mpState.board[i]?.ownerUid === mpState.winnerUid)}
            />
            <span className="sr-only" role="status">{told}</span>
          </div>
        </GameFrame.Board>

        <GameFrame.Action>
          {/* Decided: what could be pressed fades, and who won stands in its place, so the card keeps its height (Rule 6.2). */}
          <div className={`ttt-act${decided ? " is-over" : ""}`}>
          <GameFrame.InputRow>
            <AutocompleteInput
              placeholder={
                !myTurn
                  ? "Waiting…"
                  : selectedCell == null
                    ? stealMode
                      ? PLACEHOLDER.pickSteal
                      : PLACEHOLDER.pickSquare
                    : PLACEHOLDER.player
              }
              value={guess}
              setValue={setGuess}
              suggestions={suggestions}
              onSubmit={handleMpSubmit}
              maxResults={8}
              ranked
              nicknames={lookup?.nicknames}
              focusOn={selectedCell}
              locked={!myTurn}
              disabled={!myTurn}
              boardFirst={selectedCell == null}
            />
            <Button
              size="md"
              aria-label="Confirm move"
              onClick={handleMpSubmit}
              disabled={!myTurn}
              softDisabled={selectedCell == null || guess.trim() === ""}
            >
              <SwapText reserveWidth={["Claim", "Steal"]}>{stealMode ? "Steal" : "Claim"}</SwapText>
            </Button>
          </GameFrame.InputRow>
          {/* The secondary action has its own line (Rule 4.8), so the field keeps room for its text on a phone. */}
          <div className="ttt-second">
          <MoveClock seconds={mpSecondsLeft} />
          <button
            type="button"
            className={`ttt-steal${stealMode ? " is-on" : ""}`}
            disabled={!myTurn || myStealsLeft <= 0 || terminal}
            aria-pressed={stealMode}
            onClick={() => {
              setStealMode((s) => !s);
              setSelectedCell(null);
            }}
          >
            Steal <span className="tnum"><SwapText swapKey={myStealsLeft}>x{myStealsLeft}</SwapText></span>
          </button>
          </div>
          <AnimatePresence initial={false}>
            {decided && (
              <motion.div
                key="banner"
                className={`ttt-banner${mpState.draw ? "" : winnerIsMe ? " is-win" : " is-loss"}`}
                role="status"
                variants={popIn}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <span className="font-display">
                  {mpState.idle ? "No result" : mpState.draw ? "Draw!" : winnerIsMe ? "You win!" : "Opponent wins"}
                </span>
                {mpState.idle && <span className="ttt-banner-why">{idleWhy(mpState)}</span>}
              </motion.div>
            )}
          </AnimatePresence>
          </div>
        </GameFrame.Action>

        <SubmitGuessPopup show={showPopup} text={popUpInfo.Text} color={popUpInfo.Color} popKey={popKey} />
      </GameFrame>
    );
  }

  // ---- Solo: loading / empty states for the shared names fetch ----
  if (names === null) return <Spinner label="Loading players…" />;
  // ---- Solo: unplayable board (names list failed, or no board): still a GameFrame (Rule 0) ----
  if (names.length === 0 || !question)
    return (
      <GameFrame>
        <GameFrame.Board>
          <div className="ttt-state" role="alert">
            <p className="ttt-state-title">{names.length === 0 ? "No data available" : "No board available"}</p>
            <p className="ttt-state-msg">Please try again later.</p>
          </div>
        </GameFrame.Board>
      </GameFrame>
    );

  // ---- Solo board ----
  // Once the game has ended the clock shows the time left at that moment.
  const clockSeconds = endState ? endState.secondsLeft : soloSecondsLeft;
  // Spoiler-free share (solo only, never in the online duel): the 3x3 grid of the cells the player
  // claimed, never a player name or a criterion.
  const onShare = endState && onClose && !isMultiplayer
    ? () => share(boardShareText({ game: "tictactoe", found: Array.from({ length: 9 }, (_, i) => !!solved[i]), columns: 3 }))
    : undefined;
  return (
    <GameFrame>
      <GameFrame.Status
        left={
          <GameFrame.Label>
            FILLED <SwapText className="tnum">{Object.keys(solved).length}</SwapText><span className="tnum">/9</span>
          </GameFrame.Label>
        }
        center={
          <span
            className="ttt-clock tnum"
            role="timer"
            aria-label={`${clockSeconds} seconds left`}
            data-low={clockSeconds <= 30 || undefined}
          >
            {Math.floor(clockSeconds / 60)}:{String(clockSeconds % 60).padStart(2, "0")}
          </span>
        }
        right={<GameFrame.Score value={endState?.score ?? soloScore} />}
      />

      <GameFrame.Board>
        <div className="ttt-board">
          <TttBoard
            ariaLabel="Tic-tac-toe criteria board"
            rows={question.rows}
            cols={question.cols}
            cell={(i) => ({ name: solved[i] ?? revealed[i], mine: !!solved[i], revealed: finished && !solved[i], disabled: !!solved[i] || finished })}
            selectedCell={selectedCell}
            onSelect={setSelectedCell}
            animateClaim={!reduce}
          />
        </div>
      </GameFrame.Board>

      <GameFrame.Action>
        {/* Input → score (shared end sequence); no loader beat: the score is known at once. */}
        <EndSequence
          phase={bottomPhase}
          input={
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder={selectedCell == null ? PLACEHOLDER.pickSquare : PLACEHOLDER.player}
                value={guess}
                setValue={setGuess}
                suggestions={suggestions}
                onSubmit={handleSoloSubmit}
                maxResults={8}
                ranked
                nicknames={lookup?.nicknames}
                focusOn={selectedCell}
                locked={finished}
                boardFirst={selectedCell == null}
              />
              <Button
                size="md"
                aria-label="Confirm guess"
                onClick={handleSoloSubmit}
                softDisabled={finished || selectedCell == null || guess.trim() === ""}
              >
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          score={
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={soloMax}
              onPlayAgain={onPlayAgain}
              onClose={onClose}
              onShare={onShare}
              shareLabel={shareLabel}
            />
          }
        />
      </GameFrame.Action>

      <SubmitGuessPopup show={showPopup} text={popUpInfo.Text} color={popUpInfo.Color} popKey={popKey} />
    </GameFrame>
  );
}

export default TicTacToe;
