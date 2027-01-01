import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import GiveUp from "../components/GiveUp";
import ScorePanel from "../components/ScorePanel";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { Button, GameFrame, Spinner } from "../components/ui";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import SwapText from "../components/motion/SwapText";
import AutoHeight from "../components/motion/AutoHeight";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { FEEDBACK, PLACEHOLDER, ON_BOARD } from "../constants/messages";
import { fadeIn } from "../motion/variants";
import { apiFetch } from "../utils/Api";
import { useGlideList } from "../hooks/useGlideList";
import { useNames } from "../hooks/useNames";
import { buildNameLookup, pickGuessId } from "../utils/questions";
import { normalizeAnswer } from "../utils/answerMatch";
import { WHO_ARE_YA_MAX, whoAreYaScore } from "../utils/gameScoring";
import { buildFeedback, currentTeam, type ChipState, type ChipVal, type FeedbackRow, type WayaPlayer } from "../utils/whoAreYa";
import { guessShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import type { PlayerIndexEntry, OnGameEnd, WhoAreYaQuestion, NamesEntry } from "../types/types";
import type { AnswerReview } from "../types/review";
import "../styles/WhoAreYa.css";
import { useAnswersShown } from "../context/BoardHoldContext";

export type { ChipState, ChipVal, FeedbackRow } from "../utils/whoAreYa";

export interface WhoAreYaProps {
  gameInfo: (WhoAreYaQuestion | PlayerIndexEntry)[];
  onGameEnd: OnGameEnd;
  onPlayAgain?: () => void;
  onClose?: () => void;
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

// A guessed player only ever needs to be compared via person_id/full_name/aliases/
// position/birth_year/jersey/draft/current-team-abbr (buildFeedback, below) — the
// rest of PlayerIndexEntry is never read for a guess, so it's filled with harmless
// placeholders here rather than fetching the whole players-index pool just for this.
function guessedPlayerAsEntry(entry: NamesEntry): WayaPlayer {
  return {
    person_id: entry.id,
    full_name: entry.full_name,
    aliases: entry.aliases,
    fame_tier: 4,
    position: entry.position ?? null,
    height_in: null,
    weight_lb: null,
    birth_year: entry.birth_year,
    country: "",
    college: null,
    draft: entry.draft,
    jersey: entry.jersey,
    is_active: false,
    teams: entry.team_abbr
      ? [{ abbr: entry.team_abbr, name: entry.team_abbr, start_year: 0, end_year: null, gp: 0, ppg: 0 }]
      : [],
    awards: { mvp: [], fmvp: [], dpoy: [], roty: null, smoy: [], allstar_count: 0, allnba_count: 0, rings: [] },
    career: { pts: 0, reb: 0, ast: 0, ppg: 0, rpg: 0, apg: 0, seasons: 0 },
  };
}

const MAX_GUESSES = 8;
/** blur(px) after 0..7 wrong guesses; index clamps at the end. */
const BLUR_STEPS = [26, 20, 15, 11, 8, 5, 2, 0];

interface GuessEntry { question_id: string; answer: string; correct: boolean; elapsed_ms: number }

/** What a chip's colour (and arrow) says, for screen readers: the colour alone carries it on screen. */
const CHIP_STATE_SR: Record<ChipState, string> = { hit: "match", close: "close", miss: "no match", na: "unknown" };

function WayaChip({ label, v }: { label: string; v: ChipVal }) {
  return (
    <span className={`waya-chip is-${v.state}`}>
      <span className="waya-chip-label">{label}</span>
      <span className="waya-chip-val tnum">
        {v.text}
        {v.arrow && <span aria-hidden="true">{v.arrow === "up" ? " ▲" : " ▼"}</span>}
      </span>
      <span className="sr-only">
        {`, ${CHIP_STATE_SR[v.state]}${v.arrow ? `, ${v.arrow === "up" ? "higher" : "lower"}` : ""}`}
      </span>
    </span>
  );
}

/** A feedback row's name + chips (the game's feed and the answer review share it). */
export function WayaRowBody({ row: r }: { row: FeedbackRow }) {
  return (
    <>
      <span className="waya-row-name">{r.name}</span>
      <div className="waya-chips">
        <WayaChip label="Conf" v={r.conf} /><WayaChip label="Div" v={r.div} /><WayaChip label="Team" v={r.team} />
        <WayaChip label="Pos" v={r.pos} /><WayaChip label="Age" v={r.age} /><WayaChip label="No." v={r.jersey} /><WayaChip label="Draft" v={r.draft} />
      </div>
    </>
  );
}

/** The mystery's sub-line under the reveal name ("LAL · F · #23 · Draft 2003 #1"). */
function mysterySub(mystery: WayaPlayer): string {
  // A missing team or position is left out rather than shown as a placeholder.
  return [
    currentTeam(mystery)?.name,
    mystery.position,
    mystery.jersey != null ? `#${mystery.jersey}` : null,
    mystery.draft ? `Draft ${mystery.draft.year} #${mystery.draft.pick}` : "Undrafted",
  ].filter(Boolean).join("\u00a0· "); // a wrapped line never starts with the dot
}

function WhoAreYa({ gameInfo, onGameEnd, onPlayAgain, onClose, multiplayer }: WhoAreYaProps) {
  const [mystery, setMystery] = useState<WayaPlayer | null>(null);
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [wrongCount, setWrongCount] = useState(0);
  const [guess, setGuess] = useState("");
  const [hidePhoto, setHidePhoto] = useState(false);
  const [finished, setFinished] = useState(false);
  const [won, setWon] = useState(false);
  const [showPointsAnimation, setShowPointsAnimation] = useState(false);
  const [popUpInfo, setPopUpInfo] = useState({ Text: "", Color: "" });
  const [bottomPhase, setBottomPhase] = useState<EndSequencePhase>("input");
  const [endState, setEndState] = useState<{ score: number; won: boolean } | null>(null);
  const guessLogRef = useRef<GuessEntry[]>([]);
  const startRef = useRef(Date.now());
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const popTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [popKey, setPopKey] = useState(0);
  // The decided result while the 1.5 s loader beat runs: leaving in that window
  // (Close game) still hands the points to the shell (flushPendingEnd, on unmount).
  const pendingEndRef = useRef<(() => void) | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  // A new guess lands on top, also when the player had scrolled the list down.
  useLayoutEffect(() => { feedRef.current?.scrollTo({ top: 0, behavior: "instant" }); }, [rows.length]);
  const reduce = useReducedMotion();
  const trailRef = useRef<HTMLDivElement>(null);
  useGlideList(trailRef, rows.length + Number(finished));
  const answersShown = useAnswersShown();
  const { shareLabel, share } = useShareButton();

  // All delayed work goes through these so an exit/unmount can never fire a
  // stale onGameEnd (or setState) for an abandoned game.
  const later = (fn: () => void, ms: number) => { timersRef.current.push(setTimeout(fn, ms)); };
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
  /** Ends in place after the loader beat (Rule 7.3); solo points are never lost to an early exit. */
  const endAfterBeat = (score: number, didWin: boolean, review: AnswerReview) => {
    const end = () => onGameEnd?.(score, { inPlace: true, review });
    // Solo only: online, leaving the match or the host's restart must not submit a round that is gone.
    pendingEndRef.current = multiplayer ? null : end;
    if (answersShown) { // online the score comes with the reveal card
      setEndState({ score, won: didWin });
      setBottomPhase("score");
      answersShown();
    } else setBottomPhase("loader");
    later(() => {
      pendingEndRef.current = null;
      end();
      setEndState({ score, won: didWin });
      setBottomPhase("score");
    }, 1500); // linger on the reveal card, then show the score
  };

  // Fire-and-forget guess log (the data flywheel). apiFetch adds the JWT only
  // when one exists, so guests log anonymously and it never blocks the game.
  const sendGuessLog = () => {
    const entries = guessLogRef.current;
    guessLogRef.current = [];
    if (!entries.length) return;
    apiFetch(`${BACKEND_ORIGIN}/trivia/log-guesses/`, {
      method: "POST",
      body: JSON.stringify({ game: "who-are-ya", entries }),
    }).catch(() => { /* analytics only */ });
  };

  // The shared name list: autocomplete suggestions + name->id/id->name lookup,
  // now also carrying the bio fields (position, birth_year, jersey, team_abbr,
  // draft) buildFeedback needs for whichever player gets GUESSED — the mystery
  // already carries a full row in its own question payload.
  const names = useNames();
  const lookup = useMemo(() => (names ? buildNameLookup(names) : null), [names]);

  // Fresh state whenever a new round loads (play-again / multiplayer round).
  // The server now guarantees eligibility, so gameInfo[0] is always playable.
  // Single-player sends the new { schema, game, qid, player } question shape;
  // multiplayer still sends the legacy one-row payload until Phase E — handle
  // both shapes here as a temporary compatibility bridge.
  useEffect(() => {
    clearTimers();
    pendingEndRef.current = null;
    const q = gameInfo?.[0];
    setMystery(q ? (("player" in q ? q.player : q) as WayaPlayer) : null);
    setRows([]);
    setWrongCount(0);
    setGuess("");
    setHidePhoto(false);
    setFinished(false);
    setWon(false);
    setShowPointsAnimation(false);
    setBottomPhase("input");
    setEndState(null);
    guessLogRef.current = [];
    startRef.current = Date.now();
  }, [gameInfo]);

  // Unmount: cancel pending work, deliver a result already decided (Close game
  // during the loader beat) and flush any un-sent guesses (abandoned sessions
  // still feed the flywheel; no-op when already flushed).
  useEffect(() => () => { clearTimers(); flushPendingEnd(); sendGuessLog(); }, []);

  const flashPopup = (text: string, color: string) => {
    setPopUpInfo({ Text: text, Color: color });
    setPopKey((k) => k + 1); // every answer enters again (Rule 6.1)
    setShowPointsAnimation(true);
    // One hide timer: a newer answer restarts the window instead of being hidden by the older timer.
    if (popTimerRef.current) clearTimeout(popTimerRef.current);
    popTimerRef.current = setTimeout(() => setShowPointsAnimation(false), 1500);
  };

  const handleGuessSubmit = () => {
    if (!lookup || !mystery || finished) return;
    const raw = guess;
    setGuess("");
    if (!normalizeAnswer(raw)) return;

    // Resolve the typed name via the shared names lookup (built from players-names.json).
    // A shared name (two Patrick Ewings) means the mystery when he is one of them.
    const id = pickGuessId(lookup.resolveIds(raw), mystery.person_id);
    if (id === null) { flashPopup(FEEDBACK.notFound, "var(--muted)"); return; } // costs nothing
    const entry = lookup.getEntry(id);
    if (!entry) { flashPopup(FEEDBACK.notFound, "var(--muted)"); return; } // costs nothing
    const guessed = guessedPlayerAsEntry(entry);
    if (rows.some((r) => r.key === String(guessed.person_id))) {
      flashPopup(FEEDBACK.alreadyTried, "var(--muted)"); return; // costs nothing
    }

    const row = buildFeedback(guessed, mystery);
    setRows((prev) => [row, ...prev]); // newest on top
    const review: AnswerReview = {
      game: "who-are-ya",
      mystery: { person_id: mystery.person_id, full_name: mystery.full_name, sub: mysterySub(mystery) },
      rows: [row, ...rows],
      won: row.correct,
    };
    guessLogRef.current.push({
      question_id: String(mystery.person_id),
      answer: guessed.full_name,
      correct: row.correct,
      elapsed_ms: Date.now() - startRef.current,
    });

    if (row.correct) {
      const finalScore = whoAreYaScore(wrongCount);
      setFinished(true);
      setWon(true);
      sendGuessLog();
      flashPopup(FEEDBACK.correct(finalScore), ON_BOARD);
      endAfterBeat(finalScore, true, review);
      return;
    }

    const nextWrong = wrongCount + 1;
    setWrongCount(nextWrong);
    flashPopup(FEEDBACK.notHim, "var(--bad)");
    if (nextWrong >= MAX_GUESSES) {
      setFinished(true);
      sendGuessLog();
      endAfterBeat(0, false, review);
    }
  };

  /** The same end as running out of guesses: 0 points, the photo sharp, the name on its card. */
  const handleGiveUp = () => {
    if (!mystery || finished) return;
    setGuess("");
    setFinished(true);
    sendGuessLog();
    flashPopup(FEEDBACK.was(mystery.full_name), "var(--bad)");
    endAfterBeat(0, false, {
      game: "who-are-ya",
      mystery: { person_id: mystery.person_id, full_name: mystery.full_name, sub: mysterySub(mystery) },
      rows,
      won: false,
    });
  };

  /* ---- render states ---- */
  if (names === null) return <Spinner label="Loading players…" />;
  // Unplayable round (names list failed, or no mystery): still a GameFrame (Rule 0).
  if (names.length === 0 || !mystery)
    return (
      <GameFrame>
        <GameFrame.Board>
          <div className="waya-state" role="alert">
            <p className="waya-state-title">{names.length === 0 ? "No data available" : "No mystery player available"}</p>
            <p className="waya-state-msg">Please try again later.</p>
          </div>
        </GameFrame.Board>
      </GameFrame>
    );

  const blurPx = finished ? 0 : BLUR_STEPS[Math.min(wrongCount, BLUR_STEPS.length - 1)];
  const suggestions = lookup?.suggestions ?? [];
  const guessesLeft = MAX_GUESSES - wrongCount;
  // Spoiler-free share (solo only): how many guesses it took, never a name or a clue.
  const onShare = endState && !multiplayer
    ? () => share(guessShareText({ game: "who-are-ya", wrong: wrongCount, won: endState.won, cap: MAX_GUESSES }))
    : undefined;

  return (
    <GameFrame>
      <GameFrame.Status
        left={<GameFrame.Label>NAME THE PLAYER</GameFrame.Label>}
        right={
          <span aria-live="polite">
            <GameFrame.Score value={guessesLeft} label="GUESSES LEFT" />
          </span>
        }
      />

      <GameFrame.Board>
        <div className="waya-board">
          {/* Photo card — fixed frame so sharpening never shifts layout */}
          <div className="waya-photo-card">
            {hidePhoto && !finished ? (
              <svg viewBox="0 0 64 72" className="waya-silhouette" aria-label="Photo hidden (hard mode)">
                <circle cx="32" cy="26" r="13" />
                <path d="M8 72 C8 54 22 47 32 47 C42 47 56 54 56 72 Z" />
              </svg>
            ) : (
              <PlayerPhoto
                personId={mystery.person_id}
                alt="Mystery player headshot"
                frame="strip"
                className="waya-photo"
                fallbackClassName="waya-silhouette waya-silhouette--none"
                style={{ filter: `blur(${blurPx}px)`, transition: reduce ? "none" : "filter 0.6s ease" }}
              />
            )}
            <div className="waya-photo-meta">
              <Button size="sm" variant="secondary" aria-pressed={hidePhoto}
                onClick={() => setHidePhoto((h) => !h)} softDisabled={finished}>
                <SwapText reserveWidth={["Hide photo", "Show photo"]}>{hidePhoto ? "Show photo" : "Hide photo"}</SwapText>
              </Button>
            </div>
          </div>

          {/* Reveal card + feed share one box between the photo and the input. It starts as one
              line and glides one row taller per guess until it is full (owner, 2026-12-31; the
              exception to RULE 6.2 in GAME_DESIGN_CONSTRAINTS); from then on the feed scrolls
              inside, and the reveal takes one row's height from it. */}
          <div
            ref={trailRef}
            className={`waya-trail glide-list${rows.length === 0 && !finished ? " is-empty" : ""}`}
            style={{ "--list-shown": rows.length + (finished ? 1 : 0) } as CSSProperties}
          >
            {/* Reveal card (win or fail) */}
            <AutoHeight className="waya-reveal-slot">
              <AnimatePresence>
                {finished && (
                  <motion.div
                    className="waya-reveal-wrap"
                    initial={reduce ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35 }}
                  >
                    <div className={`waya-reveal${won ? " is-won" : ""}`}>
                      <span className="waya-reveal-name font-display">{mystery.full_name}</span>
                      <span className="waya-reveal-sub tnum">{mysterySub(mystery)}</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </AutoHeight>

            {/* Feedback rows — newest on top, each opening from nothing in step with the trail
                (.glide-row in ui.css), so the older ones slide down. A muted hint fills the
                one empty line and fades out (popLayout, out of flow) when the first row lands. */}
            <div ref={feedRef} className="waya-feed" role="log" aria-label="Guess feedback">
              <AnimatePresence initial={false} mode="popLayout">
                {rows.length === 0 && !finished && (
                  <motion.p key="empty" className="waya-feed-empty" variants={fadeIn}
                    initial="hidden" animate="visible" exit="exit">
                    Each guess shows how close you are.
                  </motion.p>
                )}
                {rows.map((r) => (
                  <div key={r.key} className={`waya-row glide-row${r.correct ? " is-correct" : ""}`}>
                    <WayaRowBody row={r} />
                  </div>
                ))}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </GameFrame.Board>

      <GameFrame.Action>
        {/* Input → spinner → score (shared answers-shown end sequence) */}
        <EndSequence
          phase={bottomPhase}
          input={
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder={PLACEHOLDER.player}
                value={guess}
                setValue={setGuess}
                suggestions={suggestions}
                onSubmit={handleGuessSubmit}
                maxResults={8}
                ranked
                nicknames={lookup?.nicknames}
                locked={finished}
              />
              <Button size="md" aria-label="Confirm guess" onClick={handleGuessSubmit}
                softDisabled={finished || guess.trim() === ""}>
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          quiet={<GiveUp onClick={handleGiveUp} over={finished} />}
          score={
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={WHO_ARE_YA_MAX}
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

export default WhoAreYa;
