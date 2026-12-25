import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import AutocompleteInput from "../components/AutoCompleteInput";
import EndSequence, { type EndSequencePhase } from "../components/EndSequence";
import ScorePanel from "../components/ScorePanel";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { Button, GameFrame, Spinner } from "../components/ui";
import PlayerPhoto from "../components/ui/PlayerPhoto";
import SwapText from "../components/motion/SwapText";
import AutoHeight from "../components/motion/AutoHeight";
import { BACKEND_ORIGIN } from "../configurations/backend";
import { FEEDBACK, PLACEHOLDER, WIN_LABEL } from "../constants/messages";
import { fadeIn } from "../motion/variants";
import { apiFetch } from "../utils/Api";
import { useNames } from "../hooks/useNames";
import { buildNameLookup, pickGuessId } from "../utils/questions";
import { normalizeAnswer } from "../utils/answerMatch";
import { WHO_ARE_YA_MAX, whoAreYaScore } from "../utils/gameScoring";
import { guessShareText } from "../utils/shareResult";
import { useShareButton } from "../hooks/useShareButton";
import type { PlayerIndexEntry, PlayerTeamStint, OnGameEnd, WhoAreYaQuestion, NamesEntry } from "../types/types";
import type { AnswerReview } from "../types/review";
import "../styles/WhoAreYa.css";

