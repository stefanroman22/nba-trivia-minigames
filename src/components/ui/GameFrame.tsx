import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import AnimatedNumber from "../motion/AnimatedNumber";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { durations, easing } from "../../motion/tokens";
import { stageEnter } from "../../motion/variants";
import { bringGameIntoView } from "../../utils/bringIntoView";

/** True when a slot was given nothing renderable. `Children.toArray` already
 *  drops null/undefined/booleans, so an empty result means "nothing to show". */
const isEmpty = (children: ReactNode) => Children.toArray(children).length === 0;

/**
 * The shared game layout. Every game renderer's root MUST be a <GameFrame>.
 *
 * Why this exists: the spec used to describe the layout in prose and each of the
 * 18 games re-implemented it, which produced 8 different root gaps and 7 different
 * widths — games that passed every static check still looked nothing alike.
 * GameFrame owns the rhythm so a game *cannot* express a different one:
 *
 *   - the root's width, max-width and 20px gap are not overridable by games
 *   - Status / Progress / Prompt are fixed slots you pass content into
 *   - Board is the ONLY free-form region (a hex grid and a 4x4 tile grid really
 *     are different; everything around them is not)
 *   - Action is the pinned bottom slot (input row, EndSequence, buttons)
 *
 * Games must not set gap/margin/padding on anything they pass in at the top level.
 */
interface GameFrameProps {
  /**
   * Fill games grow their Board to consume the stage height — use ONLY when the
   * Board genuinely scrolls internally (`overflow-y:auto`), e.g. a results feed.
   * A fixed-size board (hex grid, 3x3, 4x4) is NOT a fill game: flex:1 on a
   * non-scrolling board just strands it in dead space. See Rule 4.1.
   */
  fill?: boolean;
  children: ReactNode;
}

function GameFrame({ fill = false, children }: GameFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Rule 3.2: a frame mounting with its phase rides the Stage's (or an online screen's) entrance, whose
  // wrapper is still fully transparent at this point. A frame mounting any later (after the game's own wait,
  // e.g. a names fetch, even mid-entrance) replays that same entrance itself, so it always starts from 0
  // instead of popping in part- or fully-opaque; opacity only under reduced motion. Runs before paint.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let shown = 1;
    // Computed, not inline: motion leaves the inline start value (0) in place while its fade runs.
    for (let p = el.parentElement; p; p = p.parentElement) shown *= parseFloat(getComputedStyle(p).opacity);
    if (shown < 0.05) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = reduce ? { opacity: 0 } : { opacity: 0, transform: `translateY(${stageEnter.y}px)` };
    const to = reduce ? { opacity: 1 } : { opacity: 1, transform: "none" };
    const enter = el.animate([from, to], {
      duration: (reduce ? durations.fast : stageEnter.duration) * 1000,
      easing: `cubic-bezier(${stageEnter.ease.join(",")})`,
      fill: "backwards",
    });
    return () => enter.cancel();
  }, []);
  // Rule 4.9: a game that just mounted (start, Play again, an online round) is brought into view, once.
  useEffect(() => (ref.current ? bringGameIntoView(ref.current) : undefined), []);
  return <div ref={ref} className={`gf${fill ? " gf--fill" : ""}`}>{children}</div>;
}

/**
 * Top row, three fixed places (Rule 4.2c): `left` = progress (`ROUND 1/5`), `center` = lives
 * (`GameFrame.Lives`) or a clock, `right` = the number (`GameFrame.Score`). The center item sits on the
 * frame's centre line whatever the sides measure, and nothing in the row wraps.
 *
 * Empty slots are NOT rendered. That matters for alignment: a lone left label
 * centres itself, while a lone right group stays right-aligned (see the
 * `:only-child` rules in ui.css). Rendering an empty span instead would leave a
 * zero-width element plus the row's 14px gap, which pins the lone label to the
 * left edge and offsets any centring attempt by half the gap.
 */
function Status({ left, center, right }: { left?: ReactNode; center?: ReactNode; right?: ReactNode }) {
  const hasLeft = !isEmpty(left);
  const hasCenter = !isEmpty(center);
  const hasRight = !isEmpty(right);
  return (
    <div className={`gf-status${hasCenter ? " gf-status--three" : ""}`}>
      {hasLeft && <span className="gf-status-left">{left}</span>}
      {hasCenter && <span className="gf-status-center">{center}</span>}
      {hasRight && <span className="gf-status-right">{right}</span>}
    </div>
  );
}

/** The hearts of a game with lives, for `Status`'s `center`. A lost one empties with a short wobble
 *  (none under reduced motion). */
function Lives({ left, max = 3 }: { left: number; max?: number }) {
  const reduce = useReducedMotionSafe();
  return (
    <span className="gf-lives" role="img" aria-label={`${left} lives left`}>
      {Array.from({ length: max }, (_, i) => {
        const alive = i < left;
        return (
          <motion.svg
            key={i}
            className={`gf-life${alive ? "" : " is-lost"}`}
            width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"
            initial={false}
            animate={reduce ? undefined : { scale: alive ? 1 : 0.82, rotate: alive ? 0 : [0, -14, 12, -6, 0] }}
            transition={{ duration: durations.slow, ease: easing.out }}
          >
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z" />
          </motion.svg>
        );
      })}
    </span>
  );
}

/** How long `+20` stands over the middle of the status row (ms). */
const GAIN_HOLD = 1100;

