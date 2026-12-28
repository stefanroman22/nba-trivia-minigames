import { motion, type HTMLMotionProps } from "framer-motion";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import AppLink from "../AppLink";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const MotionLink = motion.create(AppLink) as unknown as typeof motion.button;

export interface ButtonProps extends HTMLMotionProps<"button"> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  /** Looks and reads as disabled (aria-disabled) but still receives the press, so the caller can
   *  explain why nothing happened instead of ignoring the click (e.g. "Close or finish current game first."). */
  blocked?: boolean;
  /** Disabled for the player but still focusable: looks and reads like `blocked`, and the press does
   *  nothing (no `onClick`). Use it instead of `disabled` when the button can turn off while it holds
   *  keyboard focus (a `disabled` button drops the focus to the page). */
  softDisabled?: boolean;
  /** The button only leads to this page of the app: a real link (crawlable, a modified click opens a tab), same look and press. */
  href?: string;
}

/**
 * Design-system button. Hover lifts it, a click presses it "forward" (scale
 * down + spring back) for tactile feedback that also works on touch/keyboard.
 */
export default function Button({
  variant = "primary",
  size = "md",
  block = false,
  className = "",
  children,
  disabled,
  blocked = false,
  softDisabled = false,
  onClick,
  href,
  ...rest
}: ButtonProps) {
  // Hydration-safe: null (not "reduced") until hydrated, so the first client render matches the server HTML.
  const reduce = useReducedMotionSafe();
  const inert = blocked || softDisabled;
  const interactive = !reduce && !disabled && !inert;

  const Tag = href ? MotionLink : motion.button;

  return (
    <Tag
      {...(href ? { href } : null)}
      className={`btn btn-${variant} btn-${size}${block ? " btn-block" : ""}${inert ? " is-blocked" : ""}${className ? " " + className : ""}`}
      disabled={disabled}
      aria-disabled={inert || undefined}
      whileHover={interactive ? { y: -2 } : undefined}
      whileTap={interactive ? { scale: 0.95, y: 0 } : undefined}
      transition={{ type: "spring", stiffness: 520, damping: 30 }}
      {...rest}
      onClick={softDisabled ? undefined : onClick}
    >
      {children}
    </Tag>
  );
}