export interface WhoAreYaProps {
  gameInfo: (WhoAreYaQuestion | PlayerIndexEntry)[];
  onGameEnd: OnGameEnd;
  onPlayAgain?: () => void;
  onClose?: () => void;
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

/** A player as this game compares him. The data can lack a position (the names list and the
 *  question payload both carry `null` for a few dozen players) and a guessed player can lack a
 *  team, so both are read as possibly missing and shown as "—", never guessed at. */
type WayaPlayer = Omit<PlayerIndexEntry, "position"> & { position: PlayerIndexEntry["position"] | null };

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

/** Franchise abbr -> conference/division (current NBA alignment). */
const TEAM_META: Record<string, { conference: "East" | "West"; division: string }> = {
  BOS: { conference: "East", division: "Atlantic" },
  BKN: { conference: "East", division: "Atlantic" },
  NYK: { conference: "East", division: "Atlantic" },
  PHI: { conference: "East", division: "Atlantic" },
  TOR: { conference: "East", division: "Atlantic" },
  CHI: { conference: "East", division: "Central" },
  CLE: { conference: "East", division: "Central" },
  DET: { conference: "East", division: "Central" },
  IND: { conference: "East", division: "Central" },
  MIL: { conference: "East", division: "Central" },
  ATL: { conference: "East", division: "Southeast" },
  CHA: { conference: "East", division: "Southeast" },
  MIA: { conference: "East", division: "Southeast" },
  ORL: { conference: "East", division: "Southeast" },
  WAS: { conference: "East", division: "Southeast" },
  DEN: { conference: "West", division: "Northwest" },
  MIN: { conference: "West", division: "Northwest" },
  OKC: { conference: "West", division: "Northwest" },
  POR: { conference: "West", division: "Northwest" },
  UTA: { conference: "West", division: "Northwest" },
  GSW: { conference: "West", division: "Pacific" },
  LAC: { conference: "West", division: "Pacific" },
  LAL: { conference: "West", division: "Pacific" },
  PHX: { conference: "West", division: "Pacific" },
  SAC: { conference: "West", division: "Pacific" },
  DAL: { conference: "West", division: "Southwest" },
  HOU: { conference: "West", division: "Southwest" },
  MEM: { conference: "West", division: "Southwest" },
  NOP: { conference: "West", division: "Southwest" },
  SAS: { conference: "West", division: "Southwest" },
};

export type ChipState = "hit" | "close" | "miss" | "na";
export interface ChipVal { text: string; state: ChipState; arrow?: "up" | "down" }
export interface FeedbackRow {
  key: string;          // person_id — stable list key
  name: string;
  correct: boolean;
  conf: ChipVal; div: ChipVal; team: ChipVal;
  pos: ChipVal; age: ChipVal; jersey: ChipVal; draft: ChipVal;
}

/** Current team = stint with the greatest start_year (contract: last stint); null with no stint. */
const currentTeam = (p: WayaPlayer): PlayerTeamStint | null =>
  p.teams.length ? p.teams.reduce((a, b) => (b.start_year >= a.start_year ? b : a), p.teams[0]) : null;

const posFamily = (pos: PlayerIndexEntry["position"]) => new Set(pos.split("-"));
const familiesOverlap = (a: PlayerIndexEntry["position"], b: PlayerIndexEntry["position"]) =>
  [...posFamily(a)].some((x) => posFamily(b).has(x));

const THIS_YEAR = new Date().getFullYear();
const ageOf = (p: WayaPlayer) => (p.birth_year == null ? null : THIS_YEAR - p.birth_year);

/** Numeric chip: exact=hit, |diff|<=closeWithin=close, arrow points toward the mystery value. */
function numChip(guessVal: number | null, mysteryVal: number | null, closeWithin: number): ChipVal {
  if (guessVal == null || mysteryVal == null) {
    return { text: guessVal == null ? "—" : String(guessVal), state: "na" };
  }
  const diff = mysteryVal - guessVal;
  if (diff === 0) return { text: String(guessVal), state: "hit" };
  return {
    text: String(guessVal),
    state: Math.abs(diff) <= closeWithin ? "close" : "miss",
    arrow: diff > 0 ? "up" : "down",
  };
}

function buildFeedback(guess: WayaPlayer, mystery: WayaPlayer): FeedbackRow {
  const g = currentTeam(guess);
  const m = currentTeam(mystery);
  const gMeta = g ? TEAM_META[g.abbr] : undefined;
  const mMeta = m ? TEAM_META[m.abbr] : undefined;
  const confState: ChipState =
    !gMeta || !mMeta ? "na" : gMeta.conference === mMeta.conference ? "hit" : "miss";
  const divState: ChipState =
    !gMeta || !mMeta ? "na" : gMeta.division === mMeta.division ? "hit" : "miss";
  // A missing position on either side cannot be compared: "na", like a missing age or number.
  const posState: ChipState =
    guess.position == null || mystery.position == null ? "na"
    : guess.position === mystery.position ? "hit"
    : familiesOverlap(guess.position, mystery.position) ? "close" : "miss";

  let draftChip: ChipVal;
  if (guess.draft == null && mystery.draft == null) draftChip = { text: "Undrafted", state: "hit" };
  else if (guess.draft == null || mystery.draft == null)
    draftChip = { text: guess.draft == null ? "Undrafted" : String(guess.draft.year), state: "miss" };
  else draftChip = numChip(guess.draft.year, mystery.draft.year, 3);

  return {
    key: String(guess.person_id),
    name: guess.full_name,
    correct: guess.person_id === mystery.person_id,
    conf: { text: gMeta?.conference ?? "—", state: confState },
    div: { text: gMeta?.division ?? "—", state: divState },
    team: !g || !m ? { text: g?.abbr ?? "—", state: "na" } : { text: g.abbr, state: g.abbr === m.abbr ? "hit" : "miss" },
    pos: { text: guess.position ?? "—", state: posState },
    age: numChip(ageOf(guess), ageOf(mystery), 2),
    jersey: numChip(guess.jersey, mystery.jersey, 5),
    draft: draftChip,
  };
}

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

function WhoAreYa({ gameInfo, onGameEnd, onPlayAgain, onClose }: WhoAreYaProps) {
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
    // Solo only (the shell passes onClose; an online match does not): online, leaving
    // the match or the host's restart must not submit a round that is gone.
    pendingEndRef.current = onClose ? end : null;
    setBottomPhase("loader");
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
      flashPopup(FEEDBACK.correct(finalScore), "var(--good)");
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
  // Spoiler-free share (solo only: the shell passes onClose; an online match does not): how many
  // guesses it took, never a name or a clue.
  const onShare = endState && onClose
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
                onClick={() => setHidePhoto((h) => !h)} disabled={finished}>
                <SwapText reserveWidth={["Hide photo", "Show photo"]}>{hidePhoto ? "Show photo" : "Hide photo"}</SwapText>
              </Button>
            </div>
          </div>

          {/* Reveal card + feed share one fixed-height box (RULE 6.2): the reveal that
              mounts on the game-ending guess takes exactly one row's height from the feed
              (AutoHeight glides it open), so the stage never grows at the end and the feed
              still shows whole rows. */}
          <div className="waya-trail">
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

            {/* Feedback rows — newest on top. Always mounted (RULE 6.2): mounting it on the
                first guess grew the whole stage. It fills .waya-trail and scrolls inside. A muted
                hint fills the empty band and fades out (popLayout, out of flow) when the first row lands. */}
            <div ref={feedRef} className="waya-feed" role="log" aria-label="Guess feedback">
              <AnimatePresence initial={false} mode="popLayout">
                {rows.length === 0 && (
                  <motion.p key="empty" className="waya-feed-empty" variants={fadeIn}
                    initial="hidden" animate="visible" exit="exit">
                    Each guess shows how close you are.
                  </motion.p>
                )}
                {rows.map((r) => (
                  <motion.div
                    key={r.key}
                    className={`waya-row${r.correct ? " is-correct" : ""}`}
                    initial={reduce ? false : { opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25 }}
                  >
                    <WayaRowBody row={r} />
                  </motion.div>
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
                locked={finished}
              />
              <Button size="md" aria-label="Confirm guess" onClick={handleGuessSubmit}
                disabled={finished || guess.trim() === ""}>
                Confirm
              </Button>
            </GameFrame.InputRow>
          }
          score={
            <ScorePanel
              score={endState?.score ?? 0}
              outOf={WHO_ARE_YA_MAX}
              label={endState?.won ? WIN_LABEL.answer : undefined}
              won={endState?.won}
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
