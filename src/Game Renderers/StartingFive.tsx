import { useState, useEffect, useMemo, useRef, type CSSProperties } from "react";
import { motion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import ScorePanel from "../components/ScorePanel";
import { Button, GameFrame, Spinner } from "../components/ui";
import TeamBadge from "../components/ui/TeamBadge";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import { preloadPhotosByName, usePersonIdByName } from "../utils/playerPhotos";
import { fetchWholePool } from "../utils/pool";
import { judgeGuess, lineupSlots } from "../utils/startingFive";
import { nameKey } from "../utils/answerMatch";
import { twoLineEm } from "../utils/nameFit";
import { createGuessLogger } from "../utils/guessLog";
import { boardShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { fadeInUp, reducedFade } from "../motion/variants";
import SwapText from "../components/motion/SwapText";
import type { StartingFiveGame, StartingFivePlayer, OnGameEnd, OnScore } from "../types/types";
import { useReportScore } from "../hooks/useReportScore";
import type { AnswerReview } from "../types/review";
import "../styles/StartingFive.css";
import { useAnswersShown } from "../context/BoardHoldContext";

interface StartingFiveProps {
  gameInfo: StartingFiveGame[];
  pointsPerCorrect: number;
  onGameEnd: OnGameEnd;
  onScore?: OnScore;
  onPlayAgain?: () => void;
  /** Closes the game and returns to the idle screen (Rule 7.3). */
  onClose?: () => void;
}

// Cards run left → right in this order (also the game-over reveal order).
const SLOTS = [
  { key: "PG", label: "Point Guard" },
  { key: "SG", label: "Shooting Guard" },
  { key: "SF", label: "Small Forward" },
  { key: "PF", label: "Power Forward" },
  { key: "C", label: "Center" },
];

/** Front of the card: a shaded, unknown player silhouette with a question mark. */
function UnknownFigure() {
  return (
    <div className="s5-unknown">
      <svg viewBox="0 0 64 72" className="s5-unknown-fig" aria-hidden="true">
        <circle cx="32" cy="26" r="13" />
        <path d="M8 72 C8 54 22 47 32 47 C42 47 56 54 56 72 Z" />
      </svg>
      <span className="s5-unknown-q font-display" aria-hidden="true">?</span>
    </div>
  );
}

/** Back of the card: the player's real photo (the data has names only, so it is looked
 *  up by name), app-toned; the shared silhouette when there is none. */
export function RevealedFace({ name }: { name: string }) {
  const personId = usePersonIdByName(name);
  return (
    <>
      <PlayerPhoto personId={personId} alt={name} className="s5-photo" fallbackClassName="s5-revealed-fallback" />
      <div className="s5-photo-overlay" />
    </>
  );
}

function StartingFive({ gameInfo, pointsPerCorrect, onGameEnd, onPlayAgain, onClose, onScore }: StartingFiveProps) {
  const [guess, setGuess] = useState("");
  const [correctGuesses, setCorrectGuesses] = useState<Record<string, string>>({});
  const [lostReveal, setLostReveal] = useState<Record<string, string>>({});
  // End-state: the lineup stays on screen while the bottom slot swaps
  // submission → loader → score (Rule 7.3 — see EndSequence).
  const [endState, setEndState] = useState<{ score: number } | null>(null);
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [score, setScore] = useState(0);
  useReportScore(score, onScore);
  const [allPlayers, setAllPlayers] = useState<string[]>([]);
  // Every player name's key: a suffix is forgiven only when the typed name is not another real player.
  const knownKeys = useMemo(() => (allPlayers.length ? new Set(allPlayers.map(nameKey)) : null), [allPlayers]);
  const [numberLifes, setNumberLifes] = useState(3);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const [popKey, setPopKey] = useState(0);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Wrong names already typed this lineup: a repeat costs nothing.
  const triedRef = useRef<Set<string>>(new Set());
  const reduce = useReducedMotionSafe();
  const answersShown = useAnswersShown();
  const { shareLabel, share } = useShareButton();
  // Every guess, sent to the guess log on game end / unmount; timed from when the lineup is shown.
  const [guessLog] = useState(() => createGuessLogger("starting-five"));
  const startRef = useRef(Date.now());
  // Set the moment the game starts ending (the last life or the fifth starter): every input after
  // that is ignored, so the game ends exactly once and the score shown is the score awarded.
  const endedRef = useRef(false);
  // Every pending step (reveal, end; the popup hides on popTimerRef), cleared on unmount so a closed game never
  // reports a result twice (an already decided solo run is handed over once by flushPendingEnd instead).
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => { timersRef.current.push(setTimeout(fn, ms)); };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = null;
  };

  // The decided result while the end beat runs (loader, reveal stagger): leaving in that window
  // (Close game) still hands the points to the shell (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);
  // A game already decided is not abandoned: its end-call runs now instead of being dropped.
  const flushPendingEnd = () => {
    const end = pendingEndRef.current;
    pendingEndRef.current = null;
    end?.();
  };

  useEffect(() => () => {
    clearTimers();
    flushPendingEnd();
    guessLog.flush();
  }, [guessLog]);

  // The ~5k names for the autocomplete: the shared cached pool (memory + localStorage, keyed by the
  // data version), the same list Fan Favorites uses, so a replay downloads nothing.
  useEffect(() => {
    preloadPhotosByName();
    let cancelled = false;
    fetchWholePool("all-players")
      .then((res) => {
        if (!cancelled && res.success) setAllPlayers((res.data as unknown as string[]) || []);
      })
      .catch((err) => console.error("Failed to fetch players:", err));
    return () => { cancelled = true; };
  }, []);

  // Fresh state whenever a new lineup loads (e.g. play-again).
  useEffect(() => {
    clearTimers();
    triedRef.current = new Set();
    pendingEndRef.current = null;
    endedRef.current = false;
    setGuess("");
    setCorrectGuesses({});
    setLostReveal({});
    setEndState(null);
    setBottomPhase("input");
    setShowPointsAnimation(false);
    setNumberLifes(3);
    setScore(0);
    startRef.current = Date.now();
  }, [gameInfo]);

  const currentGame = gameInfo && gameInfo.length > 0 ? gameInfo[0] : null;
  const maxPoints = 5 * pointsPerCorrect;

  /** The answer review handed back with the score: each card's player, found or revealed. */
  const reviewOf = (found: Record<string, string>, all: Record<string, string>): AnswerReview | undefined =>
    currentGame
      ? {
          game: "starting-five",
          matchup: {
            gameId: currentGame.game_id,
            teamA: currentGame.team_a, teamB: currentGame.team_b,
            winner: currentGame.winning_team, score: currentGame.final_score, date: currentGame.game_date,
          },
          slots: SLOTS.map((s) => ({ key: s.key, label: s.label, name: found[s.key] ?? all[s.key] ?? null, found: !!found[s.key] })),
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

  const handleGuessSubmit = () => {
    if (endedRef.current || !currentGame?.starting_5) return;
    const playerName = guess.trim();
    setGuess("");
    if (!playerName) return;

    const verdict = judgeGuess(currentGame.starting_5, playerName, correctGuesses, triedRef.current, knownKeys);

    // A starter already found, or a wrong name already tried: neutral, and it keeps the life (Rule 6.0).
    if (verdict.kind === "found-again" || verdict.kind === "repeat") {
      flashPopup(verdict.kind === "repeat" ? FEEDBACK.alreadyTried : FEEDBACK.alreadyFound, "var(--muted)");
      return;
    }

    guessLog.add({
      question_id: currentGame.game_id,
      answer: playerName,
      correct: verdict.kind === "correct",
      elapsed_ms: Date.now() - startRef.current,
    });

    if (verdict.kind === "correct") {
      setCorrectGuesses((prev) => ({ ...prev, [verdict.slot]: verdict.name }));
      setScore((prev) => prev + pointsPerCorrect);
      flashPopup(FEEDBACK.correct(pointsPerCorrect), ON_BOARD);

      if (Object.keys(correctGuesses).length + 1 === 5) {
        endedRef.current = true;
        guessLog.flush();
        // Win → in-place (Rule 7.3): the completed lineup stays in view while the
        // bottom slot runs loader → score (online the score at once).
        if (answersShown) {
          setEndState({ score: maxPoints });
          setBottomPhase("score");
          answersShown();
        } else setBottomPhase("loader");
        const found = { ...correctGuesses, [verdict.slot]: verdict.name };
        const end = () => onGameEnd?.(maxPoints, { inPlace: true, review: reviewOf(found, found) });
        // Solo only (the shell passes onClose; an online match does not): online, leaving
        // the match or the host's restart must not submit a round that is gone.
        pendingEndRef.current = onClose ? end : null;
        later(() => {
          pendingEndRef.current = null;
          end();
          setEndState({ score: maxPoints });
          setBottomPhase("score");
        }, 1500);
      }
    } else {
      triedRef.current.add(verdict.key);
      const newLifes = numberLifes - 1;
      setNumberLifes(newLifes);

      if (newLifes <= 0) {
        // From here on handleGuessSubmit ignores the row while it fades out, so this is the game's only end.
        endedRef.current = true;
        guessLog.flush();
        // Build the full correct lineup (the found players where they were found),
        // then reveal the still-unknown players one after another, left → right.
        // A lineup that doesn't fit the board's 2-2-1 shape (e.g. a third
        // guard) is filtered out of the pool, but if one ever slips through
        // the extra player is left out rather than clobbering another card.
        const revealAll = lineupSlots(currentGame.starting_5, correctGuesses, (p: StartingFivePlayer) =>
          console.warn(`StartingFive: no free ${p.position} card for ${p.name} — lineup is not 2-2-1`));

        const finalScore = score;
        // Only the players the user never found are staggered — the ones they got
        // are already face-up from play, so they cost no reveal time. The wait
        // therefore scales with how much they missed, not with lineup size.
        const toReveal = SLOTS.map((s) => s.key).filter((k) => !correctGuesses[k]);
        // Submission fades to a loader the moment the lineup begins revealing…
        setBottomPhase("loader");
        toReveal.forEach((key, i) => {
          later(() => setLostReveal((prev) => ({ ...prev, [key]: revealAll[key] })), 300 + i * 260);
        });
        const finishedAt = 300 + toReveal.length * 260 + 300;
        if (answersShown) later(() => {
          setEndState({ score: finalScore });
          setBottomPhase("score");
          answersShown();
        }, finishedAt - 300 - 260);
        const end = () => onGameEnd?.(finalScore, { inPlace: true, review: reviewOf(correctGuesses, revealAll) });
        // Solo only, as in the win path above.
        pendingEndRef.current = onClose ? end : null;
        // …then the score settles in place (Rule 7.3), awarding what was earned
        // and logging the session — a loss used to award nothing at all.
        later(() => {
          pendingEndRef.current = null;
          end();
          setEndState({ score: finalScore });
          setBottomPhase("score");
        }, finishedAt);
      } else {
        flashPopup(FEEDBACK.notInLineup, "var(--bad)");
      }
    }
  };

  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): which of the
  // five cards the player found, never a name.
  const onShare = endState && onClose
    ? () => share(boardShareText({ game: "starting-five", found: SLOTS.map((s) => !!correctGuesses[s.key]) }))
    : undefined;

  if (!currentGame) return <Spinner label="Loading lineup…" />;
  if (!currentGame.starting_5) return <p style={{ color: "var(--muted)" }}>No lineup data available.</p>;

  // The longest name's width: it sets one text size for the five names (StartingFive.css).
  const nameEm = Math.max(...currentGame.starting_5.map((p) => twoLineEm(p.name)));

  const teamBlock = (name: string) => {
    const isWinner = currentGame.winning_team === name;
    return (
      <div className={`s5-team${isWinner ? " is-winner" : ""}`}>
        <TeamBadge name={name} surface="board" className="s5-team-badge" decorative />
        <span className="s5-team-name font-display">{name}</span>
      </div>
    );
  };

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>FOUND <SwapText className="tnum">{Object.keys(correctGuesses).length}</SwapText><span className="tnum">/{SLOTS.length}</span></GameFrame.Label>}
        center={<GameFrame.Lives left={numberLifes} />}
        right={<GameFrame.Score value={score} />}
      />

      <GameFrame.Board>
      {/* Scoreboard */}
      <div className="s5-board">
        {teamBlock(currentGame.team_a)}
        <div className="s5-score">
          <span className="s5-score-num tnum font-display">{currentGame.final_score}</span>
          <span className="s5-score-date">
            {/* game_date is date-only ("2011-03-30"), parsed as UTC midnight: format it in UTC too,
                or every player west of UTC sees the day before. */}
            {new Date(currentGame.game_date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}
          </span>
        </div>
        {teamBlock(currentGame.team_b)}
      </div>

      {/* Player cards: position, silhouette, then the player. The answer row under them fills the card of a typed starter. */}
      <div className="s5-cards" style={{ "--em": nameEm } as CSSProperties}>
        {SLOTS.map((slot) => {
          const correct = correctGuesses[slot.key];
          const revealedName = correct || lostReveal[slot.key];
          const flipped = !!revealedName;
          return (
            <div key={slot.key} className={`s5-card${correct ? " is-correct" : revealedName ? " is-revealed" : ""}`}>
              {/* The full label where the card has room for it, else its short form (StartingFive.css). */}
              <span className="s5-card-pos">
                <span className="s5-pos-full">{slot.label}</span>
                <span className="s5-pos-short" aria-hidden="true">{slot.key}</span>
              </span>

              <div className="s5-card-stage">
                <div className={`s5-flip${flipped ? " is-flipped" : ""}`}>
                  <div className="s5-face s5-face--front"><UnknownFigure /></div>
                  <div className="s5-face s5-face--back">{flipped && <RevealedFace name={revealedName} />}</div>
                </div>
              </div>

              <div className="s5-card-foot">
                {revealedName && (
                  <motion.span
                    className="s5-card-name"
                    variants={reduce ? reducedFade : fadeInUp}
                    initial="hidden"
                    animate="visible"
                  >
                    {revealedName}
                  </motion.span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </GameFrame.Board>

      <GameFrame.Action>
        {/* Answer row, then loader, then score, in place under the lineup (Rule 7.3) */}
        <EndSequence
          phase={bottomPhase}
          input={
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder={PLACEHOLDER.player}
                value={guess}
                setValue={setGuess}
                suggestions={allPlayers}
                maxResults={8}
                onSubmit={handleGuessSubmit}
                locked={bottomPhase !== "input"}
              />
              <Button
                size="md"
                aria-label="Confirm guess"
                onClick={handleGuessSubmit}
                softDisabled={bottomPhase !== "input" || guess.trim() === ""}
              >
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          score={
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={maxPoints}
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

export default StartingFive;
