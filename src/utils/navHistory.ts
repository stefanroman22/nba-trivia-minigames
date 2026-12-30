/**
 * The one owner of browser history in the app (rule UI-25): where a page was scrolled to, and Back
 * closing an open window before it leaves the page. Framework-free: PageTransitionContext tells it when
 * a page has committed, the overlays register through hooks/useBackToClose or utils/Alerts.
 *
 * - Every history entry carries a key in history.state; the position of each key (the page's y, and the
 *   scrollTop of any list marked data-keep-scroll="<name>") is kept in memory and copied into the entry
 *   itself, so a reload or a return from another site has it: no web storage is used.
 * - While a window is open there is exactly one extra entry on top of its page, flagged OVERLAY and
 *   sharing the page's key. Next never sees moves between the two.
 * - A page with something live on it (an online room or match) keeps that same extra entry while it lasts, so
 *   Back stays on the page and asks first (guardPage).
 *
 * It must load before the App Router's effects run (it is imported by the root providers): Next then
 * wraps, and keeps calling, the push/replaceState installed here.
 */

const KEY = "sqKey";
const OVERLAY = "sqOverlay";
const POSITIONS = "sqPos";
const MAX_POSITIONS = 50;
/** How long a returned-to position is held against late layout, and how long to wait for a page that is still too short. */
const HOLD_MS = 1500;
const GROW_MS = 5000;
/** The page transition and its first measurements: until then only the player ends the hold. */
const SETTLE_MS = 200;
const PERSIST_MS = 400;
/** history.back() on our own entry answers with a popstate. After this long without one we go on without it
 *  (never a second back()), and for STRAY_MS more a late one is undone. */
const BACK_TIMEOUT_MS = 1000;
/** Pause before that history.back(), so a page load starting as a window closes is seen first. */
const STEP_OFF_MS = 40;
const STRAY_MS = 5000;

type EntryState = Record<string, unknown> | null;
type Overlay = { close: () => void };
/** Asks whether the player really leaves; runs `leave` once they do, and nothing when they stay. */
export type AskLeave = (leave: () => void) => void;
/** Where an entry was left: the page's y, and the scrollTop of its data-keep-scroll lists by name. */
type Position = { y: number; lists: Record<string, number> };
/** Where Back, Forward or a reload lands. `at` undefined: visited, but its position is not known. */
type Arrival = { path: string; at: Position | undefined };

/** The section an address points to ("" for none, or for an escape that does not decode). */
export const hashId = (hash: string) => {
  try { return decodeURIComponent(hash.slice(1)); } catch { return ""; }
};

const newKey = () => Math.random().toString(36).slice(2, 10);

