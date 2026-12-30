import { useContext } from "react";
import { RunEndContext } from "../context/RunEndContext";
import { focusResult } from "../utils/keyboardFocus";
import DailyStreakLine from "./DailyStreakLine";
import RankUpLine from "./RankUpLine";
import AnimatedNumber from "./motion/AnimatedNumber";
import SwapText from "./motion/SwapText";

export interface ScoreLineProps {
  /** Final score (the big number). */
  score: number;
  /** Optional win state lead-in, e.g. `WIN_LABEL` ("Got it!", "Board cleared!") — shown only on a win (`won`), so a loss can never carry one (Rule 6.3),
   *  and never a count of correct items (the board already shows them; GAME_DESIGN_CONSTRAINTS Rule 7.1). */
  label?: string;
  /** Optional "/N" cap shown after the score. */
  outOf?: number;
  /** Tint the label green (a win / perfect finish). */
  won?: boolean;
}

export interface ScoreActionsProps {
  onPlayAgain?: () => void;
  /** Closes the game and returns to the idle screen. */
  onClose?: () => void;
  /** Shares the spoiler-free result (solo runs of every visible game); no button when absent. */
  onShare?: () => void;
  /** The Share button's current label; the game swaps it to "Copied!" for ~1.8 s after a copy. */
  shareLabel?: string;
}

const SHARE_LABEL = "Share";
/** Every label the Share button shows; SwapText reserves the widest. */
const SHARE_STATES: readonly string[] = [SHARE_LABEL, "Copied!"];

/** The score line alone: optional label + the points, counted up via AnimatedNumber. */
export function ScoreLine({ score, label, outOf, won }: ScoreLineProps) {
  return (
    <div className="scorepanel-line">
      {label && won && (
        <span className="scorepanel-label" style={{ color: "var(--good)" }}>
          {label}
        </span>
      )}
      <span className="scorepanel-pts tnum">
        <span className="scorepanel-num" data-final={score.toLocaleString("en-US")}>
          <span className="scorepanel-num-live"><AnimatedNumber value={score} /></span>
        </span>
        {outOf != null ? `/${outOf.toLocaleString("en-US")}` : ""} pts
      </span>
    </div>
  );
}

/** The end of every solo run, the same two rows as after a 1v1 (OnlineMatch; owner, 2026-12-30): Play again and Change
 *  game big, under them Share, Play series and Close game. Renders nothing when no handler is given. */
export function ScoreActions({ onPlayAgain, onClose, onShare, shareLabel = SHARE_LABEL }: ScoreActionsProps) {
  const end = useContext(RunEndContext);
  const again = end.again ?? (onPlayAgain && { label: "Play again", onPlay: onPlayAgain });
  if (!again && !onClose && !onShare) return null;
  return (
    <div className="scorepanel-actions" ref={focusResult}>
      {end.series && <p className="scorepanel-note tnum">{end.series}</p>}
      <div className="om-actions">
        {again && <button type="button" className="om-btn om-btn--primary" onClick={again.onPlay}>{again.label}</button>}
        {end.onChangeGame && <button type="button" className="om-btn om-btn--secondary" onClick={end.onChangeGame}>Change game</button>}
      </div>
      <div className="om-pills">
        {onShare && !end.series && (
          <button type="button" className="om-pill" onClick={onShare}>
            {/* reserveWidth holds the button at its widest label, so the swap never moves its neighbours. */}
            <SwapText reserveWidth={SHARE_STATES.includes(shareLabel) ? SHARE_STATES : [...SHARE_STATES, shareLabel]}>
              {shareLabel}
            </SwapText>
          </button>
        )}
        {end.onSeries && <button type="button" className="om-pill" onClick={end.onSeries}>Play series</button>}
        {onClose && <button type="button" className="om-pill" onClick={onClose}>Close game</button>}
      </div>
    </div>
  );
}

export interface ScorePanelProps extends ScoreLineProps, ScoreActionsProps {
  /** Solo daily run (Wordle / Contexto): one "N days in a row" line under the score. */
  streak?: boolean;
  /** A friend's shared round: the friend's points, beside the player's own. Such a round adds no points, and says so. */
  friendScore?: number;
}

/** Who did better on a friend's round. */
function friendVerdict(score: number, friendScore: number): string {
  if (score === friendScore) return "It's a tie with your friend.";
  return score > friendScore ? "You beat your friend!" : "Your friend did better this time.";
}

/**
 * Standard end-of-game score panel for the EndSequence "score" slot, shared across
 * every answers-shown game so their end screens match: `ScoreLine` + `ScoreActions`;
 * a game that puts its result at the top of the frame renders the two halves in
 * different slots (Career Path), with `RankUpLine` under the score.
 */
export default function ScorePanel({ score, label, outOf, won, onPlayAgain, onClose, onShare, shareLabel, streak, friendScore }: ScorePanelProps) {
  return (
    <div className="scorepanel">
      {friendScore == null ? <ScoreLine score={score} label={label} outOf={outOf} won={won} /> : (
        <>
          <p className="scorepanel-verdict">{friendVerdict(score, friendScore)}</p>
          <div className="scorepanel-duel">
            <div><span className="scorepanel-label">You</span><ScoreLine score={score} outOf={outOf} /></div>
            <div><span className="scorepanel-label">Friend</span><ScoreLine score={friendScore} outOf={outOf} /></div>
          </div>
          <p className="scorepanel-note">A friend's round adds no points to your total.</p>
        </>
      )}
      <RankUpLine />
      {/* Only a scoring play counts towards the streak, so only then can a new count still arrive. */}
      {streak && <DailyStreakLine reserve={score > 0} />}
      <ScoreActions onPlayAgain={onPlayAgain} onClose={onClose} onShare={onShare} shareLabel={shareLabel} />
    </div>
  );
}
