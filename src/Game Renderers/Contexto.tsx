// LeContexto — similarity guesser. Name any player; see how close (by rank) you
// are to a hidden daily secret.
//
// Both modes are handed ONE precomputed ContextoQuestion as gameInfo[0]: the
// day, the secret (a full PlayerIndexEntry) and the WHOLE ranking of every
// playable player against it, computed server-side
// (backend/trivia/questions/games/contexto.py). Single-player fetches it from
// the questions store (utils/questions.ts fetchQuestion); a multiplayer room is
// dealt one by the relay (multiplayer_server/src/questions.js deal) and every
// member receives the same object, so two players can never rank against
// different secrets. The renderer never downloads the player pool and has no
// similarity engine of its own — it looks a guessed player's id up in the
// precomputed ranking. Names are resolved against the shared names list
// (useNames / buildNameLookup). Spec:
// docs/superpowers/specs/2026-09-10-questions-store-design.md §10.3.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import GiveUp from "../components/GiveUp";
import ScorePanel from "../components/ScorePanel";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { Button, GameFrame, Spinner } from "../components/ui";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { FEEDBACK, PLACEHOLDER, IN_LIST, ON_BOARD } from "../constants/messages";
import { followRow, useGlideList } from "../hooks/useGlideList";
import { useNames } from "../hooks/useNames";
import { apiFetch } from "../utils/Api";
import { normalizeAnswer } from "../utils/answerMatch";
import { buildNameLookup, pickGuessId } from "../utils/questions";
import { contextoShareText, shareResult } from "../utils/shareResult";
import { CONTEXTO_MAX, contextoScore } from "../utils/gameScoring";
import { guessesToHint, pickHint, readSavedEntry, savedEntry } from "../utils/contextoHint";
import knownPlayers from "../data/known-players.json";
import type { OnGameEnd, ContextoQuestion } from "../types/types";
import { fadeIn } from "../motion/variants";
import { clearDailyBoard, updateDailyGuesses } from "../utils/dailyResume";
import "../styles/Contexto.css";
import { useAnswersShown } from "../context/BoardHoldContext";

export interface ContextoProps {
  /** One precomputed ContextoQuestion — the same shape in single-player and multiplayer. */
  gameInfo: ContextoQuestion[];
  onGameEnd: OnGameEnd;
  /** Closes the game and returns to idle — the in-place ScorePanel's "Close game".
   *  No "Play again": solo Contexto is once per day. */
  onClose?: () => void;
  /** Solo daily run: the Paris day the server claimed (MiniGame via renderGame; never passed online, so it
   *  alone gates them all). It turns on the hint, the end panel's Share and streak line, and the board is
   *  saved under it after every guess (utils/dailyResume.ts). */
  day?: string;
  /** Solo daily run resumed after a reload: the guessed player ids (as strings; a hinted one is "hint:<id>"), in order. */
  resumeGuesses?: string[];
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

/** Row/bar color bucket (also the answer review's rows). */
// eslint-disable-next-line react-refresh/only-export-components
export function rankColor(rank: number): "good" | "brand" | "bad" {
  if (rank <= 25) return "good";
  if (rank <= 100) return "brand";
  return "bad";
}

/** Players a fan can name: the ones a hint picks from (written by `manage.py known_players`). */
const KNOWN_PLAYERS: ReadonlySet<number> = new Set(knownPlayers);

interface GuessRow {
  pid: number;
  name: string;
  rank: number;
  /** Shown by a hint, not guessed: it is not counted in GUESSES. */
  hint?: boolean;
}

interface GuessEntry {
  question_id: string;
  answer: string;
  correct: boolean;
  elapsed_ms: number;
}

export default function Contexto({ gameInfo, onGameEnd, onClose, day, resumeGuesses, multiplayer }: ContextoProps) {
  // The round IS the question, however it arrived (fetched solo, dealt online).
  const question = gameInfo[0] as ContextoQuestion | undefined;

  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const [rows, setRows] = useState<GuessRow[]>([]);
  const [guessedIds, setGuessedIds] = useState<Set<number>>(new Set());
  // The hinted ones among `guessedIds` (which holds every player on the board, in the order they came).
  const [hintIds, setHintIds] = useState<ReadonlySet<number>>(new Set());
  const [guess, setGuess] = useState("");
  const [won, setWon] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const [popup, setPopup] = useState({ Text: "", Color: "" });
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [endState, setEndState] = useState<{ score: number; won: boolean; rows: GuessRow[] } | null>(null);
  const [shareLabel, setShareLabel] = useState("Share");
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startRef = useRef(Date.now());
  const guessLogRef = useRef<GuessEntry[]>([]);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [popKey, setPopKey] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const endedRef = useRef(false); // hard guard: onGameEnd fires at most once
  // The decided result while the 1.5 s loader beat runs: leaving in that window
  // (Close game) still hands the points to the shell (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);

  // All delayed work goes through these so an exit/unmount can never fire a
  // stale onGameEnd (or setState) for an abandoned game.
  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = null;
    if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
    shareTimerRef.current = null;
  };
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  // The ranking is already computed server-side; wrap the [personId, rank]
  // pairs in a Map for O(1) lookup, built once per question.
  const rankById = useMemo(() => new Map<number, number>(question?.ranking ?? []), [question]);
  // Shared names list: a typed guess resolves to a person_id (and back to a
  // display name) through it.
  const names = useNames();
  const lookup = useMemo(() => (names ? buildNameLookup(names) : null), [names]);

