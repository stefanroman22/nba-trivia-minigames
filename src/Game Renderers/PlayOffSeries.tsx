import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import ProgressBar from "../components/ui/ProgressBar";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import TeamBadge from "../components/ui/TeamBadge";
import EndSequence from "../components/EndSequence";
import RoundRecap from "../components/RoundRecap";
import ScorePanel from "../components/ScorePanel";
import SwapText from "../components/motion/SwapText";
import { GameFrame } from "../components/ui";
import "../styles/PlayOffSeries.css";
import { createGuessLogger } from "../utils/guessLog";
import { SERIES_POINTS } from "../utils/gameScoring";
import { seriesDifficulty } from "../utils/seriesDifficulty";
import { friendRoundQuery } from "../utils/friendRound";
import { roundsShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import { FEEDBACK } from "../constants/messages";
import { fadeIn, fadeInUp, reducedFade } from "../motion/variants";
import type { PlayoffSeries, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import { useAnswersShown } from "../context/BoardHoldContext";

/** What a right pick of this series pays: its own level decides, so an online round can mix them. */
const pointsOf = (s: PlayoffSeries) => SERIES_POINTS[seriesDifficulty(s)];

interface PlayOffSeriesProps {
  seriesList: PlayoffSeries[];
  buttonTeamStyle: CSSProperties;
  getContrastColor: (hex: string) => string;
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  onPlayAgain?: () => void;
  /** Passed by the solo shell only (online leaves it undefined): marks a solo run, which ends in place and whose
   *  decided result is flushed on unmount (Close game during the last reveal). */
  onClose?: () => void;
  /** The board was dealt before anyone asked for it (home page): called on its first pick, whose time isn't logged. */
  onFirstPick?: () => void;
  /** A kept round (home page): the answers already given, which stay locked, and every answer from there on. */
  picks?: string[];
  onPicks?: (picks: string[]) => void;
  /** A friend's shared round: how many of these series the friend got right. */
  friendHits?: number;
  /** Online: the level of the match (LevelTag). */
  levelTag?: ReactNode;
}

type Rounds = Extract<AnswerReview, { game: "series-winner" }>["rounds"];

function PlayOffSeries({
  seriesList,
  onGameEnd,
  onPlayAgain,
  onClose,
  onFirstPick,
  picks = [],
  onPicks,
  friendHits,
  levelTag,
  onScore,
}: PlayOffSeriesProps) {
  const [currentIndex, setCurrentIndex] = useState(picks.length);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [showWinner, setShowWinner] = useState(false);
  const [score, setScore] = useState(() => seriesList.reduce((sum, s, i) => sum + (picks[i] === s.winner ? pointsOf(s) : 0), 0));
  useReportScore(score, onScore);
  // Solo only: every round as played, set once the last reveal is over. The recap then takes the board's place
  // (an online match moves on to its own screen).
  const [ended, setEnded] = useState<Rounds | null>(null);
  // The round's cards have faded out: only then does the result come in, so it never rides on the board's swap.
  const [boardGone, setBoardGone] = useState(false);
  const { shareLabel, share } = useShareButton();
  const currentSeries = seriesList[currentIndex];
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Each round's pick, for the answer review handed back with the score.
  const picksRef = useRef<string[]>([...picks]);
  // Every answer, sent to the guess log on game end / unmount; the clock restarts each round.
  const [guessLog] = useState(() => createGuessLogger("series-winner"));
  const roundStartRef = useRef(Date.now());

  useEffect(() => { roundStartRef.current = Date.now(); }, [currentIndex]);

  // The decided result while the last round's reveal runs: leaving in that window (Close game) still hands
  // the points to the shell (flushPendingEnd, on unmount). Solo only.
  const pendingEndRef = useRef<(() => void) | null>(null);
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    flushPendingEnd();
    guessLog.flush();
  }, [guessLog]);

  const playedRounds = (): Rounds => seriesList.map((s, i) => ({
    matchId: s.match_id,
    label: `${s.round} · ${s.season}`,
    teams: [
      { name: s.team_a, abbr: s.team_a_abbreviation ?? null, wins: s.team_a_wins },
      { name: s.team_b, abbr: s.team_b_abbreviation ?? null, wins: s.team_b_wins },
    ],
    winner: s.winner,
    pick: picksRef.current[i] ?? null,
  }));

  // The one end-call, from the advance timer or from the unmount flush, with the score the last pick
  // decided, so both hand over the same result.
  const endNow = (finalScore: number) => {
    onGameEnd?.(finalScore, { inPlace: true, review: { game: "series-winner", rounds: playedRounds() } });
  };

  const handlePickWinner = (picked: string) => {
    if (showWinner) return;
    onFirstPick?.();
    setSelectedTeam(picked);
    setShowWinner(true);
    picksRef.current[currentIndex] = picked;
    onPicks?.([...picksRef.current]);

    const isCorrect = picked === currentSeries.winner;
    const points = pointsOf(currentSeries);
    guessLog.add({
      question_id: currentSeries.match_id,
      answer: picked,
      correct: isCorrect,
      elapsed_ms: onFirstPick ? undefined : Date.now() - roundStartRef.current,
    });
    if (currentIndex === seriesList.length - 1) guessLog.flush();
    if (isCorrect) {
      setScore((prev) => prev + points);
    }
    const finalScore = score + (isCorrect ? points : 0);
    // The last pick decides the run: hold its end-call so Close game during the reveal still delivers it.
    // Solo only (the shell passes onClose; an online match does not): online, leaving must not submit a
    // round that is gone.
    if (currentIndex === seriesList.length - 1) {
      pendingEndRef.current = onClose ? () => endNow(finalScore) : null;
      answersShown?.(finalScore);
    }

    timeoutRef.current = setTimeout(() => {
      // Online the last board keeps its answer: it stands until the result comes.
      if (answersShown && currentIndex === seriesList.length - 1) return endNow(finalScore);
      setShowWinner(false);
      setSelectedTeam(null);
      if (currentIndex < seriesList.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else {
        pendingEndRef.current = null;
        if (onClose) setEnded(playedRounds());
        endNow(finalScore);
      }
    }, 1800);
  };

  if (!currentSeries) return null;

  // An online round mixes levels: say what each series pays before the pick. Solo it is one level all game.
  const mixed = new Set(seriesList.map(pointsOf)).size > 1;

  const teams = [
    { name: currentSeries.team_a, abbr: currentSeries.team_a_abbreviation, wins: currentSeries.team_a_wins },
    { name: currentSeries.team_b, abbr: currentSeries.team_b_abbreviation, wins: currentSeries.team_b_wins },
  ];

  const pickStyle = (teamName: string): CSSProperties => {
    const isWinner = teamName === currentSeries.winner;
    const isPicked = selectedTeam === teamName;
    let border = "var(--line2)";
    let background = "var(--surface2)";
    if (showWinner) {
      if (isWinner) { border = "var(--good)"; background = "var(--good-soft)"; }
      else if (isPicked) { border = "var(--bad)"; background = "var(--bad-soft)"; }
    }
    return {
      borderColor: border, background, cursor: showWinner ? "default" : "pointer",
      opacity: showWinner && !isWinner && !isPicked ? 0.55 : 1,
    };
  };

  const feedback = !showWinner
    ? null
    : selectedTeam === currentSeries.winner
      ? { text: FEEDBACK.correct(pointsOf(currentSeries)), color: "var(--good)" }
      : { text: FEEDBACK.wasThe(currentSeries.winner), color: "var(--bad)" };

  const board = (
    <motion.div key="board" variants={fadeIn} exit="exit" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 18 }}>
      <GameFrame.Prompt
        eyebrow={<SwapText>{`${currentSeries.round} · ${currentSeries.season}${mixed ? ` · ${pointsOf(currentSeries)} pts` : ""}`}</SwapText>}
        title="Who won the series?"
      />

      <div className="pos-cards">
        {teams.map((t, i) => (
          <div key={i} style={{ display: "contents" }}>
            {i === 1 && <span className="font-display pos-vs">VS</span>}
            {/* aria-disabled, not disabled: disabling the focused button would drop keyboard
                focus to the page after every pick. handlePickWinner ignores clicks while locked. */}
            <motion.button
              type="button"
              className="pos-pick"
              onClick={() => handlePickWinner(t.name)}
              aria-disabled={showWinner || undefined}
              whileHover={!reduce && !showWinner ? { y: -2 } : undefined}
              whileTap={!reduce && !showWinner ? { scale: 0.96 } : undefined}
              style={pickStyle(t.name)}
            >
              {/* The 54px tile stays mounted; its fill and ring glide (0.25 s) and only the
                  abbreviation inside cross-fades, opacity only, when the team changes (Rule 5.1). */}
              <span style={{
                width: 54, height: 54, borderRadius: 14, display: "flex", flex: "none",
                boxShadow: "0 6px 16px -6px rgba(0,0,0,.5)", overflow: "hidden",
              }}>
                <TeamBadge name={t.name} abbr={t.abbr} size={54} shape="tile" surface="card" decorative />
              </span>
              <span className="font-display pos-team-name">
                <SwapText>{t.name}</SwapText>
              </span>
              {/* always rendered so the reveal cannot resize the card (Rule 6.2);
                  a non-breaking space reserves the exact line box without spoiling the winner */}
              <span aria-hidden={!showWinner} className="tnum" style={{ marginTop: "auto", paddingTop: 6, fontSize: 12, fontWeight: 700, color: t.name === currentSeries.winner ? "var(--good)" : "var(--muted)" }}>
                <SwapText swapKey={showWinner ? "wins" : "blank"}>{showWinner ? `${t.wins} ${t.wins === 1 ? "win" : "wins"}` : " "}</SwapText>
              </span>
            </motion.button>
          </div>
        ))}
      </div>
    </motion.div>
  );

  // The final board: the winner, whom it beat and the result; a wrong pick is always the beaten team.
  const recap = ended && (
    <RoundRecap
      key="recap"
      label="Your rounds"
      rows={ended.map((r, i) => {
        const right = r.pick === r.winner;
        const [won, lost] = r.teams[0].name === r.winner ? r.teams : [r.teams[1], r.teams[0]];
        return {
          key: r.matchId,
          question: r.label,
          answer: r.winner,
          note: <>beat {lost.name}{right ? "" : " (your pick)"} <span className="tnum" style={{ whiteSpace: "nowrap" }}>{won.wins}-{lost.wins}</span></>,
          points: right ? pointsOf(seriesList[i]) : 0,
          state: right ? "right" as const : "wrong" as const,
        };
      })}
    />
  );

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>ROUND <SwapText className="tnum">{currentIndex + 1}</SwapText><span className="tnum">/{seriesList.length}</span></GameFrame.Label>}
        center={levelTag}
        right={<GameFrame.Score value={score} />}
      />
      <ProgressBar value={currentIndex + (showWinner || ended ? 1 : 0)} max={seriesList.length} />

      {/* The frame never re-mounts between rounds: only the pieces whose content
          changes (eyebrow, team names, crests) fade, so the title and cards hold still. */}
      <GameFrame.Board>
        <AnimatePresence mode="wait" initial={false} onExitComplete={() => setBoardGone(true)}>
          {recap ?? board}
        </AnimatePresence>
      </GameFrame.Board>

      {/* No input row: the slot renders nothing while playing, so this game stays aligned with
          the other no-input games (see GameFrame.Action's doc comment). */}
      <GameFrame.Action>
        {ended && boardGone && (
          <motion.div style={{ width: "100%" }} variants={reduce ? reducedFade : fadeInUp} initial="hidden" animate="visible">
            <EndSequence
              phase="score"
              input={null}
              score={
                <ScorePanel
                  score={score}
                  outOf={seriesList.reduce((sum, s) => sum + pointsOf(s), 0)}
                  friendScore={friendHits == null ? undefined : friendHits * pointsOf(seriesList[0])}
                  onPlayAgain={onPlayAgain}
                  onClose={onClose}
                  onShare={() => share(roundsShareText({
                    game: "series-winner",
                    marks: ended.map((r) => (r.pick === r.winner ? "hit" : "miss")),
                    round: friendRoundQuery({
                      ids: ended.map((r) => r.matchId),
                      hits: ended.filter((r) => r.pick === r.winner).length,
                    }),
                  }))}
                  shareLabel={shareLabel}
                />
              }
            />
          </motion.div>
        )}
      </GameFrame.Action>

      <SubmitGuessPopup
        show={!!feedback}
        text={feedback?.text ?? ""}
        color={feedback?.color ?? "var(--good)"}
      />
    </GameFrame>
  );
}

export default PlayOffSeries;
