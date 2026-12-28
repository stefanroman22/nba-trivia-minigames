// NBA Imposter — a FRIEND-ROOM-ONLY social-deduction party game (3-5 players).
// The live game is server-authoritative (multiplayer_server/src/turnGames.js):
// this renderer only draws `state.imposter` (handed in via the `turn` prop) and
// emits player moves through `onTurnAction`. It never owns game logic.
//
// Two surfaces:
//   • OUT of a room (no `multiplayer`/`turn`): an EXPLAINER screen. It never
//     scores and NEVER calls onGameEnd — there is no solo path.
//   • IN a room (`turn` present): the three server phases — clue → vote →
//     reveal — with a role/mystery strip, a ring of player cards + clue bubbles,
//     a 45s deadline bar on the active step, and the final scoreboard.
//
// Conventions borrowed from TicTacToe (the peer turn game) + PackFive: state
// derived from the prop, a shared 500ms tick for the deadline, timersRef +
// later()/clearTimers() for every delayed call, and onGameEnd fired at most once
// (endedRef guard) once the reveal is finalized.
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useSelector } from "react-redux";
import AutocompleteInput from "../components/AutoCompleteInput";
import SubmitGuessPopup from "../components/SubmitGuessPopUp";
import { Button, GameFrame, ProgressBar, Spinner } from "../components/ui";
import { playerKey, useMultiplayer } from "../context/MultiplayerContext";
import type { RootState } from "../store";
import type { ImposterQuestion, OnGameEnd } from "../types/types";
import { imposterReview } from "../utils/turnReview";
import { keyboardFocus } from "../utils/keyboardFocus";
import "../styles/ImposterGame.css";

const CLUE_LIMIT = 30; // matches the server's clue slice
const STEP_SECONDS = 45; // IMPOSTER_STEP_MS on the server → the deadline bar span

/** One recorded clue in turn order (frozen contract #6). */
export interface ImposterClue {
  uid: string;
  text: string;
}

/** Per-uid imposter turn state broadcast by the server (redacted per viewer). */
export interface ImposterState {
  phase: "clue" | "vote" | "reveal";
  round: number;
  order: string[];
  clues: ImposterClue[];
  votes: Record<string, string>;
  mysteryPlayer: { full_name: string; person_id: number | null } | null;
  imposterUid: string | null;
  scores: Record<string, number>;
  turnUid: string | null;
  deadlineTs: number | null;
  youAreImposter: boolean;
  caught: boolean | null;
  awaitingGuess: boolean;
  imposterGuess: string | null;
  guessCorrect: boolean | null;
}

/** A move the client emits; the server validates + re-broadcasts. */
type ImposterAction =
  | { type: "clue"; text: string }
  | { type: "vote"; targetUid: string }
  | { type: "guess"; playerName: string };

export interface ImposterGameProps {
  gameInfo: ImposterQuestion[];
  onGameEnd: OnGameEnd;
  turn?: unknown; // present in a room: the server's per-uid ImposterState
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
}

interface Seat {
  uid: string;
  name: string;
  photo?: string | null;
  isSelf: boolean;
}