  const secret = question?.secret ?? null;
  // A failed names list arrives as [] (useNames): no name could resolve, so the round is not playable.
  const ready = !!(names?.length && lookup && rankById.size);
  const suggestions = useMemo(() => lookup?.suggestions ?? [], [lookup]);

  // Solo daily board resumed after a reload: its saved guesses are rebuilt once the ranking and the names
  // are in, during render (React's adjust-state-while-rendering pattern), so the board's first frame
  // already lists them: no empty prompt, no row entrance, no count up of GUESSES (Rule 5.1). Ids the
  // question does not rank (or its #1, which would mean a finished board) are dropped. `restoredFor` is
  // the question they went into: the reset effect below leaves that board alone.
  const [restorePending, setRestorePending] = useState(() => !!(day && resumeGuesses?.length));
  const [restoredFor, setRestoredFor] = useState<ContextoQuestion[] | null>(null);
  const [restoredIds, setRestoredIds] = useState<ReadonlySet<number>>(() => new Set());
  if (restorePending && ready && lookup) {
    const ids: number[] = [];
    const hinted = new Set<number>();
    for (const raw of resumeGuesses ?? []) {
      const { pid, hinted: isHint } = readSavedEntry(raw);
      const rank = rankById.get(pid);
      if (rank == null || rank === 1 || ids.includes(pid)) continue;
      ids.push(pid);
      if (isHint) hinted.add(pid);
    }
    setRestorePending(false);
    setRestoredFor(gameInfo);
    setRestoredIds(new Set(ids));
    setGuessedIds(new Set(ids));
    setHintIds(hinted);
    setRows(
      ids
        .map((pid) => ({ pid, name: lookup.nameOf(pid) ?? String(pid), rank: rankById.get(pid) as number, hint: hinted.has(pid) }))
        .sort((a, b) => a.rank - b.rank),
    );
  }

  // Resolve a typed guess to { pid, name, rank }. Returns null for a name this
  // game doesn't recognize.
  const resolveGuess = (raw: string): { pid: number; name: string; rank: number } | null => {
    if (!lookup) return null;
    // A shared name means the secret when he is one of them, else the first namesake with a rank.
    const pid = pickGuessId(lookup.resolveIds(raw), secret?.person_id, (id) => rankById.has(id));
    if (pid == null) return null;
    const rank = rankById.get(pid);
    if (rank == null) return null;
    return { pid, name: lookup.nameOf(pid) ?? raw, rank };
  };

