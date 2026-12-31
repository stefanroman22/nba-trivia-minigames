import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence from "../components/EndSequence";
import SwapText from "../components/motion/SwapText";
import { ScoreActions, ScoreLine } from "../components/ScorePanel";
import { Button, GameFrame, ProgressBar, Spinner } from "../components/ui";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { apiFetch } from "../utils/Api";
import { longestPart } from "../utils/nameFit";
import { fetchWholePool } from "../utils/pool";
import { playerMatches } from "../utils/criteria";
import { matchAnswer, normalizeAnswer } from "../utils/answerMatch";
import { FEEDBACK, ON_BOARD } from "../constants/messages";
import { keyboardFocus } from "../utils/keyboardFocus";
import { cellGuessKey } from "../utils/repeatGuess";
import type { AnswerReview } from "../types/review";
import type { Criterion, GridConfig, OnGameEnd, PlayerIndexEntry } from "../types/types";
import "../styles/NbaGrid.css";

export interface NbaGridProps {
  gameInfo: GridConfig[];
  onGameEnd: OnGameEnd;
  onPlayAgain?: () => void;
  onClose?: () => void;
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

type Phase = "loading" | "error" | "empty" | "playing" | "finished";
interface CellState { name: string }
interface GuessEntry { question_id: string; answer: string; correct: boolean; elapsed_ms: number }
type Tally = Record<string, Record<string, number>>;

const TOTAL_GUESSES = 9;
const POINTS_PER_CELL = 30;
const MAX_POINTS = POINTS_PER_CELL * 9;
/** The "Calculating score…" beat (Rule 7.3) and the longest it waits for the rarity numbers. */
const END_BEAT_MS = 1500;
const RARITY_TIMEOUT_MS = 4000;
/** What an unsolved square adds to the rarity total. */
const UNSOLVED_RARITY = 100;
const cellKey = (r: number, c: number) => `r${r}c${c}`;

/** Everyone's correct picks per cell, or null when they cannot be loaded. */
const fetchTally = (qid: string): Promise<Tally | null> =>
  fetch(`${BACKEND_ORIGIN}/trivia/nba-grid/tally/?qid=${encodeURIComponent(qid)}`)
    .then((r) => (r.ok ? (r.json() as Promise<Tally>) : null))
    .catch(() => null);

/** The share (0-100) of a cell's picks that named `pick`. `logged`: the tally already holds the player's own pick. */
const pickPct = (counts: Record<string, number> = {}, pick: string, logged: boolean): number => {
  const own = logged && counts[pick] ? 0 : 1;
  const total = Object.values(counts).reduce((a, b) => a + b, 0) + own;
  return Math.round((100 * ((counts[pick] ?? 0) + own)) / total);
};

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

export default function NbaGrid({ gameInfo, onGameEnd, onPlayAgain, onClose }: NbaGridProps) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [players, setPlayers] = useState<PlayerIndexEntry[]>([]);
  const [solved, setSolved] = useState<Record<string, CellState>>({});
  const [guessesLeft, setGuessesLeft] = useState(TOTAL_GUESSES);
  const [activeCell, setActiveCell] = useState<{ r: number; c: number } | null>(null);
  const [detailCell, setDetailCell] = useState<{ r: number; c: number } | null>(null);
  const [entry, setEntry] = useState("");
  const [popup, setPopup] = useState({ Text: "", Color: "" });
  const [showPopup, setShowPopup] = useState(false);
  // Pick share per solved cell; null until the end, and for good when the tally cannot be loaded.
  const [rarity, setRarity] = useState<Record<string, number> | null>(null);
  const [settled, setSettled] = useState(false); // the loader is over: score, rarity and detail show
  const [reloadKey, setReloadKey] = useState(0);

  const usedNamesRef = useRef<Set<string>>(new Set());
  const triedRef = useRef<Set<string>>(new Set()); // wrong picks, per cell
  const solvedRef = useRef<Record<string, CellState>>({});
  const guessLogRef = useRef<GuessEntry[]>([]);
  const startRef = useRef(Date.now());
  // The decided result's end-call while the loader runs: delivered after it, or on unmount (Close game).
  const pendingEndRef = useRef<(() => void) | null>(null);
  const overRef = useRef(false); // decided once
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cellRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const reduce = useReducedMotion();

