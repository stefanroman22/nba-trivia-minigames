import { Fragment, useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import EndSequence from "../components/EndSequence";
import RoundRecap from "../components/RoundRecap";
import ScorePanel from "../components/ScorePanel";
import SwapText from "../components/motion/SwapText";
import AutocompleteInput from "../components/AutoCompleteInput";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import ProgressBar from "../components/ui/ProgressBar";
import { Button, GameFrame } from "../components/ui";
import { fetchWholePool } from "../utils/pool";
import { matchAnswer } from "../utils/answerMatch";
import { acceptedAnswers, awardPrompt, awardQuestionId, idsHitWinner, promptReserve, winnersText } from "../utils/awardSeasons";
import { useNames } from "../hooks/useNames";
import { buildNameLookup } from "../utils/questions";
import { createGuessLogger } from "../utils/guessLog";
import { roundsShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { fadeIn } from "../motion/variants";
import type { MvpSeason, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import { useAnswersShown } from "../context/BoardHoldContext";

interface GuessMvpsProps {
  seasonsList: MvpSeason[];
  pointsPerCorrect: number;
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  onPlayAgain?: () => void;
  /** Passed by the solo shell only (online leaves it undefined): marks a solo run, which ends in place and whose
   *  decided result is flushed on unmount (Close game during the last reveal). */
  onClose?: () => void;
}

type Rounds = Extract<AnswerReview, { game: "guess-mvps" }>["rounds"];

// The reserved (hidden) twin carries the widest possible season: digits are proportional ("1971-72" is far
// narrower than "2008-09"), so with the real season the reserve itself could wrap to a different number of
// lines per round and the stage would follow it.
const RESERVE_SEASON = "0000-00";
/** A season ("1985-86") never wraps mid-token on a narrow phone, so the title keeps one line count in every
 *  round (Rule 6.2); the text itself is unchanged. */
const SEASON = /(\d{4}-\d{2})/;
const noBreakSeason = (text: string): ReactNode =>
  text.split(SEASON).map((part, i) =>
    i % 2 ? <span key={i} style={{ whiteSpace: "nowrap" }}>{part}</span> : <Fragment key={i}>{part}</Fragment>
  );

function GuessMvps({ seasonsList, pointsPerCorrect, onGameEnd, onPlayAgain, onClose, onScore }: GuessMvpsProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [guess, setGuess] = useState("");
  const [showAnswer, setShowAnswer] = useState(false);
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [score, setScore] = useState(0);
  useReportScore(score, onScore);
  // Solo only: every round as played, set once the last reveal is over. The recap then takes the board's place
  // (an online match moves on to its own screen).
  const [ended, setEnded] = useState<Rounds | null>(null);
  // Online: the last answer is in. The points take the answer row's place while the board stands.
  const [scored, setScored] = useState(false);
  // The last board has faded out: only then does the result come in, with the final board and in the same step.
  const [boardGone, setBoardGone] = useState(false);
  const { shareLabel, share } = useShareButton();
  const answersShown = useAnswersShown();
  const [allPlayers, setAllPlayers] = useState<string[]>([]);
  // Each round's guess and verdict, for the answer review handed back with the score.
  const picksRef = useRef<{ pick: string; correct: boolean }[]>([]);
  // Every answer, sent to the guess log on game end / unmount; the clock restarts each round.
  const [guessLog] = useState(() => createGuessLogger("guess-mvps"));
  const roundStartRef = useRef(Date.now());
  // A round is judged once: set by its first submit, cleared when the next round starts, so a second submit (a
  // double Enter) adds no points and schedules no second advance.
  const lockedRef = useRef(false);
  // The running total, so the last round's end call reads the score it was given exactly once.
  const scoreRef = useRef(0);
  // The reveal → next-round timers, cleared on unmount so a closed game never reports a result twice (an already
  // decided solo run is handed over once by flushPendingEnd instead).
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  // The decided result while the last round's reveal runs: leaving in that window (Close game) still hands
  // the points to the shell (flushPendingEnd, on unmount). Solo only.
  const pendingEndRef = useRef<(() => void) | null>(null);
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  const currentSeason = seasonsList[currentIndex];
  // The shared names list: a typed name -> every player it can mean (aliases, namesakes).
  const names = useNames();
  const lookup = useMemo(() => (names ? buildNameLookup(names) : null), [names]);

  useEffect(() => {
    roundStartRef.current = Date.now();
    lockedRef.current = false;
  }, [currentIndex]);
  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    flushPendingEnd();
    guessLog.flush();
  }, [guessLog]);

  // The ~5k names for the autocomplete: the shared cached pool, the same list Starting Five and Fan Favorites use.
  useEffect(() => {
    let cancelled = false;
    fetchWholePool("all-players")
      .then((res) => {
        if (!cancelled && res.success) setAllPlayers((res.data as unknown as string[]) || []);
      })
      .catch((err) => console.error("Failed to fetch players:", err));
    return () => { cancelled = true; };
  }, []);


  const playedRounds = (): Rounds => seasonsList.map((s, i) => ({
    season: s.season,
    award: s.award,
    mvp: winnersText(s),
    pick: picksRef.current[i]?.pick ?? null,
    correct: !!picksRef.current[i]?.correct,
  }));

  // The one end-call, from the timer (moveToNext) or from the unmount flush: the score and picks are final by
  // the time either runs, so both hand over the same result.
  const endNow = () => {
    onGameEnd?.(scoreRef.current, { inPlace: true, review: { game: "guess-mvps", rounds: playedRounds() } });
  };

  const handleGuessSubmit = (playerName : string) => {
  if (!playerName || typeof playerName !== "string" || playerName.trim() === "") {
    return; // don't run if no valid team
  }
  if (lockedRef.current) return; // this round is already judged
  lockedRef.current = true;

  // Any co-winner is right (Rookie of the Year 1971, 1995, 2000), by the shared names lookup (aliases such as
  // "Lew Alcindor", spaces, suffixes) or, before the names load or on an old row, by his exact name.
  const isCorrect =
    idsHitWinner(currentSeason, lookup?.resolveIds(playerName) ?? []) ||
    matchAnswer(playerName, acceptedAnswers(currentSeason)) >= 0;
  // One entry per round: a second submit during the reveal is not a new answer.
  if (!picksRef.current[currentIndex]) {
    guessLog.add({
      question_id: awardQuestionId(currentSeason),
      answer: playerName.trim(),
      correct: isCorrect,
      elapsed_ms: Date.now() - roundStartRef.current,
    });
    if (currentIndex === seasonsList.length - 1) guessLog.flush();
  }
  picksRef.current[currentIndex] = { pick: playerName.trim(), correct: isCorrect };

  if (isCorrect) {
    scoreRef.current += pointsPerCorrect;
    setScore(scoreRef.current);
  }
  // The last round decides the run: hold its end-call so Close game during the reveal still delivers it.
  // Solo only (the shell passes onClose; an online match does not): online, leaving must not submit a round
  // that is gone.
  if (currentIndex === seasonsList.length - 1) {
    pendingEndRef.current = onClose ? endNow : null;
    if (answersShown) {
      setScored(true);
      answersShown();
    }
  }

  if (isCorrect) {
    setShowPointsAnimation(true);
    later(() => {
      moveToNext();
    }, 1500);
  } else {
    setShowAnswer(true);
    later(() => {
      moveToNext();
    }, 1800);
  }
  };


  const moveToNext = () => {
    timersRef.current = [];
    if (answersShown && currentIndex === seasonsList.length - 1) return endNow(); // online the last board keeps its answer
    setShowPointsAnimation(false);
    setShowAnswer(false);
    setGuess("");

    if (currentIndex < seasonsList.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      pendingEndRef.current = null;
      if (onClose) setEnded(playedRounds());
      endNow();
    }
  };

  if (!currentSeason) return null;

  const revealed = showAnswer || showPointsAnimation;
  // The season stands in the question itself; only an old row, whose question has none, shows it above.
  const question = awardPrompt(currentSeason);
  const board = (
    <motion.div key="board" variants={fadeIn} exit="exit" style={{ width: "100%" }}>
      <GameFrame.Prompt
        eyebrow={question.includes(currentSeason.season) ? undefined : <SwapText className="tnum">{currentSeason.season}</SwapText>}
        title={<SwapText swapKey={question} reserveWidth={[noBreakSeason(promptReserve(currentSeason).replace(currentSeason.season, RESERVE_SEASON))]}>{noBreakSeason(question)}</SwapText>}
      />
    </motion.div>
  );

  const recap = ended && (
    <RoundRecap
      key="recap"
      label="Your rounds"
      rows={ended.map((r, i) => ({
        key: `${i}-${r.season}`,
        question: `${r.season} ${r.award ?? "MVP"}`,
        answer: r.mvp,
        note: r.correct ? undefined : `You said ${r.pick}`,
        points: r.correct ? pointsPerCorrect : 0,
        state: r.correct ? "right" : "wrong",
      }))}
    />
  );

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>ROUND <SwapText className="tnum">{currentIndex + 1}</SwapText><span className="tnum">/{seasonsList.length}</span></GameFrame.Label>}
        right={<GameFrame.Score value={score} />}
      />
      <ProgressBar value={currentIndex + (revealed || ended ? 1 : 0)} max={seasonsList.length} />

      <GameFrame.Board>
        <AnimatePresence mode="wait" initial={false} onExitComplete={() => setBoardGone(true)}>
          {recap ?? board}
        </AnimatePresence>
      </GameFrame.Board>

      {/* Keyed: the result is new content, not the answer row moved down by the longer final board. */}
      <GameFrame.Action key={boardGone ? "result" : "answer"}>
        <EndSequence
          phase={scored ? "score" : !ended ? "input" : boardGone ? "score" : "leaving"}
          input={
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder={PLACEHOLDER.winner}
                value={guess}
                setValue={setGuess}
                suggestions={allPlayers}
                maxResults={8}
                onSubmit={handleGuessSubmit}
                locked={revealed}
                right={revealed && !showAnswer}
              />

              <Button
                size="md"
                aria-label="Confirm guess"
                onClick={() => handleGuessSubmit(guess)}
                softDisabled={revealed || guess.trim() === ""}
              >
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          score={
            <ScorePanel
              score={score}
              outOf={pointsPerCorrect * seasonsList.length}
              onPlayAgain={onPlayAgain}
              onClose={onClose}
              onShare={ended ? () => share(roundsShareText({
                game: "guess-mvps",
                marks: ended.map((r) => (r.correct ? "hit" : "miss")),
              })) : undefined}
              shareLabel={shareLabel}
            />
          }
        />
      </GameFrame.Action>

      <SubmitGuessPopup
        show={revealed}
        text={showAnswer ? FEEDBACK.was(winnersText(currentSeason)) : FEEDBACK.correct(pointsPerCorrect)}
        color={showAnswer ? "var(--bad)" : ON_BOARD}
      />
    </GameFrame>
  );
}

export default GuessMvps;