/** The `+20` of an answer that just paid: over the middle of the status row, where the level label, the hearts or the
 *  clock step aside for it (ui.css), then gone. The only effect points have (Rule 6.0). The game's own message says it to
 *  screen readers. */
function Gain({ value }: { value: number }) {
  const reduce = useReducedMotionSafe();
  const last = useRef(value);
  const [gain, setGain] = useState<{ points: number; key: number } | null>(null);
  useEffect(() => {
    const points = value - last.current;
    last.current = value;
    if (points > 0) setGain((g) => ({ points, key: (g?.key ?? 0) + 1 }));
  }, [value]);
  useEffect(() => {
    if (!gain) return;
    const t = setTimeout(() => setGain(null), GAIN_HOLD);
    return () => clearTimeout(t);
  }, [gain]);
  return (
    <span className="gf-gain-row" aria-hidden="true">
      <AnimatePresence mode="wait">
        {gain && (
          <motion.span
            key={gain.key}
            className="gf-gain tnum"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: durations.base, ease: easing.out }}
          >
            +{gain.points.toLocaleString("en-US")}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/** The standard `SCORE 120` group — same type, colour and spacing in every game.
 *  Points: the number changes at once and `+20` shows (`Gain`), one thing moving, not two. Any other
 *  number (`GUESSES LEFT`) counts to its new value on `durations.slow`. */
function Score({ value, label = "SCORE", from }: { value: number; label?: string; /** Start of the count on mount (AnimatedNumber), default 0. */ from?: number }) {
  const points = label === "SCORE";
  return (
    <span className="gf-score">
      <span className="gf-score-label">{label}</span>
      <span className="gf-score-value tnum">{points ? value.toLocaleString("en-US") : <AnimatedNumber value={value} duration={durations.slow} from={from} />}</span>
      {points && <Gain value={value} />}
    </span>
  );
}

/** `ROUND 1/5`-style left label. Uppercase, muted, fixed type. */
function Label({ children }: { children: ReactNode }) {
  return <span className="gf-status-label">{children}</span>;
}

/** Context line + question. Same 6px stack, same colours, in every game. */
function Prompt({ eyebrow, title }: { eyebrow?: ReactNode; title?: ReactNode }) {
  if (!eyebrow && !title) return null;
  return (
    <div className="gf-prompt">
      {eyebrow && <span className="gf-eyebrow">{eyebrow}</span>}
      {title && <h2 className="gf-title font-display">{title}</h2>}
    </div>
  );
}

/** The only free-form region — your board, grid, cards, feed. */
function Board({ children }: { children: ReactNode }) {
  return <div className="gf-board">{children}</div>;
}

/**
 * Bottom slot: input row, EndSequence, action buttons.
 *
 * Games split into two families and each family must be internally identical:
 *   - WITH an action (input + Confirm, or a button row) — Board sits above a real
 *     Action block, one root gap below it.
 *   - WITHOUT one (Series Winner's VS cards, Connections' tile board) — the slot
 *     renders NOTHING so it contributes no node and no root gap. Rendering an
 *     empty div here would add a phantom 20px and make the two families
 *     mis-align against each other.
 *
 * So always mount <GameFrame.Action> unconditionally and let it decide; don't
 * wrap it in your own `{cond && …}`, or the two families drift apart again.
 */
function Action({ children }: { children: ReactNode }) {
  if (isEmpty(children)) return null;
  return <div className="gf-action">{children}</div>;
}

/**
 * The standard submission row: the answer field centred on the frame, its submit
 * button hanging to the right. Every game that takes a typed answer uses this, so
 * the with-input family all share one width, one gap and one control height. Put it
 * inside <Action>. The first child is the field; every other child is an action.
 *
 * The button is never counted when centring (Rule 4.8): the row is a 3-column grid
 * whose side columns are both as wide as the actions, so the field sits on the centre
 * line. `--gf-side` (the actions' measured width) is written straight onto the row
 * by a ResizeObserver, with no re-render, and read once before first paint.
 */
function InputRow({ children }: { children: ReactNode }) {
  const [field, ...actions] = Children.toArray(children);
  const rowRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  // A press on Confirm leaves the focus in the field (onMouseDown below), so the next guess is typed straight on and a
  // phone's keyboard and page stay put. When the answer shows, AutocompleteInput lets go (`locked`, `boardFirst`).
  useLayoutEffect(() => {
    const row = rowRef.current;
    const box = actionsRef.current;
    if (!row) return;
    const setSide = () => row.style.setProperty("--gf-side", `${box ? box.offsetWidth : 0}px`);
    setSide();
    if (!box) return;
    const ro = new ResizeObserver(setSide);
    ro.observe(box);
    return () => ro.disconnect();
  }, [actions.length]);
  return (
    <div className="gf-inputrow" ref={rowRef}>
      {field}
      {actions.length > 0 && <div className="gf-inputrow-actions" ref={actionsRef} onMouseDown={(e) => e.preventDefault()}>{actions}</div>}
    </div>
  );
}

GameFrame.Status = Status;
GameFrame.Lives = Lives;
GameFrame.Score = Score;
GameFrame.Label = Label;
GameFrame.Prompt = Prompt;
GameFrame.Board = Board;
GameFrame.Action = Action;
GameFrame.InputRow = InputRow;

export default GameFrame;
