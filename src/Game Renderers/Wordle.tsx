import { ON_BOARD } from "../constants/messages";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import "../styles/Wordle.css";
import EndSequence, { type EndSequencePhase } from '../components/EndSequence';
import ScorePanel from '../components/ScorePanel';
import SubmitGuessPopup from '../components/SubmitGuessPopUp';
import SwapText from '../components/motion/SwapText';
import { GameFrame } from '../components/ui';
import { createGuessLogger } from '../utils/guessLog';
import { gradeGuess, shareResult, wordleShareText } from '../utils/shareResult';
import { FEEDBACK } from '../constants/messages';
import type { OnGameEnd } from '../types/types';
import { WORDLE_MAX_GUESSES as MAX_GUESSES, wordlePoints } from '../utils/gameScoring';
import { clearDailyBoard, updateDailyGuesses } from '../utils/dailyResume';
import { wordTried } from '../utils/repeatGuess';
import { loadPhotoMap } from '../utils/playerPhotos';
import PlayerPhoto from '../components/ui/PlayerPhoto';
import { fetchWordleClue, type WordleClue } from '../utils/wordleDaily';
import { useAnswersShown } from "../context/BoardHoldContext";

/** The server gives the clue from this many misses on (backend/trivia/wordle_daily.py CLUE_AFTER_MISSES). */
const CLUE_AFTER_MISSES = 3;
// Row reveal timing — keep in sync with Wordle.css `--reveal-step` / `--flip-dur`.
const REVEAL_STEP_MS = 300;
const FLIP_MS = 550;
/** The last tile of a submitted row of `length` letters finishes flipping at this point (5: 1750, 6: 2050). */
const rowLandedMs = (length: number) => (length - 1) * REVEAL_STEP_MS + FLIP_MS;
const LOADER_MS = 500; // short beat: the row reveal already did the waiting

const KEY_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "DEL"],
];

/**
 * A key press the board must leave alone: typed into a field, pressed while a dialog (Log in,
 * Feedback, the mobile menu) is open, a shortcut, or Enter on a focused link or button that is not
 * one of this game's own keys (it activates that control).
 */
function keyBelongsElsewhere(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return true;
  if (document.querySelector('[aria-modal="true"]')) return true;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return false;
  if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="alertdialog"]')) return true;
  return e.key === "Enter" && !!target.closest('a[href], button, [role="button"]') && !target.closest(".wk-key");
}

// What a graded tile or key means, in words: the colour alone says nothing to a screen reader.
const GRADE_TEXT: Record<string, string> = {
  correct: "correct spot",
  present: "in the word, wrong spot",
  absent: "not in the word",
};

/** A graded guess read out letter by letter, e.g. "JAMES: J not in the word, A correct spot, …". */
function describeGuess(guess: string, solution: string): string {
  const grade = gradeGuess(guess, solution);
  return `${guess}: ${[...guess].map((ch, i) => `${ch} ${GRADE_TEXT[grade[i]]}`).join(", ")}`;
}

interface WordleProps {
  gameInfo: string[];
  onGameEnd: OnGameEnd;
  /** Closes the game and returns to idle — the in-place ScorePanel's "Close game".
   *  No "Play again": Wordle is once per day. */
  onClose?: () => void;
  /** Online round: 200-point scale (no daily lock online). The word is a random surname, not the
   *  daily word, so nothing is logged. */
  multiplayer?: boolean;
  /** Solo daily run: the Paris day the server claimed (MiniGame via renderGame; never passed online, so it
   *  alone gates all three). It turns on the end panel's Share and streak line, and the board is
   *  saved under it after every guess (utils/dailyResume.ts). */
  day?: string;
  /** Solo daily run resumed after a reload: the guesses already played, shown graded at once. */
  resumeGuesses?: string[];
}

/** The playable part of a saved board: well-formed words in order, stopping before the answer and before
 *  the last row (a finished board clears its save, so either would mean a damaged record). */
function restorableGuesses(saved: string[] | undefined, solution: string): string[] {
  const out: string[] = [];
  for (const raw of saved ?? []) {
    const word = String(raw).toUpperCase();
    if (!/^[A-Z]+$/.test(word) || word.length !== solution.length || word === solution || out.length >= MAX_GUESSES - 1) break;
    out.push(word);
  }
  return out;
}

