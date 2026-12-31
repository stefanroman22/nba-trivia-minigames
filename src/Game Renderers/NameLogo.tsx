import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import EndSequence from "../components/EndSequence";
import RoundRecap from "../components/RoundRecap";
import ScorePanel from "../components/ScorePanel";
import SwapText from "../components/motion/SwapText";
import AutocompleteInput from "../components/AutoCompleteInput";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import ProgressBar from "../components/ui/ProgressBar";
import { Button, GameFrame, Spinner } from "../components/ui";
import { BasketballCrest } from "../components/ui/TeamCrest";
import TeamNameGradient from "../components/ui/TeamNameGradient";
import { scrambledLogoUrl } from "../constants/teamLogos";
import { teamAnswerAliases } from "../constants/nbaTeams";
import { matchAnswer } from "../utils/answerMatch";
import { createGuessLogger } from "../utils/guessLog";
import { roundsShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { fadeIn } from "../motion/variants";
import type { NbaTeamLogo, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import "../styles/NameLogo.css";
import { useAnswersShown } from "../context/BoardHoldContext";

interface NameLogoProps {
  seriesList: NbaTeamLogo[];
  pointsPerCorrect: number;
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  allTeams: string[];
  onPlayAgain?: () => void;
  /** Passed by the solo shell only (online leaves it undefined): marks a solo run, which ends in place and whose
   *  decided result is flushed on unmount (Close game during the last reveal). */
  onClose?: () => void;
}

type Rounds = Extract<AnswerReview, { game: "name-logo" }>["rounds"];

const LOGO_SIZE = "clamp(92px, 18dvh, 140px)";
const LOGO_IMG: React.CSSProperties = { display: "block", width: "100%", height: "100%", objectFit: "contain" };
// Reveal: a pure cross-fade, the puzzle out and the team name in. Opacity only: the name sits in the
// same fixed slot (NameLogo.css .nl-name-layer), so nothing grows or shrinks.
const LOGO_SHOWN = { opacity: 1 };
const LOGO_HIDDEN = { opacity: 0 };
const LOGO_REVEAL = { duration: 0.6, ease: [0.4, 0, 0.2, 1] as const };

/** Characters on the longer line of the name's best two-line split: the font size is fitted to it. */
function longestLineChars(name: string): number {
  const words = name.replace(/\//g, "/ ").split(/\s+/).filter(Boolean);
  if (words.length < 2) return Math.max(1, name.length);
  let best = Infinity;
  for (let i = 1; i < words.length; i++) {
    best = Math.min(best, Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length));
  }
  return best;
}

function NameLogo({ seriesList, pointsPerCorrect, onGameEnd, allTeams, onPlayAgain, onClose, onScore }: NameLogoProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [guess, setGuess] = useState("");
  const [, setSuggestions] = useState([]);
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
  const [imgLoaded, setImgLoaded] = useState(false);
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();

  const currentTeam = seriesList[currentIndex];

  const [scrambleFailed, setScrambleFailed] = useState(false);
  // The team whose name is in the DOM: set on the answer, so the name is never on the page (find in
  // page, copy) before the guess, and cleared only once it has faded out (the next round's colours
  // never swap in while the old name is still showing).
  const [answered, setAnswered] = useState<{ name: string; id: number } | null>(null);

  // While guessing only the scrambled logo is shown; once the guess is in it cross-fades into the team
  // name, filled with the team's colours (never the real logo). Without a scrambled file (or when it
  // fails to load), a generic basketball badge is the puzzle: the game never loads a real NBA logo.
  const puzzleSrc = scrambleFailed ? null : scrambledLogoUrl(currentTeam?.team_id, currentTeam?.full_name);
  const revealed = showAnswer || showPointsAnimation;
  // Clear the name once it has faded out, unless the next guess is already in. Read through a ref:
  // framer-motion may call an exit callback from an earlier render.
  const revealedRef = useRef(revealed);
  useEffect(() => { revealedRef.current = revealed; }, [revealed]);
  const clearAnswered = () => { if (!revealedRef.current) setAnswered(null); };
  const answerName = answered?.name ?? "";
  const nameStyle = useMemo(() => ({
    "--nl-chars": longestLineChars(answerName), "--nl-slot": LOGO_SIZE,
  } as React.CSSProperties), [answerName]);

  // Retry the scrambled file each round, once the last answer has faded out: on the fallback crest
  // the name sits outside the per-round box, so switching back to the scrambled path earlier would
  // unmount it mid-fade.
  const retriedIdx = useRef(0);
  useEffect(() => {
    if (answered || retriedIdx.current === currentIndex) return;
    retriedIdx.current = currentIndex;
    setScrambleFailed(false);
  }, [currentIndex, answered]);
  // The loader tracks the puzzle <img> itself (keyed by src, so a new round or a fallback src mounts
  // a fresh one): it reads "loaded" the moment the element mounts. Resetting on currentIndex instead
  // would flip the spinner on while the previous logo is still fading out (AnimatePresence "wait").
  const onPuzzleImgRef = useCallback((el: HTMLImageElement | null) => {
    if (el) setImgLoaded(el.complete && el.naturalWidth > 0);
  }, []);

  // The round's one pending advance. While it is set the round is answered: a second submit is dropped.
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Each round's guess and verdict, for the answer review handed back with the score.
  const picksRef = useRef<{ pick: string; correct: boolean }[]>([]);
  // Every answer, sent to the guess log on game end / unmount; the clock restarts each round.
  const [guessLog] = useState(() => createGuessLogger("name-logo"));
  const roundStartRef = useRef(Date.now());
  // The decided result while the last round's reveal runs: leaving in that window (Close game) still hands
  // the points to the shell (flushPendingEnd, on unmount). Solo only.
  const pendingEndRef = useRef<(() => void) | null>(null);
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };
  useEffect(() => { roundStartRef.current = Date.now(); }, [currentIndex]);
  useEffect(() => () => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    flushPendingEnd();
    guessLog.flush();
  }, [guessLog]);

  const playedRounds = (): Rounds => seriesList.map((t, i) => ({
    team: t.full_name,
    teamId: t.team_id,
    pick: picksRef.current[i]?.pick ?? null,
    correct: !!picksRef.current[i]?.correct,
  }));

  // The one end-call, from the advance timer (moveToNext) or from the unmount flush, with the score the
  // last answer decided, so both hand over the same result.
  const endNow = (finalScore: number) => {
    onGameEnd?.(finalScore, { inPlace: true, review: { game: "name-logo", rounds: playedRounds() } });
  };

  const handleGuessSubmit = (teamName: string) => {
    if (!teamName || typeof teamName !== "string" || teamName.trim() === "") {
      return; // don't run if no valid team
    }
    if (advanceTimer.current) return; // this round is already answered

    // Nickname, unshared city, abbreviation and common short forms count too ("Lakers", "Sixers", "OKC").
    const fullName = currentTeam?.full_name || "";
    const isCorrect =
      matchAnswer(teamName, [{ answer: fullName, aliases: teamAnswerAliases(fullName) }]) === 0;
    picksRef.current[currentIndex] = { pick: teamName.trim(), correct: isCorrect };
    setAnswered({ name: currentTeam.full_name, id: currentTeam.team_id });
    guessLog.add({
      question_id: String(currentTeam.team_id),
      answer: teamName.trim(),
      correct: isCorrect,
      elapsed_ms: Date.now() - roundStartRef.current,
    });
    if (currentIndex === seriesList.length - 1) {
      guessLog.flush();
      // The last answer decides the run: hold its end-call so Close game during the reveal still delivers
      // it. Solo only (the shell passes onClose; an online match does not): online, leaving must not submit
      // a round that is gone.
      const finalScore = score + (isCorrect ? pointsPerCorrect : 0);
      pendingEndRef.current = onClose ? () => endNow(finalScore) : null;
      if (answersShown) {
        setScored(true);
        answersShown();
      }
    }

    if (isCorrect) {
      setScore((prev) => prev + pointsPerCorrect);
      setShowPointsAnimation(true);
      advanceTimer.current = setTimeout(() => {
        moveToNext(true);
      }, 1500);
    } else {
      setShowAnswer(true);
      advanceTimer.current = setTimeout(() => {
        moveToNext(false);
      }, 1800);
    }
  };


  const moveToNext = (wasCorrect: boolean) => {
    if (answersShown && currentIndex === seriesList.length - 1) return endNow(score + (wasCorrect ? pointsPerCorrect : 0)); // online the last board keeps its answer
    setShowPointsAnimation(false);
    setShowAnswer(false);
    setGuess("");
    setSuggestions([]);

    if (currentIndex < seriesList.length - 1) {
      advanceTimer.current = null;
      setCurrentIndex((prev) => prev + 1);
    } else {
      pendingEndRef.current = null;
      if (onClose) setEnded(playedRounds());
      endNow(score + (wasCorrect ? pointsPerCorrect : 0));
    }
  };

  if (!currentTeam) return null;

  // The answer: the team name as real text, in the team's colours, over the puzzle in the same slot.
  // Hidden (and out of the accessibility tree) until the guess is in.
  const nameLayer = (
    <motion.div
      className="nl-name-layer"
      aria-hidden={!revealed}
      initial={false}
      animate={revealed ? LOGO_SHOWN : LOGO_HIDDEN}
      transition={LOGO_REVEAL}
      onAnimationComplete={clearAnswered}
      style={nameStyle}
    >
      <p className="nl-name font-display">
        <TeamNameGradient name={answerName} teamId={answered?.id} surface="board" blank={!answered} />
      </p>
    </motion.div>
  );

  // Not keyed per round: prompt and logo box hold still, the logo image below swaps on its own key (team),
  // so only the changing crest fades.
  const board = (
    <motion.div key="board" variants={fadeIn} exit="exit" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 18 }}>
      <GameFrame.Prompt eyebrow="GUESS THE TEAM" title="Which franchise is this?" />

      {/* Logo: the scrambled mark is the puzzle; on reveal the team name cross-fades in over it */}
      <div className="nl-slot" style={{ position: "relative", display: "flex", justifyContent: "center", height: LOGO_SIZE, alignItems: "center" }}>
        {puzzleSrc ? (
          <>
            <AnimatePresence>
              {!imgLoaded && (
                <motion.div
                  key="logo-loader"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
                >
                  <Spinner size={24} />
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence mode="wait" onExitComplete={clearAnswered}>
              <motion.div
                key={currentTeam?.full_name}
                initial={reduce ? false : { opacity: 0 }}
                animate={{ opacity: imgLoaded ? 1 : 0 }}
                exit={reduce ? undefined : { opacity: 0 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                style={{ position: "relative", width: LOGO_SIZE, height: LOGO_SIZE }}
              >
                <motion.img
                  key={puzzleSrc}
                  src={puzzleSrc}
                  alt="Scrambled team logo"
                  ref={onPuzzleImgRef}
                  onLoad={() => setImgLoaded(true)}
                  onError={() => setScrambleFailed(true)}
                  initial={false}
                  animate={revealed ? LOGO_HIDDEN : LOGO_SHOWN}
                  transition={LOGO_REVEAL}
                  style={LOGO_IMG}
                />
                {nameLayer}
              </motion.div>
            </AnimatePresence>
          </>
        ) : (
          <>
            <motion.div initial={false} animate={revealed ? LOGO_HIDDEN : LOGO_SHOWN} transition={LOGO_REVEAL} style={{ display: "flex" }}>
              <BasketballCrest label="NBA Team" size={120} />
            </motion.div>
            {nameLayer}
          </>
        )}
      </div>
    </motion.div>
  );

  const recap = ended && (
    <RoundRecap
      key="recap"
      label="Your rounds"
      rows={ended.map((r, i) => ({
        key: `${i}-${r.teamId}`,
        answer: r.team,
        note: r.correct ? undefined : `You said ${r.pick}`,
        points: r.correct ? pointsPerCorrect : 0,
        state: r.correct ? "right" : "wrong",
      }))}
    />
  );

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>ROUND <SwapText className="tnum">{currentIndex + 1}</SwapText><span className="tnum">/{seriesList.length}</span></GameFrame.Label>}
        right={<GameFrame.Score value={score} />}
      />
      <ProgressBar value={currentIndex + (revealed || ended ? 1 : 0)} max={seriesList.length} />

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
                placeholder={PLACEHOLDER.team}
                value={guess}
                setValue={setGuess}
                suggestions={allTeams}
                onSubmit={handleGuessSubmit}
                locked={revealed}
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
              outOf={pointsPerCorrect * seriesList.length}
              onPlayAgain={onPlayAgain}
              onClose={onClose}
              onShare={ended ? () => share(roundsShareText({
                game: "name-logo",
                marks: ended.map((r) => (r.correct ? "hit" : "miss")),
              })) : undefined}
              shareLabel={shareLabel}
            />
          }
        />
      </GameFrame.Action>

      <SubmitGuessPopup
        show={revealed}
        text={showAnswer ? FEEDBACK.wasThe(currentTeam.full_name) : FEEDBACK.correct(pointsPerCorrect)}
        color={showAnswer ? "var(--bad)" : ON_BOARD}
      />
    </GameFrame>
  );
}

export default NameLogo;
