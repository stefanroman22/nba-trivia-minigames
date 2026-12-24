import { useState, useEffect, useMemo, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import AutoHeight from "../components/motion/AutoHeight";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import ScorePanel from "../components/ScorePanel";
import { Button, GameFrame, Spinner } from "../components/ui";
import TeamBadge from "../components/ui/TeamBadge";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import { preloadPhotosByName, usePersonIdByName } from "../utils/playerPhotos";
import { fetchWholePool } from "../utils/pool";
import { foundAgain, lineupSlots, placeGuess } from "../utils/startingFive";
import { nameKey } from "../utils/answerMatch";
import { keyboardFocus } from "../utils/keyboardFocus";
import { createGuessLogger } from "../utils/guessLog";
import { boardShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import type { StartingFiveGame, StartingFivePlayer, OnGameEnd } from "../types/types";
import type { AnswerReview } from "../types/review";
import "../styles/StartingFive.css";

interface StartingFiveProps {
  gameInfo: StartingFiveGame[];
  pointsPerCorrect: number;
  onGameEnd: OnGameEnd;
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

function StartingFive({ gameInfo, pointsPerCorrect, onGameEnd, onPlayAgain, onClose }: StartingFiveProps) {
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const [correctGuesses, setCorrectGuesses] = useState<Record<string, string>>({});
  const [lostReveal, setLostReveal] = useState<Record<string, string>>({});
  // End-state: the lineup stays on screen while the bottom slot swaps
  // submission → loader → score (Rule 7.3 — see EndSequence).
  const [endState, setEndState] = useState<{ score: number; won: boolean } | null>(null);
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [score, setScore] = useState(0);
  const [allPlayers, setAllPlayers] = useState<string[]>([]);
  // Every player name's key: a suffix is forgiven only when the typed name is not another real player.
  const knownKeys = useMemo(() => (allPlayers.length ? new Set(allPlayers.map(nameKey)) : null), [allPlayers]);
  const [numberLifes, setNumberLifes] = useState(3);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const reduce = useReducedMotion();
  const { shareLabel, share } = useShareButton();
  // Every guess, sent to the guess log on game end / unmount; timed from when the lineup is shown.
  const [guessLog] = useState(() => createGuessLogger("starting-five"));
  const startRef = useRef(Date.now());
  // Set the moment the game starts ending (the last life or the fifth starter): every input after
  // that is ignored, so the game ends exactly once and the score shown is the score awarded.
  const endedRef = useRef(false);
  // Each open card's Confirm: a right guess removes its own card's input row, so a keyboard player goes on
  // from the next open card.
  const confirmRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // Every pending step (popup hide, reveal, end), cleared on unmount so a closed game never reports a
  // result twice (an already decided solo run is handed over once by flushPendingEnd instead).
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => { timersRef.current.push(setTimeout(fn, ms)); };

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
    timersRef.current.forEach(clearTimeout);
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
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    pendingEndRef.current = null;
    endedRef.current = false;
    setGuesses({});
    setCorrectGuesses({});
    setLostReveal({});
    setEndState(null);
    setBottomPhase("input");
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

  const handleGuessSubmit = (posKey: string) => {
    if (endedRef.current || !currentGame?.starting_5) return;
    const playerName = guesses[posKey];
    if (!playerName) return;

    // Any starter still to find is right: on his own family's card he fills it, on another card he goes
    // to his card at the reveal (the typed card's input is cleared below).
    const match = placeGuess(currentGame.starting_5, posKey, playerName, correctGuesses, knownKeys);

    // A starter already found, typed again on any card: neutral, and it keeps the life (Rule 6.0).
    if (!match && foundAgain(playerName, correctGuesses, knownKeys)) {
      setPopUpInfo({ Text: "Already found", Color: "var(--muted)" });
      setShowPointsAnimation(true);
      later(() => setShowPointsAnimation(false), 1500);
      setGuesses((prev) => ({ ...prev, [posKey]: "" }));
      return;
    }

    guessLog.add({
      question_id: currentGame.game_id,
      answer: playerName.trim(),
      correct: !!match,
      elapsed_ms: Date.now() - startRef.current,
    });

    if (match) {
      setCorrectGuesses((prev) => ({ ...prev, [match.slot]: match.name }));
      setScore((prev) => prev + pointsPerCorrect);
      setPopUpInfo({ Text: `Correct! +${pointsPerCorrect}`, Color: "var(--good)" });
      setShowPointsAnimation(true);

      if (Object.keys(correctGuesses).length + 1 === 5) {
        endedRef.current = true;
        guessLog.flush();
        later(() => setShowPointsAnimation(false), 1500);
        // Win → in-place (Rule 7.3): the completed lineup stays in view while the
        // bottom slot runs loader → score.
        setBottomPhase("loader");
        const found = { ...correctGuesses, [match.slot]: match.name };
        const end = () => onGameEnd?.(maxPoints, { inPlace: true, review: reviewOf(found, found) });
        // Solo only (the shell passes onClose; an online match does not): online, leaving
        // the match or the host's restart must not submit a round that is gone.
        pendingEndRef.current = onClose ? end : null;
        later(() => {
          pendingEndRef.current = null;
          end();
          setEndState({ score: maxPoints, won: true });
          setBottomPhase("score");
        }, 1500);
      } else {
        later(() => setShowPointsAnimation(false), 1500);
        // Only when this card's own row goes (a starter typed on another card leaves it in place). Confirm,
        // not the input: it opens no on-screen keyboard.
        if (match.slot === posKey && keyboardFocus()) {
          const at = SLOTS.findIndex((s) => s.key === posKey);
          const next = [...SLOTS.slice(at + 1), ...SLOTS.slice(0, at)].find((s) => !correctGuesses[s.key]);
          if (next) confirmRefs.current[next.key]?.focus({ preventScroll: true });
        }
      }
    } else {
      const newLifes = numberLifes - 1;
      setNumberLifes(newLifes);

      if (newLifes <= 0) {
        // The cards not yet revealed still show their inputs for the stagger below: from here on
        // they are inert and handleGuessSubmit ignores them, so this is the game's only end.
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
        const end = () => onGameEnd?.(finalScore, { inPlace: true, review: reviewOf(correctGuesses, revealAll) });
        // Solo only, as in the win path above.
        pendingEndRef.current = onClose ? end : null;
        // …then the score settles in place (Rule 7.3), awarding what was earned
        // and logging the session — a loss used to award nothing at all.
        later(() => {
          pendingEndRef.current = null;
          end();
          setEndState({ score: finalScore, won: false });
          setBottomPhase("score");
        }, finishedAt);
      } else {
        setPopUpInfo({ Text: "Not in this lineup", Color: "var(--bad)" });
        setShowPointsAnimation(true);
        later(() => setShowPointsAnimation(false), 1500);
      }
    }

    setGuesses((prev) => ({ ...prev, [posKey]: "" }));
  };

  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): which of the
  // five cards the player found, never a name.
  const onShare = endState && onClose
    ? () => share(boardShareText({ game: "starting-five", found: SLOTS.map((s) => !!correctGuesses[s.key]) }))
    : undefined;

  if (!currentGame) return <Spinner label="Loading lineup…" />;
  if (!currentGame.starting_5) return <p style={{ color: "var(--muted)" }}>No lineup data available.</p>;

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
        left={<GameFrame.Label>FILL THE LINEUP</GameFrame.Label>}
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

      {/* Lives */}
      <div className="s5-lives" role="img" aria-label={`${numberLifes} lives left`}>
        {[...Array(3)].map((_, i) => {
          const alive = i < numberLifes;
          return (
            <motion.svg
              key={i}
              width="20" height="20" viewBox="0 0 24 24"
              animate={reduce ? undefined : { scale: alive ? 1 : 0.82, rotate: alive ? 0 : [0, -14, 12, -6, 0] }}
              transition={{ duration: 0.45 }}
              fill={alive ? "var(--bad)" : "none"}
              stroke={alive ? "var(--bad)" : "var(--line2)"}
              strokeWidth="2"
              style={{ opacity: alive ? 1 : 0.55 }}
            >
              <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z" />
            </motion.svg>
          );
        })}
      </div>

      {/* Player cards */}
      <div className="s5-cards">
        {SLOTS.map((slot) => {
          const correct = correctGuesses[slot.key];
          const revealedName = correct || lostReveal[slot.key];
          const flipped = !!revealedName;
          return (
            <div key={slot.key} className={`s5-card${correct ? " is-correct" : revealedName ? " is-revealed" : ""}`}>
              <span className="s5-card-pos">{slot.label}</span>

              <div className="s5-card-stage">
                <div className={`s5-flip${flipped ? " is-flipped" : ""}`}>
                  <div className="s5-face s5-face--front"><UnknownFigure /></div>
                  <div className="s5-face s5-face--back">{flipped && <RevealedFace name={revealedName} />}</div>
                </div>
              </div>

              <div className="s5-card-foot">
                <AnimatePresence mode="wait">
                  {revealedName ? (
                    <motion.span
                      key="name"
                      className="s5-card-name"
                      initial={reduce ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3, delay: 0.25 }}
                    >
                      {revealedName}
                    </motion.span>
                  ) : (
                    <motion.div
                      key="input"
                      className="s5-card-input"
                      initial={reduce ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={reduce ? undefined : { opacity: 0 }}
                      // Once the game is ending the inputs still on screen (until their card
                      // reveals) take no focus or input; inert changes nothing visually.
                      inert={bottomPhase !== "input"}
                    >
                      <AutocompleteInput
                        placeholder="Player…"
                        value={guesses[slot.key] || ""}
                        setValue={(val: string) => setGuesses((prev) => ({ ...prev, [slot.key]: val }))}
                        suggestions={allPlayers}
                        maxResults={8}
                        onSubmit={() => handleGuessSubmit(slot.key)}
                        customStyleInput={{ width: "100%", height: "38px", padding: "0 clamp(5px, 1.8vw, 12px)", fontSize: "clamp(0.68rem, 2.1vw, 0.82rem)" }}
                        customStyleSuggestion={{ fontSize: "0.78rem", maxHeight: "150px", minWidth: "max(100%, 150px)" }}
                      />
                      <Button
                        ref={(el) => { confirmRefs.current[slot.key] = el; }}
                        block
                        size="sm"
                        aria-label={`Confirm ${slot.label}`}
                        onClick={() => handleGuessSubmit(slot.key)}
                        softDisabled={!guesses[slot.key] || guesses[slot.key].trim() === ""}
                      >
                        Confirm
                      </Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          );
        })}
      </div>

      </GameFrame.Board>

      {/* Loader → score, in place beneath the lineup (shared answers-shown pattern).
          The submission controls live inside each card, so this slot holds nothing
          until the end sequence starts — GameFrame.Action renders nothing while
          empty, so no space is reserved during play. */}
      <GameFrame.Action>
        {bottomPhase !== "input" && (
          <AutoHeight style={{ width: "100%" }}>
            <EndSequence
              phase={bottomPhase}
              input={null}
              score={
                // No found-count label — the green/red player names already say who
                // was got and who wasn't.
                <ScorePanel
                  score={endState?.score ?? 0}
                  outOf={maxPoints}
                  won={endState?.won}
                  onPlayAgain={onPlayAgain}
                  onClose={onClose}
                  onShare={onShare}
                  shareLabel={shareLabel}
                />
              }
            />
          </AutoHeight>
        )}
      </GameFrame.Action>

      <SubmitGuessPopup show={showPointsAnimation} text={popUpInfo.Text} color={popUpInfo.Color} />
    </GameFrame>
  );
}

export default StartingFive;