function Wordle({ gameInfo, onGameEnd, onClose, multiplayer, day, resumeGuesses }: WordleProps) {
  // Set from the first render (not an effect), so a restored row never paints ungraded first.
  const [solution, setSolution] = useState(() => String(gameInfo?.[0] ?? '').toUpperCase());
  // Rows restored from a saved board: drawn settled (graded, no flip); only later guesses flip.
  const [restored] = useState(() => (day ? restorableGuesses(resumeGuesses, solution) : []));
  // The boxes show how long the name is.
  const wordLength = solution.length;
  const [guesses, setGuesses] = useState<Array<string | null>>(() =>
    Array.from({ length: MAX_GUESSES }, (_, i) => restored[i] ?? null));
  const [currentGuess, setCurrentGuess] = useState('');
  const [submitted, setSubmitted] = useState<boolean[]>(() =>
    Array.from({ length: MAX_GUESSES }, (_, i) => i < restored.length));
  const [feedback, setFeedback] = useState<{ text: string; color: string } | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockedRef = useRef(false);
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [endState, setEndState] = useState<{ score: number; won: boolean; played: string[] } | null>(null);
  const [shareLabel, setShareLabel] = useState('Share');
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Every guess, sent to the guess log on game end / unmount; timed from when the puzzle is shown.
  const [guessLog] = useState(() => createGuessLogger("wordle"));
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const startRef = useRef(Date.now());
  // The decided result while the end beat runs (row flip, loader): leaving in that window
  // (Close game) still hands the points to the shell (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  // One timer for the popup: whatever is set next cancels it, so it can never hide a newer message.
  const showFeedback = useCallback((next: { text: string; color: string } | null, hideAfterMs?: number) => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    setFeedback(next);
    feedbackTimerRef.current = hideAfterMs ? setTimeout(() => setFeedback(null), hideAfterMs) : null;
  }, []);

  // The clue (after the third miss) and the full name (at the end) are asked for when they are due, never
  // before. The request runs while the row flips; the answer shows once the last tile has turned.
  const [clue, setClue] = useState<WordleClue>({});
  const clueRef = useRef<WordleClue>({});
  const clueTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const [nameFailed, setNameFailed] = useState(false);
  const askClue = useCallback(async (played: string[], landedMs: number, last = false) => {
    const due = performance.now() + landedMs;
    // A failed request: the next guess asks again. After the last one there is none, so it is asked once more.
    const answer = (await fetchWordleClue(solution, played)) ?? (last ? await fetchWordleClue(solution, played) : null);
    if (!answer) {
      if (last) setNameFailed(true);
      return;
    }
    clueRef.current = { ...clueRef.current, ...answer };
    const timer = setTimeout(() => {
      clueTimersRef.current.delete(timer);
      setClue(clueRef.current);
    }, Math.max(0, due - performance.now()));
    clueTimersRef.current.add(timer);
  }, [solution]);

  // Online his photo has only the board's hold to be seen: the list of photos is in before the end.
  useEffect(() => { if (multiplayer) void loadPhotoMap(); }, [multiplayer]);

  // A resumed board that is already past the third miss gets its clue back at once.
  useEffect(() => {
    if (restored.length >= CLUE_AFTER_MISSES) void askClue(restored, 0);
  }, [restored, askClue]);

  // Unmount (Close game before the end lands): no stale timer fires for an abandoned game, and a
  // result already decided is handed over once. endTimerRef always holds whichever end step is still pending.
  const clueTimers = clueTimersRef.current;
  useEffect(() => () => {
    if (endTimerRef.current) clearTimeout(endTimerRef.current);
    if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    clueTimers.forEach(clearTimeout);
    flushPendingEnd();
    guessLog.flush();
  }, [guessLog, clueTimers]);

  // Ends in place (Rule 7.3): the tile board stays. The keyboard stays up until the
  // last row has finished flipping, then gives way to a short loader and the
  // ScorePanel, and the status label reveals the answer. "Correct! +N" waits for the last tile too, or it
  // would give the row away (Rule 11.5); with reduced motion nothing turns, so it shows at once.
  const endGame = useCallback((points: number, won: boolean, played: string[]) => {
    lockedRef.current = true;
    // A finished daily board is never resumable: its save goes now, before the reveal timers.
    if (day) clearDailyBoard("wordle");
    guessLog.flush();
    const end = () => onGameEnd(points, { inPlace: true, review: { game: "wordle", solution, name: clueRef.current.name, guesses: played, won } });
    // Solo only (the shell passes onClose; an online match does not): online, leaving
    // the match or the host's restart must not submit a round that is gone.
    pendingEndRef.current = onClose ? end : null;
    const sayCorrect = () => { if (won) showFeedback({ text: FEEDBACK.correct(points), color: ON_BOARD }); };
    if (reduce) sayCorrect();
    endTimerRef.current = setTimeout(() => {
      if (!reduce) sayCorrect();
      if (answersShown) {
        // Online the word and the points come at once: they have the board's hold to be read.
        setEndState({ score: points, won, played });
        setBottomPhase("score");
        answersShown();
      } else setBottomPhase("loader");
      endTimerRef.current = setTimeout(() => {
        pendingEndRef.current = null;
        end();
        setEndState({ score: points, won, played });
        if (!answersShown) setFeedback(null);
        setBottomPhase("score");
      }, LOADER_MS);
    }, rowLandedMs(solution.length));
  }, [onGameEnd, onClose, solution, guessLog, day, reduce, showFeedback, answersShown]);

  // Initialize solution (guarded against empty payloads)
  useEffect(() => {
    const word = gameInfo?.[0];
    if (!word) return;
    setSolution(String(word).toUpperCase());
    startRef.current = Date.now();
    // A new word starts with the Share label at rest (as Contexto's new question does).
    if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    shareTimerRef.current = null;
    setShareLabel('Share');
  }, [gameInfo]);

  const submitGuess = useCallback(() => {
    if (lockedRef.current) return;
    if (!wordLength || currentGuess.length !== wordLength) return;

    const firstNullIndex = guesses.findIndex((g) => g === null);
    if (firstNullIndex === -1) return;

    // A word already on the board costs nothing: no row, no log entry, no saved guess (Rule 6.0).
    if (wordTried(currentGuess, guesses)) {
      showFeedback({ text: FEEDBACK.alreadyTried, color: "var(--muted)" }, 1500);
      setCurrentGuess('');
      return;
    }
    // An accepted guess takes an "Already tried" down, so it cannot outlive play (Rule 6.4).
    showFeedback(null);

    const nextGuesses = [...guesses];
    nextGuesses[firstNullIndex] = currentGuess;
    setGuesses(nextGuesses);

    setSubmitted((prev) => {
      const next = [...prev];
      next[firstNullIndex] = true;
      return next;
    });

    const solved = currentGuess === solution;
    if (!multiplayer) guessLog.add({
      question_id: solution,
      answer: currentGuess,
      correct: solved,
      elapsed_ms: Date.now() - startRef.current,
    });
    const played = nextGuesses.filter((g): g is string => g !== null);
    // Solo daily run: the board is saved after every guess, so a reload picks it up (endGame clears it).
    if (day) updateDailyGuesses("wordle", day, played);
    // Wrong guesses so far decide the clue; a solve or the last row also brings the name.
    if (solved || played.length >= CLUE_AFTER_MISSES) void askClue(played, reduce ? 0 : rowLandedMs(wordLength), solved || played.length === MAX_GUESSES);
    if (solved) {
      const points = wordlePoints(firstNullIndex, !!multiplayer);
      endGame(points, true, played);
    } else if (firstNullIndex === MAX_GUESSES - 1) {
      // No popup: the answer stays on screen in the status label once the game ends.
      endGame(0, false, played);
    }

    setCurrentGuess('');
  }, [currentGuess, guesses, solution, endGame, guessLog, multiplayer, day, showFeedback, askClue, reduce, wordLength]);

  // Central key handler — drives both the on-screen keyboard and physical keys.
  const handleKey = useCallback((key: string) => {
    if (lockedRef.current) return;
    if (key === "ENTER") {
      submitGuess();
    } else if (key === "DEL") {
      setCurrentGuess((g) => g.slice(0, -1));
    } else if (/^[A-Z]$/.test(key)) {
      setCurrentGuess((g) => (g.length < wordLength ? g + key : g));
    }
  }, [submitGuess, wordLength]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Game over: leave keys alone so Enter can activate the ScorePanel's buttons.
      if (lockedRef.current) return;
      if (keyBelongsElsewhere(e)) return;
      if (e.key === "Enter") { e.preventDefault(); handleKey("ENTER"); }
      else if (e.key === "Backspace") { e.preventDefault(); handleKey("DEL"); }
      else if (/^[a-zA-Z]$/.test(e.key)) handleKey(e.key.toUpperCase());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey]);

  // Spoiler-free share (solo daily only: `day` is passed only for a solo daily run, never online): the
  // share sheet on phones, else the clipboard, and the button reads "Copied!" for a moment. A closed
  // sheet changes nothing.
  const onShare = endState && day
    ? () => {
        void shareResult(wordleShareText({ guesses: endState.played, solution, won: endState.won, day })).then((outcome) => {
          if (outcome !== 'copied') return;
          setShareLabel('Copied!');
          if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
          shareTimerRef.current = setTimeout(() => setShareLabel('Share'), 1800);
        });
      }
    : undefined;

  // Best-known grade of each letter, and the tile it came from: its key takes the colour after that tile has turned.
  const letterStatuses = computeLetterStatuses(guesses, submitted, solution);
  const activeRow = guesses.findIndex((g) => g === null);
  const guessesLeft = guesses.filter((g) => g === null).length;
  const ended = bottomPhase !== "input";
  // Screen readers: what no popup says. A miss speaks its graded row and a loss reveals the word here;
  // a win is spoken once, by the shell's feedback slot ("Correct! +N"), so this stays empty then.
  const lastRow = submitted.lastIndexOf(true);
  const isWon = endState?.won || (lastRow >= 0 && guesses[lastRow] === solution);
  const liveText = isWon
    ? ""
    : endState
      ? `The word was ${solution}.`
      : lastRow >= 0 && guesses[lastRow]
        ? `Guess ${lastRow + 1} of ${MAX_GUESSES}. ${describeGuess(guesses[lastRow] as string, solution)}`
        : "";

  // One line above the tiles, there from the start so nothing moves: the promise, the clue, then who it was.
  const clueText = endState
    ? clue.name ?? ""
    : clue.clue
      ? `Clue: ${clue.clue}`
      : MAX_GUESSES - guessesLeft <= CLUE_AFTER_MISSES
        ? `Clue after ${CLUE_AFTER_MISSES} misses`
        : "";

  return (
    <GameFrame>
      <GameFrame.Status
        left={
          <GameFrame.Label>
            <SwapText>{endState ? `ANSWER: ${solution}` : "PLAYER'S LAST NAME"}</SwapText>
          </GameFrame.Label>
        }
        right={<GameFrame.Score label="GUESSES LEFT" value={guessesLeft} from={guessesLeft} />}
      />

      <GameFrame.Board>
      <p className="wordle-clue" role="status">
        {/* The weight goes with the text: the line that leaves keeps its own. */}
        <SwapText swapKey={clueText}><span className={endState || clue.clue ? "wordle-clue-given" : undefined}>{clueText}</span></SwapText>
      </p>
      <div className="wordle-board">
        {guesses.map((guess, index) => {
          const isActive = index === activeRow;
          const displayWord = isActive ? currentGuess : guess || '';
          return (
            <Line
              key={index}
              guess={displayWord}
              solution={solution}
              isSubmitted={submitted[index]}
              settled={index < restored.length}
            />
          );
        })}
        <span className="sr-only" role="status" aria-live="polite">{liveText}</span>
      </div>

      {/* End sequence (Rule 7.3) shares the keyboard's grid cell: the keyboard stays
          mounted (hidden once the game ends) so it keeps sizing the cell, and the
          loader / ScorePanel swap in over it — the board never resizes (Rule 6.2). */}
      <div className="wk-stack">
      <div className={`wk${ended ? " is-ended" : ""}`} aria-hidden={ended || undefined}>
        {KEY_ROWS.map((row, r) => (
          <div className="wk-row" key={r}>
            {row.map((key) => {
              const wide = key === "ENTER" || key === "DEL";
              const { grade: status = "", tile = 0 } = letterStatuses[key] ?? {};
              return (
                <button
                  key={key}
                  className={`wk-key${wide ? " wk-key--wide" : ""}${status ? ` ${status}` : ""}`}
                  style={{ '--i': tile } as CSSProperties}
                  onClick={() => handleKey(key)}
                  type="button"
                  aria-label={key === "DEL" ? "Delete" : key === "ENTER" ? "Enter" : status ? `${key}, ${GRADE_TEXT[status]}` : key}
                >
                  {key === "DEL" ? (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" /><path d="M18 9l-6 6M12 9l6 6" /></svg>
                  ) : key}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className={`wk-end${answersShown ? " wk-end--answer" : ""}`}>
        <EndSequence
          phase={bottomPhase}
          input={null}
          score={
            <>
            {/* Online the board only stands for a moment: a missed word is spelled out in the tiles. */}
            {answersShown && endState && !endState.won && <div className="wordle-word" aria-hidden="true"><Line guess={solution} solution={solution} isSubmitted settled /></div>}
            {/* His photo fills the keyboard's place (as in Career Path); alone, the score would stand in an empty box. */}
            {answersShown && (
              <div className="wordle-who">
                <PlayerPhoto personId={clue.person_id ?? (clue.name || nameFailed ? null : undefined)} alt={clue.name ?? ""} className="wordle-photo" fallbackClassName="wordle-photo" />
              </div>
            )}
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={wordlePoints(0, !!multiplayer)}
              onClose={onClose}
              onShare={onShare}
              shareLabel={shareLabel}
              streak={!!day}
            />
            </>
          }
        />
      </div>
      </div>
      </GameFrame.Board>

      {/* The on-screen keyboard IS this game's input, and it lives in the board
          with the tiles — so the action slot stays empty and renders nothing. */}
      <GameFrame.Action>{null}</GameFrame.Action>

      <SubmitGuessPopup show={!!feedback} text={feedback?.text ?? ""} color={feedback?.color ?? "var(--bad)"} />
    </GameFrame>
  );
}

const RANK: Record<string, number> = { correct: 3, present: 2, absent: 1 };

function computeLetterStatuses(
  guesses: Array<string | null>,
  submitted: boolean[],
  solution: string
): Record<string, { grade: string; tile: number }> {
  const out: Record<string, { grade: string; tile: number }> = {};
  guesses.forEach((guess, idx) => {
    if (!submitted[idx] || !guess) return;
    const grade = gradeGuess(guess, solution);
    for (let i = 0; i < solution.length; i++) {
      const ch = guess[i];
      if (!ch) continue;
      if (!out[ch] || RANK[grade[i]] > RANK[out[ch].grade]) out[ch] = { grade: grade[i], tile: i };
    }
  });
  return out;
}

/** One tile row; also the answer review's board (components/review). `settled`: a row restored already
 *  graded (a resumed daily board), drawn in its final colours with no flip (Rule 5.1). */
export function Line({ guess, solution, isSubmitted, settled = false }: { guess: string; solution: string; isSubmitted: boolean; settled?: boolean }) {
  const status = isSubmitted ? gradeGuess(guess, solution) : Array(solution.length).fill('');

  const graded = !!status[0];

  const tiles = [];
  for (let i = 0; i < solution.length; i++) {
    const char = guess[i] || '';
    const className = `tile font-display ${status[i]}${char && !isSubmitted ? ' filled' : ''}`.trim();
    tiles.push(
      <div
        key={i}
        className={className}
        style={{ '--i': i } as CSSProperties}
        aria-hidden={graded || undefined}
      >
        {char}
      </div>
    );
  }

  // A graded row is read as words (its colours mean nothing to a screen reader); the text is
  // visually hidden and out of the row's flex flow, so the tiles do not move.
  return (
    <div className={`line${settled ? " is-settled" : ""}`} style={{ '--letters': solution.length } as CSSProperties}>
      {tiles}
      {graded && <span className="sr-only">{describeGuess(guess, solution)}</span>}
    </div>
  );
}

export default Wordle;
