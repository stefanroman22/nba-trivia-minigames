import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import Confetti from 'react-confetti'
import Button from './ui/Button'
import AnimatedNumber from './motion/AnimatedNumber'
import SwapText from './motion/SwapText'
import { resultIn } from '../motion/variants'

interface GameResultProps {
  score: number,
  maxPoints: number,
  /** Restarts and auto-launches the same game (no extra Play press). Omit to
   *  show Close game alone (Wordle, Contexto: once per day, a replay would hit the daily lock). */
  onPlayAgain?: () => void,
  /** Closes the game and returns to the generic no-game screen. */
  onClose: () => void,
  /** Opens "Report a problem" for the questions this game dealt. Omit when there are none. */
  onReport?: () => void,
  /** Shares the spoiler-free result (solo runs only); no button when absent. */
  onShare?: () => void,
  /** The Share button's current label; swaps to "Copied!" for ~1.8 s after a copy (useShareButton). */
  shareLabel?: string,
}

const SHARE_LABEL = "Share result"
/** Every label the Share button shows; SwapText reserves the widest (as ScoreActions does). */
const SHARE_STATES: readonly string[] = [SHARE_LABEL, "Copied!"]

function GameResult({ score, maxPoints, onPlayAgain, onClose, onReport, onShare, shareLabel = SHARE_LABEL }: GameResultProps) {
  const reduce = useReducedMotion();
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const update = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const won = score > 0;
  const perfect = maxPoints > 0 && score >= maxPoints;
  const unscored = maxPoints <= 0; // opinion games (Who Would Win): no points to report
  const title = unscored ? "Thanks for voting!" : perfect ? "Perfect game!" : won ? "Nice run!" : "Good try!";
  const message = unscored
    ? "Your votes are in the community split. Run it back for a fresh set of matchups."
    : perfect
    ? "Flawless."
    : won
      ? "Solid hoops IQ. Run it back to beat your score."
      : "No points this round. Shake it off and try again.";

  return (
    <div style={{ position: "relative", width: "100%", maxWidth: 440, margin: "0 auto" }}>
      {won && !reduce && size.w > 0 && (
        <Confetti
          width={size.w} height={size.h} numberOfPieces={260} recycle={false} gravity={0.25}
          colors={["#ff6a1a", "#ff8a3d", "#ffd166", "#ffffff", "#2fc762"]}
          style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 9998 }}
        />
      )}

      {/* The score is already known the instant a game ends, so there is no
          "Calculating…" beat: the result springs in right after the Stage
          cross-fade. Points are awarded in the background (MiniGame.awardPoints)
          and never gate this reveal. */}
      <motion.div
        variants={resultIn}
        initial="hidden"
        animate="visible"
        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}
      >
        <div style={{ width: 64, height: 64, borderRadius: "50%", background: won ? "var(--good-soft)" : "var(--surface3)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 4 }}>
          {won ? (
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="var(--good)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          )}
        </div>
        <h2 className="font-display" style={{ fontSize: 24 }}>{title}</h2>
        {!unscored && (
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "4px 0" }}>
            <span className="font-display tnum" style={{ fontSize: 48, color: "var(--brand)" }}><AnimatedNumber value={score} /></span>
            <span className="font-display" style={{ fontSize: 20, color: "var(--muted)" }}>/ {maxPoints.toLocaleString("en-US")}</span>
          </div>
        )}
        <p style={{ fontSize: 13.5, color: "var(--muted)", maxWidth: 300, lineHeight: 1.5 }}>{message}</p>
        {/* With Share result the row becomes a grid: Play again and Close game keep their side-by-side
            boxes and Share result takes the full second line (three medium buttons do not fit one
            line of a phone's stage). It is there from the first frame, so nothing moves later. */}
        <div
          style={onShare
            ? { display: "grid", gridTemplateColumns: onPlayAgain ? "1fr 1fr" : "1fr", gap: 10, marginTop: 14, width: "100%" }
            : { display: "flex", gap: 10, marginTop: 14, width: "100%" }}
        >
          {onPlayAgain && <Button block autoFocus onClick={onPlayAgain}>Play again</Button>}
          <Button block autoFocus={!onPlayAgain} variant="secondary" onClick={onClose}>Close game</Button>
          {onShare && (
            <Button block variant={onPlayAgain ? "secondary" : "primary"} onClick={onShare} style={{ gridColumn: "1 / -1" }}>
              {/* reserveWidth holds the button at its widest label, so the swap never moves anything. */}
              <SwapText reserveWidth={SHARE_STATES.includes(shareLabel) ? SHARE_STATES : [...SHARE_STATES, shareLabel]}>
                {shareLabel}
              </SwapText>
            </Button>
          )}
        </div>
        {onReport && <button type="button" className="report-link" onClick={onReport}>Report a problem</button>}
      </motion.div>
    </div>
  )
}

export default GameResult