  // Fire-and-forget guess log (the data flywheel). apiFetch only attaches the
  // JWT when one exists, so guests log anonymously and it never blocks the game.
  const sendGuessLog = () => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return;
    apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
      method: "POST",
      body: JSON.stringify({ game: "contexto", entries }),
    }).catch(() => { /* analytics only */ });
  };

  // Fresh state whenever a new question arrives (not over the resumed board of this very question).
  useEffect(() => {
    if (restoredFor === gameInfo) return;
    clearTimers();
    pendingEndRef.current = null;
    setRows([]);
    setGuessedIds(new Set());
    setHintIds(new Set());
    setGuess("");
    setWon(false);
    setGaveUp(false);
    setShowPopup(false);
    setBottomPhase("input");
    setEndState(null);
    setShareLabel("Share");
    endedRef.current = false;
    startRef.current = Date.now();
    guessLogRef.current = [];
  }, [gameInfo, restoredFor]);

  // Unmount: cancel pending work, deliver a result already decided (Close game
  // during the loader beat) and flush any un-sent guesses (abandoned sessions
  // still feed the flywheel; no-op when already flushed).
  useEffect(() => {
    return () => {
      clearTimers();
      flushPendingEnd();
      sendGuessLog();
    };
  }, []);

  const flash = (text: string, color: string) => {
    setPopup({ Text: text, Color: color });
    setPopKey((k) => k + 1); // every answer enters again (Rule 6.1)
    setShowPopup(true);
    // One hide timer: a newer answer restarts the window instead of being hidden by the older timer.
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = setTimeout(() => setShowPopup(false), 1500);
  };

  // Ends in place (Rule 7.3): the guess list and the revealed secret stay on
  // screen; the input row cross-fades to the loader, then to the ScorePanel.
  const endOnce = (finalScore: number, didWin: boolean, finalRows: GuessRow[]) => {
    if (endedRef.current) return;
    endedRef.current = true;
    // A finished daily board (found or given up) is never resumable: its save goes now, before the loader.
    if (day) clearDailyBoard("contexto");
    const end = () =>
      onGameEnd?.(finalScore, {
        inPlace: true,
        review: secret
          ? {
              game: "contexto",
              secret: { person_id: secret.person_id, full_name: secret.full_name },
              rows: finalRows,
              poolSize: rankById.size,
              won: didWin,
            }
          : undefined,
      });
    // Solo only: online, leaving the match or the host's restart must not submit a round that is gone.
    pendingEndRef.current = multiplayer ? null : end;
    if (answersShown) { // online the score comes with the secret player
      setEndState({ score: finalScore, won: didWin, rows: finalRows });
      setBottomPhase("score");
      answersShown();
    } else setBottomPhase("loader");
    later(() => {
      pendingEndRef.current = null;
      end();
      setEndState({ score: finalScore, won: didWin, rows: finalRows });
      setBottomPhase("score");
    }, 1500);
  };

  // Spoiler-free share (solo daily only: `day` is passed only for a solo daily run, never online): the
  // share sheet on phones, else the clipboard, and the button reads "Copied!" for a moment. A closed
  // sheet changes nothing.
  const onShare = endState && day
    ? () => {
        void shareResult(
          contextoShareText({ rows: endState.rows, won: endState.won, poolSize: rankById.size, day }),
        ).then((outcome) => {
          if (outcome !== "copied") return;
          setShareLabel("Copied!");
          if (shareTimerRef.current) clearTimeout(shareTimerRef.current);
          shareTimerRef.current = setTimeout(() => setShareLabel("Share"), 1800);
        });
      }
    : undefined;

  const saveBoard = (forDay: string, ids: number[], hinted: ReadonlySet<number>) =>
    updateDailyGuesses("contexto", forDay, ids.map((id) => savedEntry(id, hinted.has(id))));

  const guessCount = guessedIds.size - hintIds.size;
  // Solo daily only: online, both players race for the same secret.
  const hintWait = guessesToHint(guessedIds, hintIds);
  // What the hint takes off the points of a right next guess (0 once they are at the minimum).
  const hintCost = contextoScore(guessCount + 1, hintIds.size) - contextoScore(guessCount + 1, hintIds.size + 1);

  const handleHint = () => {
    if (!day || !question || !lookup || won || gaveUp || hintWait > 0) return;
    const hint = pickHint(question.ranking, guessedIds, KNOWN_PLAYERS);
    if (!hint) return;
    const { pid, rank } = hint;
    const name = lookup.nameOf(pid) ?? String(pid);
    const hinted = new Set(hintIds).add(pid);
    setHintIds(hinted);
    setGuessedIds((prev) => new Set(prev).add(pid));
    setRows((prev) => [...prev, { pid, name, rank, hint: true }].sort((a, b) => a.rank - b.rank));
    saveBoard(day, [...guessedIds, pid], hinted);
    flash(FEEDBACK.hint(name, rank), IN_LIST);
  };

  const handleGuess = (raw: string) => {
    if (!secret || !ready || won || gaveUp) return;
    if (!normalizeAnswer(raw)) return;
    const resolved = resolveGuess(raw);
    if (!resolved) {
      flash(FEEDBACK.notFound, "var(--muted)"); // costs nothing: neutral (Rule 6.0)
      return;
    }
    const { pid, name, rank } = resolved;
    if (guessedIds.has(pid)) {
      flash(FEEDBACK.alreadyTried, "var(--muted)");
      setGuess("");
      return;
    }
    const nextCount = guessCount + 1;
    guessLogRef.current.push({
      question_id: String(secret.person_id),
      answer: name,
      correct: rank === 1,
      elapsed_ms: Date.now() - startRef.current,
    });
    setGuessedIds((prev) => new Set(prev).add(pid));
    setRows((prev) => [...prev, { pid, name, rank }].sort((a, b) => a.rank - b.rank));
    setGuess("");
    // Solo daily run: the board is saved after every guess, so a reload picks it up (endOnce clears it).
    if (day) saveBoard(day, [...guessedIds, pid], hintIds);

    if (rank === 1) {
      setWon(true);
      const finalScore = contextoScore(nextCount, hintIds.size);
      flash(FEEDBACK.correct(finalScore), ON_BOARD);
      sendGuessLog();
      endOnce(finalScore, true, [...rows, { pid, name, rank }].sort((a, b) => a.rank - b.rank));
    } else {
      flash(`#${rank}`, IN_LIST);
    }
  };

  const handleGiveUp = () => {
    if (!secret || won || gaveUp) return;
    setGaveUp(true);
    flash(FEEDBACK.was(secret.full_name), "var(--bad)");
    sendGuessLog();
    endOnce(0, false, rows);
  };

  const revealed = won || gaveUp;
  useGlideList(listRef, rows.length + Number(revealed));
  // The newest guess stands where its rank puts it: in a list that is full, the list follows it there.
  const newest = [...guessedIds].at(-1);
  const at = rows.findIndex((r) => r.pid === newest);
  const fresh = newest !== undefined && !restoredIds.has(newest);
  useLayoutEffect(() => {
    if (fresh && at >= 0 && listRef.current) return followRow(listRef.current, at, !!reduce);
    // Once per guess: where the others stand does not move the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest]);

  // Loading, then the unplayable-round state. Once the shared names list has
  // resolved (or failed) and there is still no secret, ranking or name, the
  // round can't be played: an error in the frame (Rule 0), no spinner.
  if (names === null) return <Spinner label="Calibrating the radar…" />;
  if (!secret || !ready) {
    return (
      <GameFrame>
        <GameFrame.Board>
          <div className="cx-state" role="alert">
            <p className="cx-state-title">No player data available</p>
            <p className="cx-state-msg">Please try again later.</p>
          </div>
        </GameFrame.Board>
      </GameFrame>
    );
  }

  const poolSize = rankById.size;
  const restoredGuesses = [...restoredIds].filter((id) => !hintIds.has(id)).length;
  const barWidth = (rank: number) =>
    `${Math.max(5, Math.round(100 * (1 - (rank - 1) / Math.max(1, poolSize - 1))))}%`;

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>NAME THE PLAYER</GameFrame.Label>}
        right={<GameFrame.Score value={guessCount} from={restoredGuesses} label="GUESSES" />}
      />

      <GameFrame.Board>
      {/* The #1 secret card heads the ranking. Always mounted with a fixed-size
          photo box, so the end-of-game reveal swaps its content in place and the
          board never resizes (Rule 6.2); the answer then stays on screen. */}
      <div
        className={`cx-reveal${revealed ? (won ? " is-good" : " is-brand") : ""}`}
      >
        <span className="cx-reveal-photo">
          {revealed ? (
            <PlayerPhoto personId={secret.person_id} alt={secret.full_name} frame="avatar" />
          ) : (
            <svg viewBox="0 0 64 72" aria-hidden="true">
              <circle cx="32" cy="26" r="13" />
              <path d="M8 72 C8 54 22 47 32 47 C42 47 56 54 56 72 Z" />
            </svg>
          )}
        </span>
        <span className="cx-reveal-text">
          <span className="cx-reveal-label">{revealed ? "The secret player" : "Secret player"}</span>
          <span className="cx-row-name font-display">{revealed ? secret.full_name : "? ? ?"}</span>
        </span>
        <span className="cx-row-rank tnum">#1</span>
      </div>

      {/* As tall as its prompt, then a row taller per guess up to a few rows (.glide-list, ui.css); after that it scrolls. */}
      <div
        className={`cx-list glide-list${rows.length === 0 ? " is-empty" : ""}${revealed && !multiplayer ? " is-short" : ""}`}
        style={{ "--list-shown": Math.max(1, rows.length) } as CSSProperties}
        ref={listRef}
      >
        {/* The prompt fades out of the flow (popLayout) as the first row opens in its place. It is only for a round in
            progress: once the round is solved or given up it fades. */}
        <AnimatePresence mode="popLayout" initial={false}>
          {rows.length === 0 && !revealed && !restorePending && (
            <motion.div key="empty" className="cx-empty" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <p className="cx-empty-title font-display">Name any player to begin.</p>
              <p className="cx-empty-sub">#1 is the secret. Green is close, red is cold.</p>
            </motion.div>
          )}
        </AnimatePresence>
        {/* A new row opens from nothing where its rank puts it, so the others slide apart. A row restored from the saved
            board is already there. */}
        {rows.map((r) => (
          <div
            key={r.pid}
            className={`cx-row glide-row is-${rankColor(r.rank)}${r.rank === 1 ? " is-win" : ""}${restoredIds.has(r.pid) ? " is-restored" : ""}`}
          >
            <span className="cx-row-name font-display">
              {r.name}
              {r.hint && <span className="cx-hint-tag"> HINT</span>}
            </span>
            <span className="cx-bar-track">
              <span className="cx-bar-fill" style={{ width: barWidth(r.rank) }} />
            </span>
            <span className="cx-row-rank tnum">#{r.rank}</span>
          </div>
        ))}
      </div>
      </GameFrame.Board>

      <GameFrame.Action>
        {/* Input → spinner → score (shared answers-shown end sequence, Rule 7.3) */}
        <EndSequence
          phase={bottomPhase}
          input={
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder={PLACEHOLDER.player}
                value={guess}
                setValue={setGuess}
                suggestions={suggestions}
                onSubmit={(v) => handleGuess(v)}
                maxResults={8}
                ranked
                nicknames={lookup?.nicknames}
                locked={revealed}
              />
              <Button
                size="md"
                aria-label="Confirm guess"
                onClick={() => handleGuess(guess)}
                softDisabled={won || gaveUp || guess.trim() === ""}
              >
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          quiet={
            <>
              {day && (
                <button
                  type="button"
                  className="gf-giveup cx-giveup cx-hint"
                  onClick={handleHint}
                  aria-disabled={revealed || hintWait > 0 || undefined}
                >
                  {hintWait > 0
                    ? `Hint in ${hintWait} ${hintWait === 1 ? "guess" : "guesses"}`
                    : hintCost > 0 ? `Hint (−${hintCost} pts)` : "Hint (free)"}
                </button>
              )}
              <GiveUp onClick={handleGiveUp} over={revealed} />
            </>
          }
          score={
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={CONTEXTO_MAX}
              onClose={onClose}
              onShare={onShare}
              shareLabel={shareLabel}
              streak={!!day}
            />
          }
        />
      </GameFrame.Action>

      <SubmitGuessPopup show={showPopup} text={popup.Text} color={popup.Color} popKey={popKey} />
    </GameFrame>
  );
}
