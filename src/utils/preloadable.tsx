import { lazy, Suspense, useState, type ComponentType, type ReactNode } from "react";

type Module<P> = { default: ComponentType<P> };

export type Preloadable<P extends object> = ComponentType<P & { fallback?: ReactNode }> & {
  /** Fetches the chunk (idempotent). Rejects when the fetch fails; a later call tries again. */
  preload: () => Promise<void>;
  /** The chunk is in: a mount from now on renders with no fallback frame. */
  isLoaded: () => boolean;
};

/**
 * A code-split component that renders without a fallback frame once its chunk is in. `preload()` fetches
 * it ahead of need (when idle, on pointerdown, during a loader that is already on screen); a mount after
 * that renders the module directly. A mount before it arrives renders a `React.lazy` of the same import
 * inside a Suspense showing `fallback`. The choice is made once per mount, so a chunk landing mid-life
 * never swaps the element type (which would remount the subtree).
 *
 * A failed fetch is not remembered: `React.lazy` keeps a rejection for good, so every failure (from
 * `preload()` or from the lazy path) replaces it with a fresh `lazy()`. A later `preload()` that
 * succeeds, or a mount after the failure, therefore tries the chunk again (a tab left open across a
 * deploy has old chunk URLs that 404, and a flaky connection recovers).
 */
export function preloadable<P extends object>(load: () => Promise<Module<P>>): Preloadable<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  let LazyComponent: ComponentType<P>;
  const fetchModule = (): Promise<Module<P>> =>
    load().then(
      (mod) => { loaded = mod.default; return mod; },
      (err: unknown) => { LazyComponent = lazy(fetchModule); throw err; },
    );
  LazyComponent = lazy(fetchModule);
  const preload = () => {
    pending ??= fetchModule().then(
      () => undefined,
      (err: unknown) => { pending = null; throw err; },
    );
    return pending;
  };

  function PreloadableComponent({ fallback = null, ...props }: P & { fallback?: ReactNode }) {
    const [Loaded] = useState(() => loaded);
    // Pinned for the mount: a failure elsewhere swaps the shared one, which must not remount this tree.
    const [Lazy] = useState(() => LazyComponent);
    if (Loaded) return <Loaded {...(props as unknown as P)} />;
    return (
      <Suspense fallback={fallback}>
        <Lazy {...(props as unknown as P)} />
      </Suspense>
    );
  }

  return Object.assign(PreloadableComponent, { preload, isLoaded: () => loaded !== null });
}

/** Runs `fn` once the browser is idle (after first paint and hydration work), or after `timeout` ms at the
 *  latest. Returns a cancel function. Browsers without requestIdleCallback (Safari) fall back to a timer. */
export function whenIdle(fn: () => void, timeout = 2000): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 200);
  return () => window.clearTimeout(id);
}
