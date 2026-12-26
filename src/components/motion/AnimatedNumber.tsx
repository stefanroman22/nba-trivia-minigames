// Counts up to `value` for a satisfying score reveal. Respects reduced motion.
import { animate, motion, useMotionValue, useTransform, useReducedMotion } from "framer-motion";
import { useEffect } from "react";

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  /** Where the count starts on mount (default 0). A value already earned before mount (a resumed board)
   *  passes it here, so it shows at once instead of counting up again (Rule 5.1). */
  from?: number;
}

const AnimatedNumber = ({ value, duration = 0.9, from = 0 }: AnimatedNumberProps) => {
  const reduce = useReducedMotion();
  const mv = useMotionValue(from);
  const rounded = useTransform(mv, (v) => Math.round(v).toLocaleString("en-US"));

  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration, ease: [0.22, 1, 0.36, 1] });
    return controls.stop;
  }, [value, duration, reduce, mv]);

  return <motion.span>{rounded}</motion.span>;
};

export default AnimatedNumber;
