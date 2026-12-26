import type { ReactNode } from "react";
import PageFade from "../components/motion/PageFade";

/** Fade-in/fade-out page transition: a template remounts on every route change, which plays the enter. */
export default function Template({ children }: { children: ReactNode }) {
  return <PageFade className="w-full h-full">{children}</PageFade>;
}
