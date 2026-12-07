import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import type { ReactNode } from "react";
import AutoHeight from "../motion/AutoHeight";
import { stageEnter } from "../../motion/variants";

interface StageProps {
  /** changing this key cross-fades the stage content */
  phaseKey: string;
  children: ReactNode;
}

/** One phase of the stage. While it fades out it takes no clicks: a second press of the idle screen's
 *  Play during the fade (a double click) must not start another run (C-06). */
function StagePhase({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.div
      initial={{ opacity: 0, y: stageEnter.y }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -stageEnter.y }}
      transition={{ duration: stageEnter.duration, ease: stageEnter.ease }}
      style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: present ? undefined : "none" }}
    >
      {children}
    </motion.div>
  );
}

/** The bordered, gradient, dot-grid game shell that cross-fades between phases
 *  (idle / loading / playing / result). Content is centered and responsive.
 *  Its height glides (AutoHeight, UI-23) whenever the content's height changes — a phase
 *  swap or a game's own wait resolving — so the shell never snaps (Rule 3.2). */
export default function Stage({ phaseKey, children }: StageProps) {
  return (
    <div className="stage-shell">
      <div className="stage-dots" aria-hidden="true" />
      <AutoHeight>
        <div className="stage-inner">
          <AnimatePresence mode="wait">
            <StagePhase key={phaseKey}>{children}</StagePhase>
          </AnimatePresence>
        </div>
      </AutoHeight>
    </div>
  );
}