/** Initials fallback avatar — no network, never breaks the card. */
function SeatAvatar({ seat }: { seat: Seat }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [seat.photo]);
  const initials = (seat.name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  if (seat.photo && !failed) {
    return (
      <img
        className="imp-av"
        src={seat.photo}
        alt=""
        onError={() => setFailed(true)}
        draggable={false}
      />
    );
  }
  return (
    <span className="imp-av imp-av--initials" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

/** The reveal: who the imposter was, their steal guess, and the scoreboard (best first).
 *  The live reveal phase and the answer review both render it. */
export function ImposterReveal({ imposterName, imposterGuess, guessCorrect, seats, panelRef }: {
  imposterName: string;
  imposterGuess: string | null;
  guessCorrect: boolean | null;
  seats: (Seat & { isImposter: boolean; score: number })[];
  /** Live game only: makes the panel focusable, for a keyboard player whose control just left. */
  panelRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="imp-reveal" ref={panelRef} tabIndex={panelRef ? 0 : undefined}>
      <div className="imp-verdict">
        <span className="imp-verdict-name font-display">{imposterName}</span>
        <span className="imp-verdict-tag">was the Imposter</span>
        {imposterGuess != null && (
          <span className={`imp-verdict-guess font-accent${guessCorrect ? " is-right" : " is-wrong"}`}>
            Guessed “{imposterGuess}” —{" "}
            {guessCorrect ? (
              <>
                nailed it, <span className="tnum">+3</span>
              </>
            ) : (
              "missed"
            )}
          </span>
        )}
      </div>
      <ul className="imp-score">
        {seats.map((seat, i) => (
          <li
            key={seat.uid}
            className={`imp-score-row${seat.isImposter ? " is-imposter" : ""}${seat.isSelf ? " is-you" : ""}`}
          >
            <span className="imp-score-place tnum font-display">{i + 1}</span>
            <SeatAvatar seat={seat} />
            <span className="imp-score-name font-display">
              {seat.name}
              {seat.isSelf && <span className="imp-you-tag">YOU</span>}
              {seat.isImposter && <span className="imp-imp-tag">IMPOSTER</span>}
            </span>
            <span className="imp-score-num tnum">{seat.score}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ImposterGame({ gameInfo, onGameEnd, turn, onTurnAction, multiplayer }: ImposterGameProps) {
  const isRoom = multiplayer === true;
  const state = (turn ?? null) as ImposterState | null;
  const reduce = useReducedMotion();

  const { mp } = useMultiplayer();
  const user = useSelector((s: RootState) => s.user.user);
  const selfUid = playerKey(user);

  const [clueText, setClueText] = useState("");
  const [guessText, setGuessText] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [showPopup, setShowPopup] = useState(false);
  const [popup, setPopup] = useState({ text: "", color: "" });

  const endedRef = useRef(false);
  // The control a keyboard player last pressed (null after a mouse or touch press).
  const pressedRef = useRef<HTMLElement | null>(null);
  const selfCardRef = useRef<HTMLButtonElement>(null);
  const revealRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => {
    timersRef.current.push(setTimeout(fn, ms));
  };
  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  const flashPopup = (text: string, color: string) => {
    setPopup({ text, color });
    setShowPopup(true);
    later(() => setShowPopup(false), 1400);
  };

  // Shared half-second tick drives the deadline countdown/bar.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  // Unmount: cancel any pending onGameEnd / popup timers.
  useEffect(() => () => clearTimers(), []);

  // A fresh phase or turn means the last local input is stale — clear it.
  useEffect(() => {
    setClueText("");
    setGuessText("");
  }, [state?.phase, state?.turnUid]);

  // The server's next state removes the clue row, the ring or the guess row. When the pressed control went
  // with it, hand the focus on: to the player's own card, then to the reveal (its guess field if it has one).
  useEffect(() => {
    const pressed = pressedRef.current;
    if (!pressed || pressed.isConnected || document.activeElement !== document.body) return;
    const reveal = revealRef.current;
    const target = reveal ? (reveal.closest(".gf")?.querySelector("input") ?? reveal) : selfCardRef.current;
    target?.focus({ preventScroll: true });
    pressedRef.current = target;
  }, [state?.phase, state?.turnUid, state?.awaitingGuess]);

  // Roster: map every uid the server references to a display name + avatar.
  const seatByUid = useMemo(() => {
    const m = new Map<string, Seat>();
    m.set(selfUid, {
      uid: selfUid,
      name: user?.username || "You",
      photo: user?.profile_photo,
      isSelf: true,
    });
    mp.opponents.forEach((o) => {
      const uid = playerKey(o);
      if (!m.has(uid)) m.set(uid, { uid, name: o.username || "Player", photo: o.profile_photo, isSelf: false });
    });
    return m;
  }, [selfUid, user, mp.opponents]);

  const seatOf = (uid: string): Seat =>
    seatByUid.get(uid) ?? { uid, name: "Player", photo: null, isSelf: uid === selfUid };

  const suggestions = useMemo(() => gameInfo?.[0]?.names ?? [], [gameInfo]);

  // Fire onGameEnd exactly once when the reveal is finalized (no pending guess).
  const finalized = !!state && state.phase === "reveal" && !state.awaitingGuess;
  useEffect(() => {
    if (!isRoom || !finalized || endedRef.current) return;
    endedRef.current = true;
    const myScore = state?.scores?.[selfUid] ?? 0;
    // Answer review: the reveal as it stands, plus every clue each player gave.
    const review = state ? imposterReview(state, seatOf) : undefined;
    later(() => onGameEnd?.(myScore, { review }), 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRoom, finalized]);

  // ---------- OUT OF A ROOM → EXPLAINER (never scores) ----------
  // The rules card is still a game surface, so it goes in <GameFrame> like every
  // other screen — same width, same top offset, same distance to Exit.
  if (!isRoom) {
    return (
      <GameFrame>
        <GameFrame.Status left={<GameFrame.Label>PARTY · 3–5 PLAYERS</GameFrame.Label>} />
        <GameFrame.Board>
      <div className="imp-explain">
        <h2 className="imp-explain-title font-display">NBA Imposter</h2>
        <p className="imp-explain-lead">
          Grab 2–4 friends and create a private room to play. There's no solo mode.
        </p>
        <ol className="imp-steps">
          <li>
            <span className="imp-step-n font-display">1</span>
            <span>Everyone gets the same mystery NBA player except one secret <strong>Imposter</strong>.</span>
          </li>
          <li>
            <span className="imp-step-n font-display">2</span>
            <span>Take turns dropping <strong>one-word clues</strong>. The Imposter has to fake it.</span>
          </li>
          <li>
            <span className="imp-step-n font-display">3</span>
            <span><strong>Vote</strong> out who you think is bluffing. Caught Imposters get one guess to steal it back.</span>
          </li>
        </ol>
        <p className="imp-explain-cta">Open “Play Online → Private room” to start a game.</p>
      </div>
        </GameFrame.Board>
        <GameFrame.Action>{null}</GameFrame.Action>
      </GameFrame>
    );
  }

  // ---------- IN A ROOM, awaiting the first server snapshot ----------
  if (!state) {
    return <Spinner label="Setting up the room…" />;
  }

  // ---------- Derived room view ----------
  const seats: Seat[] = (state.order.length ? state.order : Object.keys(state.scores)).map(seatOf);
  const isImposter = state.youAreImposter;
  const myTurn = state.phase === "clue" && state.turnUid === selfUid;
  const myVote = state.votes[selfUid] ?? null;
  const votedCount = Object.keys(state.votes).length;
  const secondsLeft = state.deadlineTs ? Math.max(0, Math.ceil((state.deadlineTs - now) / 1000)) : 0;
  const showDeadline = state.phase === "clue" || state.phase === "vote";

  // Latest clue per uid (bubbles show the most recent word each player gave).
  const lastClueByUid = new Map<string, string>();
  state.clues.forEach((c) => lastClueByUid.set(c.uid, c.text));

  // Status-row descriptor — the phase, as plain uppercase text (no pill).
  const phaseLabel =
    state.phase === "clue"
      ? (
          <>
            CLUE ROUND <span className="tnum">{Math.min(state.round, 2)}</span> OF{" "}
            <span className="tnum">2</span>
          </>
        )
      : state.phase === "vote"
        ? "VOTE OUT THE IMPOSTER"
        : "THE REVEAL";

  // Role / mystery strip → GameFrame.Prompt (eyebrow + title) plus one muted sub-line.
  const imposterView = isImposter && state.phase !== "reveal";
  const roleEyebrow = imposterView
    ? "Your secret"
    : state.phase === "reveal"
      ? "The mystery player was"
      : "Mystery player";
  const roleTitle = imposterView ? "YOU ARE THE IMPOSTER" : (state.mysteryPlayer?.full_name ?? "—");
  const roleSub = imposterView
    ? "Bluff a clue and blend in."
    : state.phase !== "reveal"
      ? "Everyone sees this except the imposter."
      : null;

  const turnLabel =
    state.phase === "clue"
      ? myTurn
        ? "Your turn."
        : `${seatOf(state.turnUid ?? "").name} is cluing…`
      : state.phase === "vote"
        ? myVote
          ? "Vote locked."
          : "Tap a player to cast your vote"
        : state.caught
          ? "Imposter caught!"
          : "The imposter got away…";

  const emit = (action: ImposterAction) => onTurnAction?.(action);

  const submitClue = () => {
    if (!myTurn) return;
    const text = clueText.trim().slice(0, CLUE_LIMIT);
    if (!text) return;
    pressedRef.current = keyboardFocus();
    emit({ type: "clue", text });
    setClueText("");
    flashPopup("Clue sent", "var(--muted)");
  };

  const castVote = (targetUid: string) => {
    if (state.phase !== "vote" || myVote || targetUid === selfUid) return;
    pressedRef.current = keyboardFocus();
    emit({ type: "vote", targetUid });
    flashPopup(`Voted ${seatOf(targetUid).name}`, "var(--muted)");
  };

  const submitGuess = (raw: string) => {
    const name = raw.trim();
    if (!name) return;
    pressedRef.current = keyboardFocus();
    emit({ type: "guess", playerName: name });
    setGuessText("");
    flashPopup("Guess locked", "var(--muted)");
  };

  const scoreboard = seats
    .map((s) => ({ seat: s, score: state.scores[s.uid] ?? 0 }))
    .sort((a, b) => b.score - a.score);

  return (
    // fill: the ring and the scoreboard are the scrollers (flex:1 1 auto + overflow-y:auto).
    <GameFrame fill>
      <GameFrame.Status
        left={<GameFrame.Label>{phaseLabel}</GameFrame.Label>}
        right={
          showDeadline ? (
            <span
              className="imp-clock tnum"
              role="timer"
              aria-label={`${secondsLeft} seconds left`}
              data-low={secondsLeft <= 10 || undefined}
            >
              0:{String(secondsLeft).padStart(2, "0")}
            </span>
          ) : null
        }
      />

      {showDeadline && <ProgressBar value={secondsLeft} max={STEP_SECONDS} />}

      <GameFrame.Prompt eyebrow={roleEyebrow} title={roleTitle} />

      {/* Main area: player ring (clue/vote) or scoreboard (reveal) */}
      <GameFrame.Board>
      <div className="imp-play">
      <div className="imp-notes" role="status">
        {roleSub && <span className="imp-role-sub">{roleSub}</span>}
        <span className="imp-turn">{turnLabel}</span>
      </div>

      {state.phase === "reveal" ? (
        <ImposterReveal
          panelRef={revealRef}
          imposterName={seatOf(state.imposterUid ?? "").name}
          imposterGuess={state.imposterGuess}
          guessCorrect={state.guessCorrect}
          seats={scoreboard.map(({ seat, score }) => ({ ...seat, isImposter: seat.uid === state.imposterUid, score }))}
        />
      ) : (
        <div className={`imp-ring imp-ring--n${seats.length}`}>
          {seats.map((seat) => {
            const clue = lastClueByUid.get(seat.uid);
            const isTurn = state.phase === "clue" && state.turnUid === seat.uid;
            const hasVoted = state.votes[seat.uid] != null;
            const votable = state.phase === "vote" && !myVote && !seat.isSelf;
            const picked = myVote === seat.uid;
            return (
              <button
                key={seat.uid}
                ref={seat.isSelf ? selfCardRef : undefined}
                type="button"
                className={`imp-card${isTurn ? " is-turn" : ""}${picked ? " is-picked" : ""}${votable ? " is-votable" : ""}`}
                aria-disabled={!votable || undefined}
                aria-label={
                  state.phase === "vote"
                    ? seat.isSelf
                      ? `${seat.name} (you)`
                      : `Vote for ${seat.name}`
                    : seat.name
                }
                onClick={() => votable && castVote(seat.uid)}
              >
                <div className="imp-card-head">
                  <SeatAvatar seat={seat} />
                  {state.phase === "vote" && hasVoted && <span className="imp-voted" aria-label="has voted">✓</span>}
                </div>
                <span className="imp-card-name font-display">
                  {seat.name}
                  {seat.isSelf && <span className="imp-you-tag">YOU</span>}
                </span>
                <AnimatePresence initial={false}>
                  {clue ? (
                    <motion.span
                      key={clue}
                      className="imp-bubble"
                      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.25 }}
                    >
                      {clue}
                    </motion.span>
                  ) : (
                    <span className="imp-bubble imp-bubble--empty">{isTurn ? "…" : ""}</span>
                  )}
                </AnimatePresence>
              </button>
            );
          })}
        </div>
      )}
      </div>
      </GameFrame.Board>

      {/* Bottom action slot — always mounted (it renders nothing when empty) */}
      <GameFrame.Action>
        {state.phase === "clue" && (
          myTurn ? (
            <GameFrame.InputRow>
              <input
                className="imp-input"
                type="text"
                maxLength={CLUE_LIMIT}
                value={clueText}
                placeholder="One-word clue…"
                aria-label="Your clue"
                onChange={(e) => setClueText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && clueText.trim()) submitClue();
                }}
                autoFocus
              />
              <Button size="sm" onClick={submitClue} softDisabled={clueText.trim() === ""}>
                Send
              </Button>
            </GameFrame.InputRow>
          ) : (
            <p className="imp-hint">Watch the clues.</p>
          )
        )}

        {state.phase === "vote" && (
          <p className="imp-hint tnum">
            {myVote ? `Vote in · ${votedCount}/${seats.length} voted` : `Tap a card to vote · ${votedCount}/${seats.length} in`}
          </p>
        )}

        {state.phase === "reveal" && (
          isImposter && state.awaitingGuess ? (
            <GameFrame.InputRow>
              <AutocompleteInput
                placeholder="Name the mystery player to steal it…"
                value={guessText}
                setValue={setGuessText}
                suggestions={suggestions}
                onSubmit={submitGuess}
                customStyleInput={{ width: "100%", maxWidth: "none", height: "44px", padding: "0 12px", fontSize: "0.85rem" }}
                customStyleSuggestion={{ fontSize: "0.8rem", maxHeight: "150px", minWidth: "100%" }}
              />
              <Button size="sm" onClick={() => submitGuess(guessText)} softDisabled={guessText.trim() === ""}>
                Guess
              </Button>
            </GameFrame.InputRow>
          ) : (
            <p className="imp-hint">
              {state.awaitingGuess ? "The imposter is guessing the mystery player…" : "Final scores are in."}
            </p>
          )
        )}
      </GameFrame.Action>

      <SubmitGuessPopup show={showPopup} text={popup.text} color={popup.color} />
    </GameFrame>
  );
}
