// Scroll-triggered reveal wrapper. Animates children in on enter-viewport,
// respects prefers-reduced-motion, and supports staggering child <Reveal>s.
import { motion, type Variants, type HTMLMotionProps } from "framer-motion";
import { fadeInUp } from "../../motion/variants";
import { useClientMount, useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";

interface RevealProps extends HTMLMotionProps<"div"> {
  variants?: Variants;
  /** how much of the element must be visible before animating (0-1) */
  amount?: number;
  once?: boolean;
}

export default function Reveal({
  children,
  variants = fadeInUp,
  amount = 0.2,
  once = true,
  ...rest
}: RevealProps) {
  const reduce = useReducedMotionSafe();
  // Server-rendered (and hydrating) content starts visible, so the page reads without JS; the reveal
  // plays only for content mounted on the client later (a client-side navigation).
  const enter = useClientMount();

  return (
    <motion.div
      variants={variants}
      initial={reduce || !enter ? "visible" : "hidden"}
      whileInView="visible"
      viewport={{ once, amount }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
