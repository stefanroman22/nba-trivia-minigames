import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import { ScoreLine, ScoreActions } from "../components/ScorePanel";
import RankUpLine from "../components/RankUpLine";
import SwapText from "../components/motion/SwapText";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { resultIn, stackPane, popIn, fadeInUp } from "../motion/variants";
import { Button, GameFrame, ProgressBar, Spinner } from "../components/ui";
import TeamBadge from "../components/ui/TeamBadge";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { apiFetch } from "../utils/Api";
import { useNames } from "../hooks/useNames";
import { buildNameLookup } from "../utils/questions";
import { matchAnswer, normalizeAnswer } from "../utils/answerMatch";
import { CAREER_PATH_MAX, careerPathScore } from "../utils/gameScoring";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { guessShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import { useAnswersShown } from "../context/BoardHoldContext";
import type { PlayerIndexEntry, PlayerTeamStint, OnGameEnd, CareerPathQuestion } from "../types/types";
import "../styles/CareerPath.css";

export interface CareerPathProps {
  gameInfo: (CareerPathQuestion | PlayerIndexEntry)[];
  onGameEnd: OnGameEnd;
  onPlayAgain?: () => void;
  onClose?: () => void;
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

/** Which pane the end-of-game stage shows: the card rail or the name + headshot. */
type View = "career" | "answer";
/** Online: how long the board stays after the toggle is pressed, so the whole career can be read. */
const TURNED_READ_MS = 4000;

interface GuessEntry {
  question_id: string;
  answer: string;
  correct: boolean;
  elapsed_ms: number;
}

/** The last card's draft line. It wraps only after a "·", so "Rd" keeps its number (non-breaking spaces). */
function draftLabelOf(p: PlayerIndexEntry): string {
  return p.draft
    ? `Drafted\u00a0${p.draft.year}\u00a0· Rd\u00a0${p.draft.round}\u00a0· Pick\u00a0${p.draft.pick}\u00a0(${p.draft.team_abbr})`
    : "Undrafted";
}

/** "2019 – present" for a current stint; "2013" for a single-year stop. */
// eslint-disable-next-line react-refresh/only-export-components
export function stintYears(s: PlayerTeamStint): string {
  if (s.end_year === null) return `${s.start_year} – present`;
  if (s.end_year === s.start_year) return `${s.start_year}`;
  return `${s.start_year} – ${s.end_year}`;
}

/** Player photo with the shared silhouette fallback (never renders broken). */
export function RevealHeadshot({ personId, name }: { personId: number; name: string }) {
  return <PlayerPhoto personId={personId} alt={name} className="cp-reveal-photo" fallbackClassName="cp-reveal-fallback" />;
}

function CareerPath({ gameInfo, onGameEnd, onPlayAgain, onClose }: CareerPathProps) {
  const [player, setPlayer] = useState<PlayerIndexEntry | null>(null);
  const [flipped, setFlipped] = useState(1); // cards face-up (card 1 starts revealed)
  const [wrong, setWrong] = useState(0);
  const [guess, setGuess] = useState("");
  const [phase, setPhase] = useState<"playing" | "won" | "lost">("playing");
  // Career Path uses only "input" and "score": the reveal is player-driven, so there
  // is no loader beat (no button waits more than 400 ms).
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [view, setView] = useState<View>("career");
  const [endState, setEndState] = useState<{ score: number; won: boolean } | null>(null);
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const [popKey, setPopKey] = useState(0);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Players (or, before the names list is in, typed names) already guessed this round: a repeat costs nothing.
  const triedRef = useRef<Set<string>>(new Set());
  const guessLogRef = useRef<GuessEntry[]>([]);
  // Every guess this round, for the answer review handed back with the score.
  const guessesRef = useRef<string[]>([]);
  const startRef = useRef(Date.now());
  const railRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reduce = useReducedMotion();
  const answersShown = useAnswersShown();
  const { shareLabel, share } = useShareButton();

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

  // Fire-and-forget guess log (the data flywheel, contract #7).
  const sendGuessLog = () => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return;
    apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
      method: "POST",
      body: JSON.stringify({ game: "career-path", entries }),
    }).catch(() => {
      /* analytics only */
    });
  };

  // The shared name list: autocomplete suggestions + name->id/id->name lookup.
  const names = useNames();
  const lookup = useMemo(() => (names ? buildNameLookup(names) : null), [names]);
  const suggestions = lookup?.suggestions ?? [];

  // Fresh state + mystery whenever a new payload loads (e.g. play-again). The
  // server now guarantees eligibility, so gameInfo[0] is always playable.
  // Single-player sends the new { schema, game, qid, player } question shape;
  // multiplayer still sends the legacy one-row payload until Phase E — handle
  // both shapes here as a temporary compatibility bridge.
  useEffect(() => {
    clearTimers();
    setFlipped(1);
    setWrong(0);
    setGuess("");
    setPhase("playing");
    setBottomPhase("input");
    setView("career");
    setEndState(null);
    setShowPointsAnimation(false);
    guessLogRef.current = [];
    guessesRef.current = [];
    triedRef.current = new Set();
    startRef.current = Date.now();
    const q = gameInfo?.[0];
    setPlayer(q ? (("player" in q ? q.player : q) as PlayerIndexEntry) : null);
  }, [gameInfo]);

  // Unmount: cancel pending reveals/end-calls and flush any un-sent guesses.
  useEffect(() => {
    return () => {
      clearTimers();
      sendGuessLog();
    };
  }, []);

  // Which edges of the rail a card runs under: it fades out there (CareerPath.css [data-more]). Written straight on
  // the node, so panning re-renders nothing.
  const markMore = () => {
    const rail = railRef.current;
    if (!rail) return;
    const box = rail.getBoundingClientRect();
    const cards = [...rail.children].map((c) => c.getBoundingClientRect());
    const under = (edge: number) => cards.some((c) => c.left < edge - 2 && c.right > edge + 2);
    rail.dataset.more = [under(box.left) && "left", under(box.right) && "right"].filter(Boolean).join(" ");
  };
  useLayoutEffect(() => {
    markMore();
    const rail = railRef.current;
    if (!rail) return;
    const ro = new ResizeObserver(markMore);
    ro.observe(rail);
    return () => ro.disconnect();
  }, [player]);

  // Pan the rail (it alone, never the page) as little as shows the newest face-up card whole, with a card at the left edge.
  useEffect(() => {
    const rail = railRef.current;
    const cards = rail ? ([...rail.children] as HTMLElement[]) : [];
    const card = cards[Math.min(flipped, cards.length) - 1];
    if (!rail || !card) return;
    const start = cards[0].offsetLeft;
    const right = card.offsetLeft + card.offsetWidth;
    const first = flipped === 1 ? cards[0] : cards.find((c) => right - c.offsetLeft <= rail.clientWidth) ?? card;
    const left = first.offsetLeft - start;
    if (flipped === 1 || left > rail.scrollLeft || card.offsetLeft - start < rail.scrollLeft)
      rail.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
  }, [flipped, reduce]);

  const flashPopup = (text: string, color: string) => {
    setPopUpInfo({ Text: text, Color: color });
    setPopKey((k) => k + 1); // every answer enters again (Rule 6.1)
    setShowPointsAnimation(true);
    // One hide timer: a newer answer restarts the window instead of being hidden by the older timer.
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = setTimeout(() => setShowPointsAnimation(false), 1500);
  };

  const handleGuessSubmit = () => {
    if (!player || phase !== "playing") return;
    const raw = guess.trim();
    setGuess("");
    if (!normalizeAnswer(raw)) return;

    const stints = player.teams.length;
    // The shared lookup forgives spaces for hyphens/dots and a missing suffix; the exact match covers
    // the names list not being loaded yet.
    const ids = lookup?.resolveIds(raw) ?? [];
    const correct =
      ids.includes(player.person_id) ||
      matchAnswer(raw, [{ answer: player.full_name, aliases: player.aliases }]) === 0;
    if (!correct) {
      // As in Who Are Ya, Contexto and Tic-Tac-Toe, only a new player costs a guess: text that is no
      // player (once the names list is in) and a player already tried are neutral no-ops (Rule 6.0).
      if (names?.length && ids.length === 0) {
        flashPopup(FEEDBACK.notFound, "var(--muted)");
        return;
      }
      const key = ids.length ? `id:${ids[0]}` : `name:${normalizeAnswer(raw)}`;
      if (triedRef.current.has(key)) {
        flashPopup(FEEDBACK.alreadyTried, "var(--muted)");
        return;
      }
      triedRef.current.add(key);
    }
    guessLogRef.current.push({
      question_id: String(player.person_id),
      answer: raw,
      correct,
      elapsed_ms: Date.now() - startRef.current,
    });
    guessesRef.current.push(raw);

    if (correct) {
      const finalScore = careerPathScore(wrong);
      setPhase("won");
      sendGuessLog();
      flashPopup(FEEDBACK.correct(finalScore), ON_BOARD);
      finish(finalScore, true);
      return;
    }

    const newWrong = wrong + 1;
    setWrong(newWrong);

    if (newWrong >= stints) {
      // Out of guesses: 0 points. Every card is already face-up (each miss flipped
      // one). Rule 6.3: the popup never announces the loss — the result line does.
      setPhase("lost");
      sendGuessLog();
      flashPopup(FEEDBACK.notHim, "var(--bad)");
      finish(0, false);
    } else {
      setFlipped(1 + newWrong); // each miss flips the next card
      flashPopup(FEEDBACK.notHim, "var(--bad)");
    }
  };

  /** Flip every still-face-down card with the existing 260 ms cascade (Rule 7.2: only the unearned ones). */
  const revealRest = () => {
    if (!player) return;
    const stints = player.teams.length;
    const remaining = stints - flipped;
    for (let i = 0; i < remaining; i++) later(() => setFlipped((f) => Math.min(f + 1, stints)), 260 + i * 260);
  };

  /** The end, synchronous (no `later`): result line, default pane, buttons — all in one render. */
  const finish = (score: number, won: boolean) => {
    onGameEnd?.(score, {
      inPlace: true,
      review: player
        ? {
            game: "career-path",
            player: { person_id: player.person_id, full_name: player.full_name },
            teams: player.teams,
            draft: draftLabelOf(player),
            guesses: [...guessesRef.current],
            won,
          }
        : undefined,
    });
    setEndState({ score, won });
    setView("answer"); // found or not, solo or online (owner, 2027-01-01); the toggle leads back to the cards
    setBottomPhase("score");
  };

  const toggleView = () => {
    if (!player) return;
    answersShown?.(TURNED_READ_MS, true);
    if (view === "answer") {
      setView("career");
      revealRest();
    } else {
      setView("answer");
    }
  };

  // Unplayable round: still a GameFrame (Rule 0).
  if (!gameInfo || gameInfo.length === 0)
    return (
      <GameFrame>
        <GameFrame.Board>
          <div className="cp-state" role="alert">
            <p className="cp-state-title">No career data available</p>
            <p className="cp-state-msg">Please try again later.</p>
          </div>
        </GameFrame.Board>
      </GameFrame>
    );
  if (!player) return <Spinner label="Tracing the career path…" />;

  const stints = player.teams.length;
  const guessesLeft = stints - wrong;
  const ended = phase !== "playing";
  const draftLabel = draftLabelOf(player);
  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): how many
  // guesses it took out of the round's guesses (one per career stop), never a name or a team.
  const onShare = endState && onClose
    ? () => share(guessShareText({ game: "career-path", wrong, won: endState.won, cap: stints }))
    : undefined;

  const toggle = (
    <button type="button" className="chip cp-toggle" onClick={toggleView}>
      <SwapText>{view === "answer" ? "See full career" : "See the answer"}</SwapText>
    </button>
  );

  return (
    <GameFrame>
      {/* Status: the label + guesses left during play; the result line (centred,
          lone-left) once the game ends. Both boxes are 22px so the row never resizes;
          only a rank up adds its line under the points. */}
      <GameFrame.Status
        left={
          ended ? (
            <motion.div
              className="cp-result"
              variants={resultIn}
              initial={reduce ? "visible" : "hidden"}
              animate="visible"
            >
              <ScoreLine
                score={endState?.score ?? 0}
                outOf={CAREER_PATH_MAX}
              />
              <RankUpLine />
            </motion.div>
          ) : (
            <GameFrame.Label>NAME THE PLAYER</GameFrame.Label>
          )
        }
        right={
          ended ? undefined : (
            <span aria-live="polite"><GameFrame.Score label="GUESSES LEFT" value={guessesLeft} from={stints} /></span>
          )
        }
      />

      {/* Progress: career cards revealed so far */}
      <ProgressBar value={Math.min(flipped, stints)} max={stints} />

      {/* Eyebrow during play; the career/answer toggle at the end (same 22px box) */}
      <GameFrame.Prompt
        eyebrow={
          <SwapText swapKey={ended ? "toggle" : "eyebrow"}>
            {ended ? toggle : <span className="cp-eyebrow">One career, card by card</span>}
          </SwapText>
        }
      />

      {/* Stage: the card rail and the answer share one grid cell, so swapping
          between them never changes the board's height (Rule 6.2). */}
      <GameFrame.Board>
      <div className="cp-stage">
        {/* Card rail — pans horizontally INSIDE this container (no page scroll) */}
        <motion.div
          className={`cp-rail cp-pane${view === "career" ? " is-active" : ""}`}
          ref={railRef}
          onScroll={markMore}
          data-stops={stints}
          style={{ "--stops": stints } as CSSProperties}
          role="list"
          aria-label="Career stops"
          aria-hidden={view !== "career"}
          variants={stackPane}
          initial={false}
          animate={view === "career" ? "visible" : "hidden"}
        >
          {player.teams.map((stint, i) => {
            const faceUp = i < flipped;
            const isFinal = i === stints - 1;
            return (
              <div key={i} className="cp-card" role="listitem">
                <div className={`cp-flip${faceUp ? " is-flipped" : ""}`}>
                  {/* Face-down: court-pattern back */}
                  <div className="cp-face cp-face--back" aria-hidden={faceUp}>
                    <div className="cp-court" aria-hidden="true" />
                    <span className="cp-back-num tnum">{i + 1}</span>
                  </div>
                  {/* Face-up: the stint */}
                  <div className="cp-face cp-face--front" aria-hidden={!faceUp}>
                    {faceUp && (
                      <>
                        <span className="cp-card-years tnum">{stintYears(stint)}</span>
                        <TeamBadge name={stint.name} abbr={null} surface="card" className="cp-card-logo" decorative />
                        <span className="cp-card-team font-display">{stint.name}</span>
                        <div className="cp-card-stats">
                          <span className="cp-stat">
                            <b className="tnum">{stint.gp ?? "—"}</b> GP
                          </span>
                          <span className="cp-stat">
                            <b className="tnum">{stint.ppg != null ? stint.ppg.toFixed(1) : "—"}</b> PPG
                          </span>
                        </div>
                        {/* Always rendered (hidden when not final) so every card reserves the
                            same content height — otherwise the draft line only on the last card
                            shifts that card's centered content relative to its siblings (Rule 4.4). */}
                        <span className={`cp-card-draft tnum${isFinal ? "" : " is-hidden"}`}>{draftLabel}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </motion.div>

        {/* The answer: name + headshot (the default at every end; the toggle leads to the career).
            Its children mount only once the game ends, so the name isn't in the DOM and the
            headshot isn't requested during play; the stage height comes from the rail pane.
            `initial` flips to "hidden" at the end so children mounting then start hidden and
            take the pane's orchestrated popIn / fadeInUp instead of snapping to visible. */}
        <motion.div
          className={`cp-answer cp-pane${view === "answer" ? " is-active" : ""}`}
          aria-hidden={view !== "answer"}
          variants={stackPane}
          initial={ended ? "hidden" : false}
          animate={view === "answer" ? "visible" : "hidden"}
        >
          {ended && (
            <>
              <motion.div className="cp-answer-photo" variants={popIn}>
                <RevealHeadshot personId={player.person_id} name={player.full_name} />
              </motion.div>
              <motion.div className="cp-answer-text" variants={fadeInUp}>
                <span className="cp-reveal-label">The journey belonged to</span>
                <span className="cp-reveal-name font-display">{player.full_name}</span>
              </motion.div>
            </>
          )}
        </motion.div>
      </div>
      </GameFrame.Board>

      <GameFrame.Action>
      {/* Input → score (shared answers-shown end sequence; no loader beat here) */}
      <EndSequence
        phase={bottomPhase}
        input={
          <GameFrame.InputRow>
            <AutocompleteInput
              placeholder={PLACEHOLDER.player}
              value={guess}
              setValue={(val: string) => setGuess(val)}
              suggestions={suggestions}
              onSubmit={handleGuessSubmit}
              maxResults={8}
              ranked
              nicknames={lookup?.nicknames}
              locked={ended}
            />
            <Button
              size="md"
              aria-label="Confirm guess"
              onClick={handleGuessSubmit}
              softDisabled={ended || guess.trim() === ""}
            >
              Confirm
            </Button>
          </GameFrame.InputRow>
        }
        score={<ScoreActions onPlayAgain={onPlayAgain} onClose={onClose} onShare={onShare} shareLabel={shareLabel} />}
      />
      </GameFrame.Action>

      {/* The answer comes in at once: "Not him" right under his name would read as said of him (Rule 6.4),
          so after the last miss it is only spoken. */}
      <SubmitGuessPopup show={showPointsAnimation} text={popUpInfo.Text} color={phase === "lost" ? ON_BOARD : popUpInfo.Color} popKey={popKey} />
    </GameFrame>
  );
}

export default CareerPath;
