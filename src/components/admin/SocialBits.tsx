/** Small shared pieces of the admin Social tab: platform icons, status marks, the message line and the window. */
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import Modal from "../ui/Modal";
import AutoHeight from "../motion/AutoHeight";
import { useBackToClose } from "../../hooks/useBackToClose";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { errorIn, fadeIn, reducedFade } from "../../motion/variants";
import { MARK_LABEL, type Mark, type Platform } from "./socialApi";

const PLATFORM_SHAPE: Record<Platform, ReactNode> = {
  tiktok: <path d="M13.5 3v11.7a3.8 3.8 0 1 1-3.8-3.8M13.5 3c.3 3 2.3 4.9 5.2 5.1" />,
  instagram: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="3.8" />
      <path d="M16.8 7.2v.01" />
    </>
  ),
  shorts: (
    <>
      <rect x="5" y="2.8" width="14" height="18.4" rx="4" />
      <path d="M10.3 9l4.6 3-4.6 3z" fill="currentColor" />
    </>
  ),
  facebook: <path d="M16.5 3.5h-1.7A3.8 3.8 0 0 0 11 7.3V21M7.5 12h8" />,
  x: <path d="M4.5 4l15 16M19.5 4l-15 16" />,
  linkedin: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <path d="M8 11v5.5M8 7.6v.01M12 16.5V11M12 13.4c0-3 4.2-3.2 4.2 0v3.1" />
    </>
  ),
  reddit: (
    <>
      <ellipse cx="12" cy="14" rx="8.2" ry="6" />
      <path d="M9 13v.01M15 13v.01M9.2 16.4c1.7 1.1 3.9 1.1 5.6 0M12 8l1-4.2 3.4.8" />
    </>
  ),
};

export function PlatformIcon({ platform, size = 18 }: { platform: Platform; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PLATFORM_SHAPE[platform]}
    </svg>
  );
}

const MARK_SHAPE: Record<Mark, ReactNode> = {
  draft: <path d="M12 12v.01" />,
  planned: <path d="M12 6.5V12l3.6 2.4" />,
  scheduled: <path d="M7 12h10M13 8l4 4-4 4" />,
  posted: <path d="M7 12.5l3.4 3.4L17 9" />,
  failed: <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />,
  skipped: <path d="M7.5 12h9" />,
  late: <path d="M12 6.5v6.2M12 17v.01" />,
};

/** A state as a sign in a circle, so it never rests on colour alone. Decorative: the word stands beside it. */
export function MarkIcon({ mark, size = 16 }: { mark: Mark; size?: number }) {
  return (
    <svg className={`so-mark is-${mark}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle className="so-mark-disc" cx="12" cy="12" r="10.5" strokeWidth="1.8" />
      {MARK_SHAPE[mark]}
    </svg>
  );
}

/** Platform + state, for the cards. The name is for screen readers; the card also says the states in words. */
export function PlatformMark({ platform, name, mark }: { platform: Platform; name: string; mark: Mark }) {
  return (
    <span className={`so-pm is-${mark}`}>
      <PlatformIcon platform={platform} size={17} />
      <MarkIcon mark={mark} size={14} />
      <span className="sr-only">{`${name}: ${MARK_LABEL[mark]}.`}</span>
    </span>
  );
}

/** A failure, right where the press was (UI-40). */
export function ErrorLine({ text }: { text: string | null }) {
  const reduce = useReducedMotionSafe();
  return (
    <AutoHeight>
      <AnimatePresence initial={false} mode="wait">
        {text && (
          <motion.p key={text} className="so-error" role="alert" variants={reduce ? reducedFade : errorIn} initial="hidden" animate="visible" exit="exit">
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}

/** Content that comes and goes with the shared fade, its box gliding (UI-22, UI-23). */
export function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  const reduce = useReducedMotionSafe();
  return (
    <AutoHeight>
      <AnimatePresence initial={false}>
        {show && (
          <motion.div variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}

/** A window of this tab: the shared Modal, closed by Escape, the backdrop and the browser's Back. */
export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  // The focus trap needs one identity for the life of the window.
  const close = useCallback(() => closeRef.current(), []);
  useBackToClose(open, close);
  return createPortal(
    <AnimatePresence>{open && <Modal key="dialog" title={title} onClose={close}>{children}</Modal>}</AnimatePresence>,
    document.body,
  );
}
