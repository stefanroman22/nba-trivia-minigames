import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "framer-motion";
import SwapText from "../components/motion/SwapText";
import { fadeIn } from "../motion/variants";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import AutoCompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import ScorePanel from "../components/ScorePanel";
import { Button, GameFrame, Spinner } from "../components/ui";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { apiFetch } from "../utils/Api";
import { fetchWholePool } from "../utils/pool";
import { matchAnswer, normalizeAnswer } from "../utils/answerMatch";
import { formerNbaTeams, nbaTeams } from "../constants/nbaTeams";
import { nbaCoaches } from "../constants/nbaCoaches";
import { nbaSeasons } from "../utils/seasons";
import { FAN_FAVORITES_MAX, fanFavoritesScore } from "../utils/gameScoring";
import { twoLineEm } from "../utils/nameFit";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { boardShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import type { FanFavoritesQuestion, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import "../styles/FanFavorites.css";
import { useAnswersShown } from "../context/BoardHoldContext";

interface FanFavoritesProps {
  gameInfo: FanFavoritesQuestion[];
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  onPlayAgain?: () => void;
  onClose?: () => void;
}

interface GuessEntry {
  question_id: string;
  answer: string;
  correct: boolean;
  elapsed_ms: number;
}

/** Team boards may name a former franchise (ff-024 "New Orleans Hornets"), so their list carries those too. */
const TEAM_SUGGESTIONS = [...nbaTeams, ...formerNbaTeams];

/** From this many answers on, the board packs tighter and takes a third column where there is room (FanFavorites.css). */
const LONG_BOARD = 11;

/** "2025-03-14" read as a calendar day: the date-only string parses as UTC midnight, so it is formatted in UTC
 *  too, or every timezone west of UTC shows the day before. */
const surveyDateLabel = (date: string) =>
  new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function FanFavorites({ gameInfo, onGameEnd, onPlayAgain, onClose, onScore }: FanFavoritesProps) {
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [lostReveal, setLostReveal] = useState<Record<number, boolean>>({});
  const [numberLifes, setNumberLifes] = useState(3);
  const [guess, setGuess] = useState("");
  const [finished, setFinished] = useState(false);
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const [popKey, setPopKey] = useState(0);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // End-state: the board stays in view; the bottom slot fades submission → loader
  // → score (win and loss both play this in-place sequence — see EndSequence).
  const [endState, setEndState] = useState<{ score: number } | null>(null);
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  // Full ~5k NBA player names, loaded on demand for player-category boards.
  const [playerPool, setPlayerPool] = useState<string[]>([]);
  const wrongTriesRef = useRef<Set<string>>(new Set());
  const guessLogRef = useRef<GuessEntry[]>([]);
  const startRef = useRef(Date.now());
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // The decided result while the end beat runs (loader, reveal stagger): leaving in that window
  // (Close game) still hands the points to the shell (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const { shareLabel, share } = useShareButton();

  const question = gameInfo && gameInfo.length > 0 ? gameInfo[0] : null;
  useReportScore(fanFavoritesScore(Object.values(revealed).filter(Boolean).length, question?.answers.length ?? 0), onScore);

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
  };
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  // Fresh state whenever a new survey loads (e.g. play-again).
  useEffect(() => {
    clearTimers();
    pendingEndRef.current = null;
    setRevealed({});
    setLostReveal({});
    setNumberLifes(3);
    setGuess("");
    setFinished(false);
    setShowPointsAnimation(false);
    setEndState(null);
    setBottomPhase("input");
    wrongTriesRef.current = new Set();
    guessLogRef.current = [];
    startRef.current = Date.now();
  }, [gameInfo]);

  // Player-category boards autocomplete from the full ~5k NBA player list;
  // other categories use small in-app lists (see `suggestions`).
  useEffect(() => {
    if (question?.category !== "player") return;
    let cancelled = false;
    fetchWholePool("all-players")
      .then((res) => {
        if (!cancelled && res.success) setPlayerPool((res.data as string[]) || []);
      })
      .catch(() => { /* falls back to free-text until/if it loads */ });
    return () => { cancelled = true; };
  }, [question?.category]);

  // Unmount: cancel pending reveals/end-calls, deliver a result already decided (Close game
  // during the end beat) and flush any un-sent guesses (abandoned sessions still feed the
  // flywheel; no-op when already flushed).
  useEffect(() => {
    return () => {
      clearTimers();
      flushPendingEnd();
      sendGuessLog();
    };
  }, []);

  // Category-aware autocomplete pool, the same list for every board of a category: never this board's
  // own answers, which would point at them (a name that only shows up on its own board is an answer). A board
  // answer missing from its list is added to the list (nbaCoaches, formerNbaTeams), so it stays findable.
  // Unknown category — or the player pool still loading — falls back to
  // free-text (empty list => AutoCompleteInput shows no dropdown).
  const suggestions = useMemo(() => {
    if (!question) return [];
    if (question.category === "player") return playerPool;
    if (question.category === "team") return TEAM_SUGGESTIONS;
    if (question.category === "coach") return nbaCoaches;
    if (question.category === "season") return nbaSeasons;
    return [];
  }, [question, playerPool]);

  /** The answer review handed back with the score: the whole board, hits marked. */
  const reviewOf = (hits: Record<number, boolean>): AnswerReview | undefined =>
    question
      ? {
          game: "fan-favorites",
          qid: question.qid,
          prompt: question.prompt,
          asked: `On ${question.survey_date ? surveyDateLabel(question.survey_date) : "survey day"}, we asked 100 NBA fans to name…`,
          answers: question.answers.map((a, i) => ({ answer: a.answer, count: a.count, hit: !!hits[i] })),
        }
      : undefined;

  const flashPopup = (text: string, color: string) => {
    setPopUpInfo({ Text: text, Color: color });
    setPopKey((k) => k + 1);
    setShowPointsAnimation(true);
    // One hide timer: a newer message restarts its 1.5 s instead of being hidden by the older timer.
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = setTimeout(() => setShowPointsAnimation(false), 1500);
  };

  // Fire-and-forget guess log (the data flywheel). apiFetch adds the JWT only
  // when one exists, so guests log anonymously and it never blocks the game.
  const sendGuessLog = () => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return;
    apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
      method: "POST",
      body: JSON.stringify({ game: "fan-favorites", entries }),
      // keepalive lets the request outlive the page when the flush runs on unmount/navigation.
      keepalive: true,
    }).catch(() => { /* analytics only */ });
  };

  const handleGuessSubmit = () => {
    if (!question?.answers?.length || finished) return;
    const raw = guess;
    setGuess("");
    const normalized = normalizeAnswer(raw);
    if (!normalized) return;

    const idx = matchAnswer(raw, question.answers);
    const elapsedMs = Date.now() - startRef.current;

    if (idx >= 0) {
      // Guessing an already-revealed answer costs nothing.
      if (revealed[idx]) {
        flashPopup(FEEDBACK.alreadyFound, "var(--muted)");
        return;
      }
      const hit = question.answers[idx];
      guessLogRef.current.push({ question_id: question.qid, answer: hit.answer, correct: true, elapsed_ms: elapsedMs });
      const nextRevealed = { ...revealed, [idx]: true };
      setRevealed(nextRevealed);
      // No "+N": a find is worth its share of the board (200 / 7 is no whole number). The slot shows the fan count.
      flashPopup(FEEDBACK.fansSaid(hit.count), ON_BOARD);

      if (Object.keys(nextRevealed).length === question.answers.length) {
        setFinished(true);
        sendGuessLog();
        // Win → in-place: submission fades out, a loader shows, then the score
        // + Play again fade in (same sequence as the loss). Online the score comes at once.
        if (answersShown) {
          setEndState({ score: FAN_FAVORITES_MAX });
          setBottomPhase("score");
          answersShown();
        } else setBottomPhase("loader");
        const end = () => onGameEnd?.(FAN_FAVORITES_MAX, { inPlace: true, review: reviewOf(nextRevealed) });
        // Solo only (the shell passes onClose; an online match does not): online, leaving
        // the match or the host's restart must not submit a round that is gone.
        pendingEndRef.current = onClose ? end : null;
        later(() => {
          pendingEndRef.current = null;
          end();
          setEndState({ score: FAN_FAVORITES_MAX });
          setBottomPhase("score");
        }, 700);
      }
      return;
    }

    // Right, but left off the board (it shows only the most popular answers): no heart lost. Logged as the
    // right answer it is, so an answer players keep naming can earn its place on the board.
    const left = matchAnswer(raw, question.also ?? []);
    if (left >= 0) {
      const { answer } = question.also![left];
      if (!wrongTriesRef.current.has(normalizeAnswer(answer))) {
        wrongTriesRef.current.add(normalizeAnswer(answer));
        guessLogRef.current.push({ question_id: question.qid, answer, correct: true, elapsed_ms: elapsedMs });
      }
      flashPopup(FEEDBACK.notATopAnswer, "var(--muted)");
      return;
    }

    // Not on the board — repeating the same wrong guess never costs twice.
    if (wrongTriesRef.current.has(normalized)) {
      flashPopup(FEEDBACK.alreadyTried, "var(--muted)");
      return;
    }
    wrongTriesRef.current.add(normalized);
    guessLogRef.current.push({ question_id: question.qid, answer: normalized, correct: false, elapsed_ms: elapsedMs });

    const newLifes = numberLifes - 1;
    setNumberLifes(newLifes);

    if (newLifes <= 0) {
      setFinished(true);
      sendGuessLog();
      const found = Object.keys(revealed).length;
      const total = question.answers.length;
      const finalScore = fanFavoritesScore(found, total);
      flashPopup(FEEDBACK.notOnBoard, "var(--bad)");

      // Submission fades to a loader the moment the answers begin revealing…
      setBottomPhase("loader");
      const toReveal = question.answers.map((_, i) => i).filter((i) => !revealed[i]);
      toReveal.forEach((slot, i) => {
        later(() => setLostReveal((prev) => ({ ...prev, [slot]: true })), 260 + i * 260);
      });
      // …then the score + Play again fade in once they've all shown (online with the last one).
      if (answersShown) later(() => {
        setEndState({ score: finalScore });
        setBottomPhase("score");
        answersShown();
      }, toReveal.length * 260);
      const end = () => onGameEnd?.(finalScore, { inPlace: true, review: reviewOf(revealed) });
      // Solo only, as in the win path above.
      pendingEndRef.current = onClose ? end : null;
      later(() => {
        pendingEndRef.current = null;
        end();
        setEndState({ score: finalScore });
        setBottomPhase("score");
      }, 260 + toReveal.length * 260 + 380);
    } else {
      flashPopup(FEEDBACK.notOnBoard, "var(--bad)");
    }
  };

  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): which board
  // answers the player found (a lost-reveal is a miss), never an answer.
  const onShare = endState && onClose && question
    ? () => share(boardShareText({ game: "fan-favorites", found: question.answers.map((_, i) => !!revealed[i]) }))
    : undefined;

  if (!question) return <Spinner label="Loading survey…" />;
  if (!question.answers || question.answers.length === 0)
    return <p style={{ color: "var(--muted)" }}>No survey data available.</p>;

  const surveyLabel = question.survey_date ? surveyDateLabel(question.survey_date) : "survey day";
  const found = Object.keys(revealed).length;

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>FOUND <SwapText className="tnum">{found}</SwapText><span className="tnum">/{question.answers.length}</span></GameFrame.Label>}
        center={<GameFrame.Lives left={numberLifes} />}
        right={<GameFrame.Score value={fanFavoritesScore(found, question.answers.length)} />}
      />

      <GameFrame.Prompt
        eyebrow={`On ${surveyLabel}, we asked 100 NBA fans to name…`}
        title={question.prompt}
      />

      <GameFrame.Board>
      {/* Survey board — ranked slots, 1 = most popular */}
      {/* --em: the longest answer's width; it sets one text size for the whole board (FanFavorites.css). */}
      <div
        className={`ff-board${question.answers.length >= LONG_BOARD ? " is-long" : ""}`}
        style={{ "--em": Math.max(...question.answers.map((a) => twoLineEm(a.answer))) } as CSSProperties}
      >
        {question.answers.map((a, i) => {
          const hit = !!revealed[i];
          const missed = !hit && !!lostReveal[i];
          const shown = hit || missed;
          return (
            <motion.div
              key={i}
              className={`ff-slot${hit ? " is-hit" : missed ? " is-missed" : ""}`}
              animate={reduce ? undefined : { scale: shown ? [1, 1.07, 1] : 1 }}
              transition={{ duration: 0.35 }}
            >
              <span className="ff-rank tnum">{i + 1}</span>
              {shown ? (
                <>
                  <motion.span className="ff-answer" variants={fadeIn} initial="hidden" animate="visible"><span className="ff-answer-text">{a.answer}</span></motion.span>
                  <motion.span className="ff-count tnum" variants={fadeIn} initial="hidden" animate="visible">{a.count}</motion.span>
                </>
              ) : (
                <span className="ff-blank" aria-hidden="true" />
              )}
            </motion.div>
          );
        })}
      </div>
      </GameFrame.Board>

      <GameFrame.Action>
      {/* Submission → loader → score, cross-faded (shared answers-shown pattern) */}
      <EndSequence
        phase={bottomPhase}
        input={
          <GameFrame.InputRow>
            <AutoCompleteInput
              value={guess}
              setValue={setGuess}
              suggestions={suggestions}
              maxResults={8}
              onSubmit={() => handleGuessSubmit()}
              placeholder={PLACEHOLDER.answer}
              locked={finished}
            />
            <Button
              size="md"
              aria-label="Confirm guess"
              onClick={handleGuessSubmit}
              softDisabled={finished || guess.trim() === ""}
            >
              Confirm
            </Button>
          </GameFrame.InputRow>
        }
        score={
          <ScorePanel
            score={endState?.score ?? 0}
            outOf={FAN_FAVORITES_MAX}
            onPlayAgain={onPlayAgain}
            onClose={onClose}
            onShare={onShare}
            shareLabel={shareLabel}
          />
        }
      />
      </GameFrame.Action>

      <SubmitGuessPopup show={showPointsAnimation} text={popUpInfo.Text} color={popUpInfo.Color} popKey={popKey} />
    </GameFrame>
  );
}

export default FanFavorites;
