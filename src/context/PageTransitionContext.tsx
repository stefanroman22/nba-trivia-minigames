"use client";
/**
 * Page-transition state + the app's navigate() function.
 *
 * Under react-router, <AnimatePresence mode="wait"> faded the old page out
 * (0.3s) before the new one faded in (0.4s). The App Router unmounts the old
 * page the moment the new one is ready, so exits can't be animated there;
 * instead navigate() flags the current page as `leaving`, src/app/template.tsx
 * plays the exit fade, and the route change is pushed once that fade is done.
 * The template mounts fresh for the new route and plays the enter fade itself.
 *
 * Every route change ends in navHistory.committed(), which puts the page where it belongs before it
 * paints: the top (or the #section) for a new page, the y it was left at for Back/Forward (UI-25).
 * That is why the router's own scrolling is always off here.
 */
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { durations } from "../motion/tokens";
import { hashId, navHistory } from "../utils/navHistory";
import { glideTo, sectionTop } from "../utils/ScrolllToSection";

/** The exit transition duration in components/motion/PageFade.tsx (durations.slow = 300 ms). */
const EXIT_MS = durations.slow * 1000;

export type NavigateFn = (to: string, opts?: { state?: unknown }) => void;

interface PageTransitionValue {
  /** True while the current page is fading out ahead of a route change. */
  leaving: boolean;
  /** False until the first client-side navigation — the first paint must not animate in. */
  hasNavigated: boolean;
  navigate: NavigateFn;
}

const Ctx = createContext<PageTransitionValue | null>(null);

export function PageTransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  // The path that is fading out. `leaving` is derived per path, so it turns false in the
  // same render the new route commits: the new template never mounts on a stale exit target.
  const [leavingFrom, setLeavingFrom] = useState<string | null>(null);
  const leaving = leavingFrom !== null && leavingFrom === pathname;
  const [hasNavigated, setHasNavigated] = useState(false);

  const exitTimer = useRef(0);

  // Runs before the first paint of the new page. A route change (ours or browser back/forward) ends any pending exit.
  useLayoutEffect(() => {
    navHistory.setSectionTop(sectionTop);
    navHistory.committed(pathname);
  }, [pathname]);
  useEffect(() => {
    pathRef.current = pathname;
    setLeavingFrom(null);
  }, [pathname]);

  // Back/Forward: the page it lands on fades in like any other, and a link pressed just before is dropped.
  useEffect(() => navHistory.onTraverse(() => {
    window.clearTimeout(exitTimer.current);
    setLeavingFrom(null);
    setHasNavigated(true);
  }), []);

  // Back from another site can bring this page back exactly as it was left, mid-fade included.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      window.clearTimeout(exitTimer.current);
      setLeavingFrom(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // Same call shape as react-router's navigate(). The `state` option is
  // accepted for source compatibility but ignored: every game page resolves
  // its game from the URL path.
  const goTo = useCallback((to: string) => {
    window.clearTimeout(exitTimer.current);
    const url = new URL(to, window.location.href);
    // An open window's history entry becomes the new page, so Back never lands on it.
    const go = () => router[navHistory.onOverlayEntry() ? "replace" : "push"](to, { scroll: false });
    if (url.pathname === pathRef.current) {
      setLeavingFrom(null); // a page change that was still fading out is dropped
      navHistory.whenSettled(() => {
        navHistory.mark();
        if (url.hash && url.search === window.location.search) {
          navHistory.openHash(to); // the entry exists before the glide starts
          glideTo(() => sectionTop(hashId(url.hash)));
        } else {
          go();
          glideTo(() => 0);
        }
      });
      return;
    }
    setHasNavigated(true);
    setLeavingFrom(pathRef.current);
    router.prefetch(to); // load the next route while the fade runs
    exitTimer.current = window.setTimeout(() => navHistory.whenSettled(() => {
      navHistory.mark();
      go();
    }), EXIT_MS);
  }, [router]);

  // A live online room or match is on this page: the question comes first, and nothing moves before its answer.
  const navigate = useCallback<NavigateFn>((to) => {
    const ask = navHistory.guarded();
    if (!ask) goTo(to);
    else if (new URL(to, window.location.href).pathname !== pathRef.current) ask(() => goTo(to));
    else glideTo(() => 0); // the page the room is on: already there
  }, [goTo]);

  const value = useMemo(() => ({ leaving, hasNavigated, navigate }), [leaving, hasNavigated, navigate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePageTransition(): PageTransitionValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePageTransition must be used within PageTransitionProvider");
  return ctx;
}