  const config = gameInfo && gameInfo.length > 0 ? gameInfo[0] : null;
  const configRef = useRef(config);
  configRef.current = config;
  const playersRef = useRef(players);
  playersRef.current = players;

  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  const deliverEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  // Guess log (the flywheel); flushed at game end AND on unmount, each entry once.
  // Resolves whether the entries were stored; never rejects.
  const sendGuessLog = async (): Promise<boolean> => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return false;
    try {
      const res = await apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
        method: "POST",
        body: JSON.stringify({ game: "nba-grid", entries }),
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  // The log goes first, so the tally counts the player's own picks.
  const loadRarity = async (qid: string): Promise<Record<string, number> | null> => {
    const logged = await sendGuessLog();
    const tally = await fetchTally(qid);
    if (!tally) return null;
    return Object.fromEntries(
      Object.entries(solvedRef.current).map(([key, { name }]) => [key, pickPct(tally[key], name, logged)]),
    );
  };

  // Fetch the validation pool once (cache-hot on replays); Retry bumps reloadKey.
  useEffect(() => {
    let alive = true;
    setPhase("loading");
    fetchWholePool("players-index").then((res) => {
      if (!alive) return;
      if (!res.success || !res.data) {
        setPhase("error");
        return;
      }
      setPlayers(res.data as PlayerIndexEntry[]);
      setPhase(configRef.current ? "playing" : "empty");
    });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  // Fresh state whenever a new grid loads (e.g. play-again).
  useEffect(() => {
    clearTimers();
    setSolved({});
    solvedRef.current = {};
    setGuessesLeft(TOTAL_GUESSES);
    setActiveCell(null);
    setDetailCell(null);
    setEntry("");
    setShowPopup(false);
    setRarity(null);
    setSettled(false);
    pendingEndRef.current = null;
    overRef.current = false;
    usedNamesRef.current = new Set();
    triedRef.current = new Set();
    guessLogRef.current = [];
    startRef.current = Date.now();
    if (playersRef.current.length > 0) setPhase(configRef.current ? "playing" : "empty");
  }, [gameInfo]);

  // Unmount: cancel pending work, deliver a result already decided (Close game during the
  // loader) AND flush any unsent guesses (abandoned sessions feed the flywheel). Solo only (the
  // shell passes onClose; an online match does not): online, leaving the match or the host's
  // restart must not submit a round that is gone.
  useEffect(() => {
    return () => {
      clearTimers();
      if (onClose) deliverEnd();
      sendGuessLog();
    };
  }, []);

  // The end beat: the loader holds until the rarity numbers are in (or given up on), then the score shows.
  useEffect(() => {
    if (phase !== "finished" || !configRef.current) return;
    let alive = true;
    Promise.all([
      Promise.race([loadRarity(configRef.current.qid), wait(RARITY_TIMEOUT_MS)]),
      wait(END_BEAT_MS),
    ]).then(([pcts]) => {
      if (!alive) return;
      deliverEnd();
      setRarity(pcts);
      setSettled(true);
    });
    return () => {
      alive = false;
    };
  }, [phase]);

  const answerList = useMemo(
    () => players.map((p) => ({ answer: p.full_name, aliases: p.aliases })),
    [players],
  );
  const suggestions = useMemo(() => players.map((p) => p.full_name), [players]);

  const resolveEntry = (raw: string): PlayerIndexEntry | null => {
    const idx = matchAnswer(raw, answerList);
    return idx >= 0 ? players[idx] : null;
  };

  const flash = (Text: string, Color: string) => {
    setPopup({ Text, Color });
    setShowPopup(true);
    later(() => setShowPopup(false), 1400);
  };

  // The result is fixed the moment the game is decided, before the last popup's beat, so leaving in
  // that beat still delivers the points (deliverEnd, on unmount).
  const decide = () => {
    if (overRef.current) return;
    overRef.current = true;
    const cells = Object.keys(solvedRef.current).length;
    const score = POINTS_PER_CELL * cells;
    const cfg = configRef.current;
    // Lead each missed cell with an example no other cell shows, so the review doesn't repeat a name.
    const shown = new Set(Object.values(solvedRef.current).map((c) => c.name));
    const examplesFor = (rc: Criterion, cc: Criterion) => {
      const ex = exampleAnswers(rc, cc);
      const lead = ex.find((n) => !shown.has(n));
      if (lead) shown.add(lead);
      return lead ? [lead, ...ex.filter((n) => n !== lead)] : ex;
    };
    const review: AnswerReview | undefined = cfg
      ? {
          game: "nba-grid",
          rows: cfg.rows.map((c) => c.label),
          cols: cfg.cols.map((c) => c.label),
          cells: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => ({
            pick: solvedRef.current[cellKey(r, c)]?.name ?? null,
            examples: solvedRef.current[cellKey(r, c)] ? [] : examplesFor(cfg.rows[r], cfg.cols[c]),
          }))),
        }
      : undefined;
    pendingEndRef.current = () => onGameEnd?.(score, { inPlace: true, review });
  };

  // The grid stays in place at the end (Rule 7.3): loader, then score, rarity and the per-cell detail.
  const finish = () => {
    decide();
    setActiveCell(null);
    setEntry("");
    setDetailCell({ r: 0, c: 0 });
    setPhase("finished");
  };

  const openCell = (r: number, c: number) => {
    if (overRef.current || phase !== "playing" || guessesLeft <= 0) return;
    if (solved[cellKey(r, c)]) return;
    // Tapping the open cell closes it, which brings "Finish grid" back.
    setActiveCell(activeCell?.r === r && activeCell?.c === c ? null : { r, c });
    setEntry("");
  };

  // The dock leaves with the input or Place still focused: a keyboard player goes back to its cell.
  const closeDock = (key: string) => {
    if (keyboardFocus()) cellRefs.current[key]?.focus({ preventScroll: true });
    setActiveCell(null);
  };

  const submitGuess = (rawValue?: string) => {
    if (overRef.current || phase !== "playing" || !activeCell || !config) return;
    const { r, c } = activeCell;
    const key = cellKey(r, c);
    if (solved[key]) {
      setActiveCell(null);
      return;
    }
    const raw = (rawValue ?? entry).trim();
    if (!raw) return;
    setEntry("");

    const matched = resolveEntry(raw);
    if (!matched) {
      flash(FEEDBACK.notFound, "var(--muted)"); // typo: costs nothing
      return;
    }

    const norm = normalizeAnswer(matched.full_name);
    if (usedNamesRef.current.has(norm)) {
      flash("Already used on this grid", "var(--muted)"); // costs nothing
      return;
    }
    const tried = cellGuessKey(key, matched.full_name);
    if (triedRef.current.has(tried)) {
      flash(FEEDBACK.alreadyTried, "var(--muted)"); // same wrong pick on this cell: costs nothing
      return;
    }

    const ok =
      playerMatches(matched, config.rows[r]) && playerMatches(matched, config.cols[c]);
    guessLogRef.current.push({
      question_id: `${config.qid}:${key}`,
      answer: matched.full_name,
      correct: ok,
      elapsed_ms: Date.now() - startRef.current,
    });

    if (ok) {
      usedNamesRef.current.add(norm);
      const next = { ...solved, [key]: { name: matched.full_name } };
      setSolved(next);
      solvedRef.current = next;
      closeDock(key);
      flash(`Correct! +${POINTS_PER_CELL}`, ON_BOARD);
      if (Object.keys(next).length === 9) {
        decide();
        later(finish, 750);
      }
      return;
    }

    // Wrong real player burns one guess; the cell stays open.
    triedRef.current.add(tried);
    const left = guessesLeft - 1;
    setGuessesLeft(left);
    flash("Doesn't fit that cell", "var(--bad)");
    if (left <= 0) {
      closeDock(key);
      decide();
      later(finish, 750);
    }
  };

  /** Up to three well-known players who fit both criteria, leaving out `except` (the player's own pick). */
  const exampleAnswers = (rc: Criterion, cc: Criterion, except?: string): string[] =>
    players
      .filter((p) => p.full_name !== except && playerMatches(p, rc) && playerMatches(p, cc))
      .sort((a, b) => a.fame_tier - b.fame_tier)
      .slice(0, 3)
      .map((p) => p.full_name);

  // ---- States: loading / error / empty ----
  if (phase === "loading") {
    return <Spinner label="Drawing the grid…" />;
  }
  if (phase === "error") {
    return (
      <GameFrame>
        <GameFrame.Board>
          <p className="ng-state-msg">Couldn’t load the player list.</p>
        </GameFrame.Board>
        <GameFrame.Action>
          <Button size="sm" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </Button>
        </GameFrame.Action>
      </GameFrame>
    );
  }
  if (phase === "empty" || !config) {
    return (
      <GameFrame>
        <GameFrame.Board>
          <p className="ng-state-msg">No grid available. Please try again later.</p>
        </GameFrame.Board>
      </GameFrame>
    );
  }

  const solvedCount = Object.keys(solved).length;
  const finished = phase === "finished";

  // Lower is rarer: the solved cells' pick shares, plus 100 for every unsolved one.
  const rarityTotal = rarity
    ? Object.values(rarity).reduce((a, b) => a + b, 0) + UNSOLVED_RARITY * (9 - solvedCount)
    : null;

  // The tapped cell of the finished grid: criteria, the pick's share, example answers.
  const detail = (() => {
    if (!finished || !detailCell) return null;
    const { r, c } = detailCell;
    const key = cellKey(r, c);
    const pick = solved[key]?.name;
    return {
      key,
      label: `${config.rows[r].label} × ${config.cols[c].label}`,
      isSolved: !!pick,
      pct: rarity?.[key] ?? null,
      examples: exampleAnswers(config.rows[r], config.cols[c], pick),
    };
  })();

  return (
    <GameFrame>
      {/* Status: what you're doing + solved count (the finished board shows it, Rule 7.1), guesses meter */}
      <GameFrame.Status
        left={
          <>
            <GameFrame.Label>FILL THE GRID</GameFrame.Label>
            {!finished && <span className="ng-solved tnum">{solvedCount}/9</span>}
          </>
        }
        right={
          <span className={`ng-meter${guessesLeft <= 2 ? " is-low" : ""}`}>
            <span className="ng-meter-label">GUESSES</span>
            <span className="ng-meter-num tnum">{guessesLeft}/{TOTAL_GUESSES}</span>
          </span>
        }
      />

      {/* Progress — spec §5: always the root's 2nd child, full width */}
      <ProgressBar value={guessesLeft} max={TOTAL_GUESSES} />

      {/* Board: 4x4 (blank corner + 3 col chips + 3 row chips + 9 cells) */}
      <GameFrame.Board>
      <div className="ng-board" role="grid" aria-label="Immaculate grid">
        <div className="ng-corner" aria-hidden="true" />
        {config.cols.map((c, i) => (
          <div key={`col-${i}`} className="ng-head-cell ng-col-head">{c.label}</div>
        ))}

        {config.rows.map((rowC, r) => (
          <div key={`row-${r}`} className="ng-board-row" style={{ display: "contents" }}>
            <div className="ng-head-cell ng-row-head">{rowC.label}</div>
            {config.cols.map((colC, c) => {
              const key = cellKey(r, c);
              const cell = solved[key];
              const isActive = !finished && activeCell?.r === r && activeCell?.c === c;
              const pct = rarity?.[key];
              const isDetail = settled && detailCell?.r === r && detailCell?.c === c;
              const missed = finished && !cell;
              const cls =
                "ng-cell" +
                (cell ? " is-solved" : "") +
                (isActive ? " is-active" : "") +
                (missed ? " is-missed" : "") +
                (isDetail ? " is-detail" : "");
              return (
                <button
                  key={key}
                  ref={(el) => { cellRefs.current[key] = el; }}
                  type="button"
                  className={cls}
                  onClick={() => (finished ? setDetailCell({ r, c }) : openCell(r, c))}
                  aria-label={
                    `${rowC.label} and ${colC.label}: ` +
                    (cell ? cell.name + (pct != null ? `, ${pct}% picked this` : "") : missed ? "not solved" : "empty, tap to answer")
                  }
                >
                  {cell ? (
                    <>
                      {/* One fixed-height mark: the check while playing, the pick share once it is known */}
                      <span className="ng-cell-mark">
                        <SwapText swapKey={pct == null ? "check" : "pct"}>
                          {pct == null ? (
                            <svg className="ng-check" viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <span className="ng-cell-pct tnum">{pct}%</span>
                          )}
                        </SwapText>
                      </span>
                      <span className="ng-cell-name" style={{ "--ng-part": longestPart(cell.name) } as CSSProperties}>
                        {cell.name}
                      </span>
                    </>
                  ) : missed ? (
                    <span className="ng-cell-plus" aria-hidden="true">—</span>
                  ) : (
                    <span className="ng-cell-plus" aria-hidden="true">+</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      </GameFrame.Board>

      {/* Dock / hint → spinner → detail, score and rarity (Rule 7.3); .endseq reserves the dock's height */}
      <GameFrame.Action>
      <EndSequence
        phase={!finished ? "input" : settled ? "score" : "loader"}
        input={
          <div className="ng-bottom">
            <AnimatePresence mode="wait" initial={false}>
              {activeCell ? (
                <motion.div
                  key="dock"
                  className="ng-dock"
                  initial={reduce ? undefined : { opacity: 0, y: 8 }}
                  animate={reduce ? undefined : { opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                >
                  <div className="ng-dock-hint">
                    {config.rows[activeCell.r].label} <span className="ng-x">×</span> {config.cols[activeCell.c].label}
                  </div>
                  <GameFrame.InputRow>
                    <AutocompleteInput
                      placeholder="Name a player…"
                      value={entry}
                      setValue={setEntry}
                      suggestions={suggestions}
                      maxResults={8}
                      onSubmit={(v) => submitGuess(v)}
                      customStyleInput={{ width: "100%", maxWidth: "100%", height: "44px", fontSize: "0.9rem" }}
                    />
                    <Button size="sm" onClick={() => submitGuess()} softDisabled={entry.trim() === ""}>
                      Place
                    </Button>
                  </GameFrame.InputRow>
                </motion.div>
              ) : (
                <motion.div
                  key="hint"
                  className="ng-hintbar"
                  initial={reduce ? undefined : { opacity: 0 }}
                  animate={reduce ? undefined : { opacity: 1 }}
                  exit={reduce ? undefined : { opacity: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  <span className="ng-hint">Tap a cell to make your pick</span>
                  <button type="button" className="ng-finish" onClick={finish}>
                    Finish grid →
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        }
        score={
          <>
            {detail && (
              <div className="ng-detail-slot">
                <SwapText swapKey={detail.key} className="ng-detail">
                  <span className="ng-detail-head font-display">{detail.label}</span>
                  <span className="ng-detail-pick">
                    {!detail.isSolved
                      ? <span className="ng-miss">You didn’t solve this cell</span>
                      : detail.pct != null && <><span className="tnum">{detail.pct}%</span> picked this</>}
                  </span>
                  <span className="ng-detail-ex">
                    {detail.examples.length > 0
                      ? <>e.g. {detail.examples.join(", ")}</>
                      : !detail.isSolved && "No sample answers"}
                  </span>
                </SwapText>
              </div>
            )}
            {/* ScorePanel's own box, with the rarity total between its two halves */}
            <div className="scorepanel">
              <ScoreLine score={POINTS_PER_CELL * solvedCount} outOf={MAX_POINTS} />
              {rarityTotal != null && (
                <span className="ng-rarity-total">Rarity <span className="tnum">{rarityTotal}</span> · lower is rarer</span>
              )}
              <ScoreActions onPlayAgain={onPlayAgain} onClose={onClose} />
            </div>
          </>
        }
      />
      </GameFrame.Action>

      <SubmitGuessPopup show={showPopup} text={popup.Text} color={popup.Color} />
    </GameFrame>
  );
}
