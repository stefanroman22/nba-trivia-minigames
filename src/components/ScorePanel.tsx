import { Button } from "./ui";
import AnimatedNumber from "./motion/AnimatedNumber";
import SwapText from "./motion/SwapText";

export interface ScoreLineProps {
  /** Final score (the big number). */
  score: number;
  /** Optional win state lead-in, e.g. "Board cleared!", "That's him!" — shown only on a win (`won`), so a loss can never carry one (Rule 6.3),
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

const SHARE_LABEL = "Share result";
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
        <span className="scorepanel-num" data-final={score.toLocaleString()}>
          <span className="scorepanel-num-live"><AnimatedNumber value={score} /></span>
        </span>
        {outOf != null ? `/${outOf.toLocaleString()}` : ""} pts
      </span>
    </div>
  );
}

/** Share result | Play again | Close game, left to right; renders nothing when no handler is given. */
export function ScoreActions({ onPlayAgain, onClose, onShare, shareLabel = SHARE_LABEL }: ScoreActionsProps) {
  if (!onPlayAgain && !onClose && !onShare) return null;
  return (
    <div className="scorepanel-actions">
      {onShare && (
        // Beside Play again it is neutral like Close game, so the row keeps one orange button; alone with
        // Close game (the daily Wordle / Contexto) it stays the primary action.
        <Button size="sm" variant={onPlayAgain ? "secondary" : "primary"} onClick={onShare}>
          {/* reserveWidth holds the button at its widest label, so the swap never moves the buttons beside it. */}
          <SwapText reserveWidth={SHARE_STATES.includes(shareLabel) ? SHARE_STATES : [...SHARE_STATES, shareLabel]}>
            {shareLabel}
          </SwapText>
        </Button>
      )}
      {onPlayAgain && <Button size="sm" onClick={onPlayAgain}>Play again</Button>}
      {onClose && <Button size="sm" variant="secondary" onClick={onClose}>Close game</Button>}
    </div>
  );
}

/**
 * Standard end-of-game score panel for the EndSequence "score" slot, shared across
 * every answers-shown game so their end screens match: `ScoreLine` + `ScoreActions`;
 * a game that puts its result at the top of the frame renders the two halves in
 * different slots (Career Path).
 */
export default function ScorePanel({ score, label, outOf, won, onPlayAgain, onClose, onShare, shareLabel }: ScoreLineProps & ScoreActionsProps) {
  return (
    <div className="scorepanel">
      <ScoreLine score={score} label={label} outOf={outOf} won={won} />
      <ScoreActions onPlayAgain={onPlayAgain} onClose={onClose} onShare={onShare} shareLabel={shareLabel} />
    </div>
  );
}