export function createNavHistory(win: Window) {
  const { history, location } = win;
  const nativePush = history.pushState.bind(history);
  const nativeReplace = history.replaceState.bind(history);
  const read = () => history.state as EntryState;

  const positions = new Map<string, Position>(Object.entries((read()?.[POSITIONS] ?? {}) as Record<string, Position>));
  let key = (read()?.[KEY] as string | undefined) ?? newKey();
  let onOverlay = Boolean(read()?.[OVERLAY]);
  let committedPath: string | null = null;
  let arrival: Arrival | null = positions.has(key) ? { path: location.pathname, at: positions.get(key) } : null;

  const overlays: Overlay[] = [];
  let guard: { path: string; ask: AskLeave } | null = null;
  const guarded = () => (guard?.path === location.pathname ? guard.ask : null);
  const traverseListeners = new Set<() => void>();
  let waiters: (() => void)[] = [];
  let backTimer = 0; // set while our own history.back() is on its way
  let stuck = false; // that back() never answered: its used-up entry stays on top until something replaces or reuses it
  let strayKey: string | null = null; // the page such a back() could still land on
  let stepOff = 0;
  let tick = 0;
  let persistTimer = 0;

  // ---- Scroll position of the current entry ----

  let stopHold: ((record: boolean) => void) | null = null;

  const keptLists = () => [...win.document.querySelectorAll<HTMLElement>("[data-keep-scroll]")];

  const mark = () => {
    if (arrival || stopHold) return; // not where the player put the page: keep the position we are returning to
    positions.delete(key); // re-insert: the map stays in last-used order
    positions.set(key, { y: win.scrollY, lists: Object.fromEntries(keptLists().map((el) => [el.dataset.keepScroll, el.scrollTop])) });
  };

  /** Copies the positions into the current entry, for a reload or a return from another site. */
  const persist = () => {
    const state = read();
    if (!state?.__NA || backTimer || arrival) return; // only entries the App Router can restore
    nativeReplace({ ...state, [POSITIONS]: Object.fromEntries([...positions].slice(-MAX_POSITIONS)) }, "");
  };

  /** Puts the page at `target()` now and keeps it there while late content settles. Any input ends it,
   *  and so does a scroll that is not ours or the layout's (a screen reader, find in page). */
  const holdScroll = (target: () => number | null, lists: Position["lists"] = {}) => {
    stopHold?.(false);
    const left = new Map(Object.entries(lists)); // lists not back in place yet
    const root = win.document.documentElement;
    const started = performance.now();
    let raf = 0;
    let settledHeight = 0; // the page height when it last stood at the target; 0 = not there yet
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const stop = (record: boolean) => {
      win.cancelAnimationFrame(raf);
      for (const e of inputs) win.removeEventListener(e, onInput, true);
      stopHold = null;
      if (record) mark();
    };
    function onInput() { stop(true); }
    const step = () => {
      if (left.size) for (const el of keptLists()) {
        const name = el.dataset.keepScroll as string;
        const top = left.get(name);
        if (top === undefined) continue;
        el.scrollTop = top;
        if (Math.abs(el.scrollTop - top) <= 1) left.delete(name);
      }
      const y = target();
      const off = () => y !== null && Math.abs(win.scrollY - y) > 1;
      const elapsed = performance.now() - started;
      if (off()) {
        if (settledHeight === root.scrollHeight && elapsed > SETTLE_MS) { stop(true); return; }
        win.scrollTo({ top: y as number, behavior: "instant" });
      }
      const short = off();
      settledHeight = short ? 0 : root.scrollHeight;
      if (elapsed < HOLD_MS || (short && elapsed < GROW_MS)) raf = win.requestAnimationFrame(step);
      else stop(true);
    };
    for (const e of inputs) win.addEventListener(e, onInput, { capture: true, passive: true });
    stopHold = stop;
    step();
  };
  const releaseScroll = () => stopHold?.(true);

  // The browser keeps its own restore for a reload or a return from another site (it acts before
  // hydration); inside the app the position is ours.
  const takeOverRestore = () => { history.scrollRestoration = "manual"; };

  // ---- Entries ----

  /** The app opens another address: nothing of the entry before it applies, an unfinished Back included. */
  const newPage = () => {
    key = newKey();
    onOverlay = false;
    stuck = false;
    arrival = null;
  };

  history.pushState = (data, unused, url) => {
    takeOverRestore();
    newPage();
    nativePush(data ? { ...data, [KEY]: key } : data, unused, url);
  };
  history.replaceState = (data, unused, url) => {
    // Next rebuilds the state object, so the key and flag are carried over. Another address is another page.
    if (url != null && new URL(url, location.href).href !== location.href) {
      newPage();
    }
    nativeReplace(data ? { ...data, [KEY]: key, ...(onOverlay ? { [OVERLAY]: true } : null) } : data, unused, url);
  };

  /** Makes the entry on top match what is open: one extra entry while any window is or the page is guarded, none otherwise. */
  const reconcile = () => {
    win.clearTimeout(tick);
    tick = 0;
    if (backTimer) return; // its popstate comes back here
    const wanted = overlays.length > 0 || guarded() !== null;
    if (wanted && !onOverlay) {
      takeOverRestore();
      nativePush({ ...read(), [KEY]: key, [OVERLAY]: true }, "");
      onOverlay = true;
    } else if (!wanted && onOverlay && !stuck) {
      takeOverRestore();
      backTimer = win.setTimeout(giveUpBack, BACK_TIMEOUT_MS);
      stepOff = win.setTimeout(() => history.back(), STEP_OFF_MS);
    }
  };
  // A tick later, so a drawer that opens a modal (or a modal that opens another) reuses the entry.
  const schedule = () => { if (!tick) tick = win.setTimeout(reconcile, 0); };

  // A Back under way would cancel a page load that starts right after a window closed (another site, a new
  // address). The entry then stays; loading the page again steps off it.
  win.addEventListener("beforeunload", () => win.clearTimeout(stepOff));

  function settle() {
    win.clearTimeout(stepOff);
    win.clearTimeout(backTimer);
    backTimer = 0;
    reconcile();
    if (backTimer) return;
    const run = waiters;
    waiters = [];
    for (const fn of run) fn();
  }

  function giveUpBack() {
    onOverlay = Boolean(read()?.[OVERLAY]);
    stuck = onOverlay;
    if (stuck) {
      strayKey = key;
      win.setTimeout(() => { strayKey = null; }, STRAY_MS);
    }
    settle();
  }

  const onPopState = (e: PopStateEvent) => {
    const state = read();
    const landedKey = state?.[KEY] as string | undefined;
    const landedOverlay = Boolean(state?.[OVERLAY]);
    const stray = strayKey !== null && landedKey === strayKey; // the back() we gave up on, after all
    strayKey = null;
    stuck = false;

    if (landedKey === key) {
      // Between a page and its window entry: nothing for the router to do.
      e.stopImmediatePropagation();
      const userBack = !backTimer && !stray && onOverlay && !landedOverlay;
      onOverlay = landedOverlay;
      if (userBack) {
        const top = overlays.pop();
        if (top) top.close();
        else guarded()?.(() => whenSettled(() => history.back()));
      }
      settle(); // puts the entry back while another window is open or the page is guarded; steps off a stale one (Forward)
      return;
    }

    if (stray) {
      // Another page has opened since: stay on it.
      e.stopImmediatePropagation();
      history.forward();
      return;
    }

    mark(); // the page being left is still on screen
    stopHold?.(false);
    for (const o of overlays.splice(0)) o.close();
    key = landedKey ?? newKey();
    onOverlay = landedOverlay;
    // An entry without a key was not made here (a plain #anchor): the browser handles it.
    arrival = landedKey ? { path: location.pathname, at: positions.get(landedKey) } : null;
    for (const fn of traverseListeners) fn();
    if (arrival && arrival.path === committedPath) arrive();
    settle();
  };

  // ---- Arriving on a page ----

  let sectionTop: (id: string) => number | null = () => null;

  const arrive = (first = false) => {
    const to = arrival;
    arrival = null;
    const id = hashId(location.hash);
    const section = () => (id ? sectionTop(id) : null);
    const target = to?.at?.y ?? section() ?? 0;
    if (first) {
      // Fresh load: the browser has already placed the page. Correct it only if the player has not moved on.
      if (!to?.at && section() === null) return;
      const at = win.scrollY;
      const end = win.document.documentElement.scrollHeight - win.innerHeight;
      const slack = to?.at ? 2 : 120;
      if (at > 0 && at < end - 2 && Math.abs(at - target) > slack) return;
    }
    if (to?.at) holdScroll(() => target, to.at.lists);
    else if (section() !== null) holdScroll(section);
    else {
      stopHold?.(false);
      win.scrollTo({ top: 0, behavior: "instant" });
    }
  };

  /** A page has rendered at `path` (called before it paints): put it where it belongs. */
  const committed = (path: string) => {
    if (path === committedPath && !arrival) return; // the same page again (Fast Refresh re-runs effects)
    const first = committedPath === null;
    committedPath = path;
    // A second Back can overtake the first page: its position is not for this one.
    if (!arrival || arrival.path === path) arrive(first);
    schedule();
  };

  const whenSettled = (fn: () => void) => {
    if (!onOverlay && !backTimer) { fn(); return; }
    win.setTimeout(() => {
      reconcile();
      if (backTimer) waiters.push(fn);
      else fn();
    }, 0);
  };

  win.addEventListener("popstate", onPopState, true);
  win.addEventListener("scroll", (e) => {
    const list = (e.target as Partial<HTMLElement> | null)?.dataset; // undefined for the page itself
    if (list && !list.keepScroll) return;
    mark();
    win.clearTimeout(persistTimer);
    persistTimer = win.setTimeout(persist, PERSIST_MS);
  }, { passive: true, capture: true }); // capture: a list's scroll does not bubble
  win.addEventListener("pagehide", () => {
    mark();
    persist();
    history.scrollRestoration = "auto";
  });
  win.addEventListener("pageshow", (e) => { if (e.persisted) takeOverRestore(); });
  if (win.document.readyState === "complete") takeOverRestore();
  else win.addEventListener("load", () => win.setTimeout(takeOverRestore, 0), { once: true });

  return {
    committed,
    releaseScroll,
    /** Notes the current y before the app leaves the page. */
    mark,
    /** How an element id maps to a page y (utils/ScrolllToSection owns the measuring). */
    setSectionTop: (fn: (id: string) => number | null) => { sectionTop = fn; },
    /** Back/Forward to another entry (not one that only closed a window). Returns the unsubscribe. */
    onTraverse: (fn: () => void) => {
      traverseListeners.add(fn);
      return () => { traverseListeners.delete(fn); };
    },
    /** A window opened; `close` is what Back runs. Call the returned function when it closes. */
    registerOverlay: (close: () => void) => {
      const overlay: Overlay = { close };
      overlays.push(overlay);
      stuck = false; // it reuses the entry; closing it is a new Back
      schedule();
      return () => {
        const i = overlays.indexOf(overlay);
        if (i < 0) return;
        overlays.splice(i, 1);
        schedule();
      };
    },
    /** Runs `fn` once a window that is just closing has given its history entry back (at once if none is). */
    whenSettled,
    /** While this lasts, leaving the page at `path` asks first: Back here, a link in navigate(). Call the returned
     *  function when it is over, and before going where the player chose to. */
    guardPage: (path: string, ask: AskLeave) => {
      const mine = { path, ask };
      guard = mine;
      stuck = false;
      schedule();
      return () => {
        if (guard !== mine) return;
        guard = null;
        schedule();
      };
    },
    /** The question to ask before leaving the page on screen, if it has one. */
    guarded,
    /** Opens a #section of the page on screen as its own entry. Called on `history` as it is now: Next has
     *  wrapped it since, and syncs its router from the call. */
    openHash: (to: string) => {
      if (new URL(to, location.href).href !== location.href) history[onOverlay ? "replaceState" : "pushState"](null, "", to);
    },
    /** True while a window's entry is on top: a navigation then replaces it instead of adding one. */
    onOverlayEntry: () => onOverlay,
  };
}

/** Null on the server only: every caller runs in an effect or an event handler. */
export const navHistory = (typeof window === "undefined" ? null : createNavHistory(window)) as ReturnType<typeof createNavHistory>;
