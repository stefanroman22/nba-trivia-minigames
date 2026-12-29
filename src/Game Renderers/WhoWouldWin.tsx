import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button, GameFrame, ProgressBar, Spinner } from "../components/ui";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import RoundRecap, { type RoundRecapRow } from "../components/RoundRecap";
import ScorePanel from "../components/ScorePanel";
import SwapText from "../components/motion/SwapText";
import { fadeIn } from "../motion/variants";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { apiFetch } from "../utils/Api";
// Scoring constants (WWW_POINTS_MAJORITY = 10, WWW_POINTS_MINORITY = 5) live in
// whoWouldWinPoints.ts so the node test can import them — change them there.
import { pointsFor, WWW_MAX_POINTS, WWW_POINTS_MAJORITY, WWW_POINTS_MINORITY } from "../utils/whoWouldWinPoints";
import { roundsShareText, type RoundMark } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import type { WwwMatchup, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import "../styles/WhoWouldWin.css";

interface WhoWouldWinProps {
  gameInfo: WwwMatchup[];
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  onPlayAgain?: () => void;
  onClose?: () => void;
}

type Side = "a" | "b";

interface Tally {
  qid: string;
  a: number;
  b: number;
  total: number;
}

type TallyMap = Record<string, Tally | "error">;

interface PickRecord {
  qid: string;
  /** null = skipped (no vote, no points). */
  choice: Side | null;
}

const TALLY_TIMEOUT_MS = 8000;
/** The end loader shows at least this long (shared end-sequence timing). */
const END_LOADER_MS = 1500;

const totalScore = (picks: PickRecord[], tallies: TallyMap) =>
  picks.reduce((sum, p) => sum + pointsFor(p.choice, tallies[p.qid]), 0);

function WhoWouldWin({ gameInfo, onGameEnd, onPlayAgain, onClose, onScore }: WhoWouldWinProps) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Side | null>(null);
  const [picks, setPicks] = useState<PickRecord[]>([]);
  // Community split per matchup. Absent for a picked matchup = still loading;
  // "error" = the tally request failed (play continues without a split).
  const [tallies, setTallies] = useState<TallyMap>({});
  // A vote whose split has not come in yet counts as the majority, like at the end.
  useReportScore(totalScore(picks, tallies), onScore);
  const [phase, setPhase] = useState<EndSequencePhase>("input");
  // The last board has faded out: only then does the result come in, with the final board and in the same step.
  const [boardGone, setBoardGone] = useState(false);
  // Tallies frozen when the game ends, so a late tally can never make the list
  // disagree with the score that was awarded.
  const [endTallies, setEndTallies] = useState<TallyMap | null>(null);
  const talliesRef = useRef<TallyMap>({});
  const pendingVotesRef = useRef<Set<Promise<void>>>(new Set());
  const endedRef = useRef(false);
  // Bumped on reset/unmount so an in-flight vote/tally can never set state
  // into a new session.
  const sessionRef = useRef(0);
  const startRef = useRef(Date.now());
  const nextRef = useRef<HTMLButtonElement>(null);
  const cardARef = useRef<HTMLButtonElement>(null);
  // Set by Next: once the next matchup is on screen its first card takes the focus Next leaves behind.
  const focusCardRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // The decided result from the last matchup's vote (or its Skip) until the final loader ends: leaving in
  // that window (Close game), See results pressed or not, still hands the points to the shell
  // (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);
  const reduce = useReducedMotion();
  const { shareLabel, share } = useShareButton();

  // All delayed work goes through these so a reset/unmount can never fire a
  // stale onGameEnd (or setState) for an abandoned game.
  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  // Fresh state whenever a new matchup set loads (e.g. play-again).
  useEffect(() => {
    sessionRef.current += 1;
    clearTimers();
    pendingEndRef.current = null;
    setIdx(0);
    setPicked(null);
    setPicks([]);
    setTallies({});
    setPhase("input");
    setBoardGone(false);
    setEndTallies(null);
    talliesRef.current = {};
    pendingVotesRef.current = new Set();
    endedRef.current = false;
    startRef.current = Date.now();
  }, [gameInfo]);

  // The chosen card and Next only turn aria-disabled (they keep the focus), so move it on to the next
  // step: to Next after a pick, to the next matchup's first card after Next.
  useEffect(() => {
    if (picked) nextRef.current?.focus({ preventScroll: true });
    else if (focusCardRef.current) {
      focusCardRef.current = false;
      cardARef.current?.focus({ preventScroll: true });
    }
  }, [picked, idx]);

  useEffect(() => {
    return () => {
      sessionRef.current += 1;
      clearTimers();
      flushPendingEnd();
    };
  }, []);

  const matchup = gameInfo && gameInfo.length > 0 ? gameInfo[idx] : null;
  const total = gameInfo?.length ?? 0;
  const ended = phase !== "input";

  // Log the vote through the guess-log flywheel (best effort — apiFetch adds the
  // JWT only when one exists, so guests vote anonymously), THEN read the tally so
  // the player's own vote is part of the split they see (and are scored on).
  const castVote = async (qid: string, side: Side, elapsedMs: number) => {
    const sess = sessionRef.current;
    try {
      await apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
        method: "POST",
        body: JSON.stringify({
          game: "who-would-win",
          entries: [{ question_id: qid, answer: side, correct: false, elapsed_ms: elapsedMs }],
        }),
      });
    } catch {
      /* analytics only — still show the community numbers */
    }
    let result: Tally | "error";
    try {
      const res = await fetch(
        `${BACKEND_ORIGIN}/trivia/who-would-win/tally/?qid=${encodeURIComponent(qid)}`,
        // Older Safari has no AbortSignal.timeout: no signal there (startEnd's wait is bounded on its own).
        { signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(TALLY_TIMEOUT_MS) : undefined },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const t = (await res.json()) as Tally;
      if (typeof t.a !== "number" || typeof t.b !== "number") throw new Error("bad tally");
      result = { qid, a: t.a, b: t.b, total: t.a + t.b };
    } catch {
      result = "error";
    }
    if (sess !== sessionRef.current) return;
    talliesRef.current = { ...talliesRef.current, [qid]: result };
    setTallies(talliesRef.current);
  };

  // GAME END CONTRACT: exactly once, in place. The score is computed from the
  // tallies as they stand (a missing one counts as the majority).
  const end = (finalPicks: PickRecord[]) => {
    if (endedRef.current) return;
    endedRef.current = true;
    onGameEnd?.(totalScore(finalPicks, talliesRef.current), {
      inPlace: true,
      review: {
        game: "who-would-win",
        rounds: gameInfo.map((m) => ({
          qid: m.qid,
          a: m.a.label,
          b: m.b.label,
          pick: finalPicks.find((p) => p.qid === m.qid)?.choice ?? null,
        })),
      },
    });
  };

  // Every matchup is decided: from here closing the game counts. Solo only (the
  // shell passes onClose; an online match does not): there, leaving the match or
  // the host's restart must not submit a round that is gone.
  const armPendingEnd = (finalPicks: PickRecord[]) => {
    pendingEndRef.current = onClose ? () => end(finalPicks) : null;
  };

  // The loader waits for any vote still in flight (bounded by the tally timeout)
  // with a 1.5s floor; then the game ends and its tallies are frozen.
  const startEnd = (finalPicks: PickRecord[]) => {
    if (endedRef.current) return;
    setPhase("loader");
    const sess = sessionRef.current;
    armPendingEnd(finalPicks);
    const votesSettled = Promise.race([
      Promise.all([...pendingVotesRef.current]),
      new Promise<void>((resolve) => later(resolve, TALLY_TIMEOUT_MS)),
    ]);
    const floor = new Promise<void>((resolve) => later(resolve, END_LOADER_MS));
    void Promise.all([votesSettled, floor]).then(() => {
      if (sess !== sessionRef.current || endedRef.current) return;
      pendingEndRef.current = null;
      setEndTallies(talliesRef.current);
      end(finalPicks);
      setPhase("score");
    });
  };

  const advance = (nextPicks: PickRecord[]) => {
    if (idx + 1 >= total) {
      startEnd(nextPicks);
      return;
    }
    setIdx(idx + 1);
    setPicked(null);
    startRef.current = Date.now();
  };

  const handlePick = (side: Side) => {
    if (picked || !matchup || ended) return;
    setPicked(side);
    const nextPicks: PickRecord[] = [...picks, { qid: matchup.qid, choice: side }];
    setPicks(nextPicks);
    if (idx + 1 >= total) armPendingEnd(nextPicks);
    const vote = castVote(matchup.qid, side, Date.now() - startRef.current);
    const pending = pendingVotesRef.current;
    pending.add(vote);
    void vote.finally(() => pending.delete(vote));
  };

  const handleNext = () => {
    if (!picked || ended) return;
    if (idx + 1 < total) focusCardRef.current = true;
    advance(picks);
  };

  // Skip: no vote request, no points, straight to the next matchup.
  const handleSkip = () => {
    if (picked || !matchup || ended) return;
    const nextPicks: PickRecord[] = [...picks, { qid: matchup.qid, choice: null }];
    setPicks(nextPicks);
    advance(nextPicks);
  };

  if (!matchup && !ended)
    return (
      <GameFrame>
        <GameFrame.Board>
          <p style={{ color: "var(--muted)" }}>No matchups available.</p>
        </GameFrame.Board>
      </GameFrame>
    );

  // Live score counts a vote once its tally lands (so it never shows 10 and then
  // drops to 5); at the end the frozen tallies decide, a still-pending one as majority.
  const shownTallies = endTallies ?? tallies;
  const score = endTallies
    ? totalScore(picks, endTallies)
    : totalScore(
        picks.filter((p) => p.choice === null || tallies[p.qid] !== undefined),
        tallies,
      );

  const last = idx + 1 >= total;
  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): per matchup,
  // with the crowd / against it / skipped from the frozen tallies, never a matchup or a split.
  const frozen = endTallies;
  const onShare = frozen && onClose
    ? () => share(roundsShareText({
        game: "who-would-win",
        marks: picks.map((p): RoundMark => {
          const pts = pointsFor(p.choice, frozen[p.qid]);
          return pts === WWW_POINTS_MAJORITY ? "hit" : pts === WWW_POINTS_MINORITY ? "near" : "miss";
        }),
        scoreLabel: `${score}/${WWW_MAX_POINTS}`,
      }))
    : undefined;
  // One row in every state: only `softDisabled` toggles, so it never moves (Rule 6.2).
  const actionsRow = (
    <div className="www-actions">
      <Button variant="secondary" size="md" className="www-skip" softDisabled={!!picked} onClick={handleSkip}>
        Skip
      </Button>
      <Button ref={nextRef} size="md" className="www-next" softDisabled={!picked} onClick={handleNext}>
        <SwapText reserveWidth={["Next matchup", "See results"]}>{last ? "See results" : "Next matchup"}</SwapText>
      </Button>
    </div>
  );

  // ===== End in place: one recap row per matchup is the final board =====
  const recapRow = (p: PickRecord): RoundRecapRow | null => {
    const m = gameInfo.find((g) => g.qid === p.qid);
    if (!m) return null;
    const base = { key: p.qid, question: `${m.a.label} vs ${m.b.label}` };
    if (p.choice === null) return { ...base, answer: "Skipped", points: 0, state: "neutral" };
    const [mine, theirs] = p.choice === "a" ? [m.a, m.b] : [m.b, m.a];
    const t = shownTallies[p.qid];
    // The last vote can still be in flight when the list appears; its points land with it.
    if (!t && !endTallies) return { ...base, answer: mine.label, note: "counting votes…", points: 0, state: "neutral" };
    const points = pointsFor(p.choice, t);
    if (!t || t === "error") return { ...base, answer: mine.label, note: "split unknown", points, state: "neutral" };
    return points === WWW_POINTS_MAJORITY
      ? { ...base, answer: mine.label, note: "with the crowd", points, state: "right" }
      : { ...base, answer: mine.label, note: `crowd took ${theirs.label}`, points, state: "neutral" };
  };

  const tally = matchup ? tallies[matchup.qid] : undefined;
  const hasSplit = !!tally && tally !== "error";
  const loading = !!picked && !tally;

  const splitOf = (side: Side) => {
    if (!hasSplit) return { pct: 0, votes: 0 };
    const pctA = tally.total > 0 ? Math.round((tally.a / tally.total) * 100) : 0;
    return {
      pct: side === "a" ? pctA : tally.total > 0 ? 100 - pctA : 0,
      votes: side === "a" ? tally.a : tally.b,
    };
  };

  const subs = gameInfo.flatMap((m) => [m.a.sub ?? "\u00a0", m.b.sub ?? "\u00a0"]);
  const sideCard = (side: Side) => {
    const info = side === "a" ? matchup!.a : matchup!.b;
    const isMine = picked === side;
    const { pct, votes } = splitOf(side);
    return (
      <motion.button
        ref={side === "a" ? cardARef : undefined}
        type="button"
        className={`www-card${isMine ? " is-mine" : ""}${picked && !isMine ? " is-other" : ""}`}
        onClick={() => handlePick(side)}
        aria-disabled={!!picked || undefined}
        aria-pressed={isMine}
        whileHover={!picked && !reduce ? { y: -2 } : undefined}
        whileTap={!picked && !reduce ? { scale: 0.96 } : undefined}
      >
        <span className="www-card-label font-display"><SwapText>{info.label}</SwapText></span>
        {/* The line count of the longest roster is held for the whole game, so a card never resizes (Rule 6.2). */}
        <span className="www-card-sub"><SwapText reserveWidth={subs}>{info.sub ?? "\u00a0"}</SwapText></span>
        {/* Reserved before the vote so the reveal never shifts layout (Rule 6.2).
            The picked card shows its loading / error line in the same space. */}
        <span className="www-split" aria-hidden={!hasSplit}>
          <AnimatePresence mode="wait" initial={false}>
          {hasSplit ? (
            <motion.span key="split" className="www-split-part" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <span className="www-bar-track" aria-hidden="true">
                <motion.span
                  className={`www-bar-fill${isMine ? " is-mine" : ""}`}
                  initial={{ width: reduce ? `${pct}%` : "0%" }}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                />
              </span>
              <span className="www-split-nums tnum">
                {pct}% · {votes} {votes === 1 ? "vote" : "votes"}
              </span>
            </motion.span>
          ) : isMine && loading ? (
            <motion.span key="loading" className="www-split-state" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <Spinner size={14} />
              Counting votes…
            </motion.span>
          ) : isMine && tally === "error" ? (
            <motion.span key="error" className="www-split-state" variants={fadeIn} initial="hidden" animate="visible" exit="exit">No split yet</motion.span>
          ) : null}
          </AnimatePresence>
        </span>
      </motion.button>
    );
  };

  // Screen-reader text for the split of the player's pick.
  let srNote = "";
  if (loading) srNote = "Counting votes";
  else if (picked && tally === "error") srNote = "Couldn't load the community split.";
  else if (picked && hasSplit) {
    const pts = pointsFor(picked, tally);
    const label = (picked === "a" ? matchup!.a : matchup!.b).label;
    srNote = `${splitOf(picked).pct}% picked ${label}. Plus ${pts} points${
      pts === WWW_POINTS_MINORITY ? ", against the crowd" : ""
    }.`;
  }

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>MATCHUP <SwapText className="tnum">{idx + 1}</SwapText><span className="tnum">/{total}</span></GameFrame.Label>}
        right={<GameFrame.Score value={score} />}
      />
      <ProgressBar value={ended ? total : idx + (picked ? 1 : 0)} max={total} label="Matchups played" />
      <GameFrame.Prompt title={<SwapText>{ended ? "How you voted" : "Who would win?"}</SwapText>} />

      <GameFrame.Board>
        <AnimatePresence mode="wait" initial={false} onExitComplete={() => setBoardGone(true)}>
          {ended ? (
            <RoundRecap key="recap" label="How you voted" limit={5} rows={picks.map(recapRow).filter((row) => row !== null)} />
          ) : (
            <motion.div key="arena" variants={fadeIn} exit="exit" className={`www-arena${picked ? " is-picked" : ""}`}>
              {sideCard("a")}
              <span className="www-vs font-display" aria-hidden="true">
                VS
              </span>
              {sideCard("b")}
            </motion.div>
          )}
        </AnimatePresence>
        {!ended && <span className="www-sr" aria-live="polite">{srNote}</span>}
      </GameFrame.Board>

      <GameFrame.Action>
        {/* Skip/Next → spinner → score (shared answers-shown end sequence) */}
        <EndSequence
          phase={phase === "input" || boardGone ? phase : "leaving"}
          input={actionsRow}
          score={<ScorePanel score={score} outOf={WWW_MAX_POINTS} onPlayAgain={onPlayAgain} onClose={onClose} onShare={onShare} shareLabel={shareLabel} />}
        />
      </GameFrame.Action>
    </GameFrame>
  );
}

export default WhoWouldWin;
