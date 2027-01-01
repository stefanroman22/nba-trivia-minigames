import { useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "framer-motion";
import "../../styles/GameReel.css";
import { fadeIn } from "../../motion/variants";
import { ONLINE_GAMES } from "../../utils/onlineAsk";
import { REEL_BUILD_MS, REEL_ROLL_MS } from "../../utils/onlineWire";
import type { ReelStage } from "../../hooks/useReel";

/** Names that go by before the game itself. */
const PASSING = 8;
const NAMES = ONLINE_GAMES.map((g) => g.name);

/** The names that go by, none twice in a row and never the one it ends on. */
function passing(final: string): string[] {
  const pool = NAMES.filter((n) => n !== final);
  const out: string[] = [];
  while (out.length < PASSING) {
    const left = pool.filter((n) => !out.slice(-3).includes(n));
    out.push(left[Math.floor(Math.random() * left.length)]);
  }
  return out;
}

/** A random game made known (Stefan, 2026-12-31): its box builds itself from the middle, then names roll by like a wheel
 *  and only the last one stays. As wide as the longest name, so nothing around it moves. Screen readers get the game once it has landed. */
export default function GameReel({ name, stage }: { name: string; stage: ReelStage }) {
  const reduce = useReducedMotion();
  const [before] = useState(() => passing(name));
  const rolls = stage !== "landed" && !reduce;
  // Mounted after its end (a reload): only the game, no way there.
  const [strip] = useState(rolls);
  return (
    <span className={`reel font-display is-${stage}`} style={{ "--reel-build": `${REEL_BUILD_MS}ms` } as CSSProperties}>
      <span className="reel-in" aria-hidden="true">
        {NAMES.map((n) => <span key={n} className="reel-size">{n}</span>)}
        {strip ? (
          <span className="reel-strip" style={{ "--reel-n": PASSING, "--reel-ms": `${REEL_ROLL_MS}ms` } as CSSProperties}>
            {[...before, name].map((n, i) => <span key={i} className="reel-name">{n}</span>)}
          </span>
        ) : (
          <motion.span className="reel-name" variants={fadeIn} initial={reduce ? "hidden" : false} animate={stage === "wait" || stage === "build" ? "hidden" : "visible"}>{name}</motion.span>
        )}
      </span>
      {stage === "landed" && <span className="sr-only">{name}</span>}
    </span>
  );
}
