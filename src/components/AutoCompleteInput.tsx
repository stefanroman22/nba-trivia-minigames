import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useReducedMotionSafe } from "../hooks/useReducedMotionSafe";
import { durations, easing } from "../motion/tokens";
import { liftAboveKeyboard } from "../utils/answerKeyboard";
import { LIST_GAP, visibleBand } from "../utils/bringIntoView";

interface AutocompleteInputProps {
  placeholder?: string;
  value: string;
  setValue: (value: string) => void;
  suggestions: string[];
  onSubmit: (value: string) => void;
  /** The answer is on screen: the field dims, takes no typing and no submit, and its list closes, but it keeps
      focus, so a desktop player types straight on in the next round. Use this, never `disabled`. */
  locked?: boolean;
  /** Not this player's turn: on top of `locked` the field is really off (no focus, no keyboard) until it is. */
  disabled?: boolean;
  /** The locked answer was right, in a game whose board has no place for it: the name in the field turns green. */
  right?: boolean;
  /** The next answer needs the board first (no square picked): on touch the field lets the keyboard go when this turns
      true. Without it the field keeps the focus after an answer, ready for the next guess. */
  boardFirst?: boolean;
  /** Hidden games only: the visible games all share one look (ui.css .ac-*). */
  customStyleInput?: CSSProperties;
  customStyleSuggestion?: CSSProperties;
  // Cap the dropdown (prefix matches first) — needed for large pools like the
  // ~5k player list. Omitted = show every match (existing behavior).
  maxResults?: number;
  /** `suggestions` comes best known first (buildNameLookup): that order decides among equal matches, and a surname
      counts as much as a first name ("jordan" finds Michael Jordan first). */
  ranked?: boolean;
  /** With `ranked`: a suggestion's other names (buildNameLookup's `nicknames`). Typing one ("KD") suggests that player. */
  nicknames?: ReadonlyMap<string, readonly string[]>;
  /** What on the board the next answer is for (the picked square), or null: with a mouse the cursor goes to the field when it
      changes, so the name is typed straight on. Never on touch, where that would open the keyboard. */
  focusOn?: number | null;
}

/** Where the open list goes and how tall it may be. */
interface Placement { side: "down" | "up"; maxHeight: number }

/** Option height, before the list exists to be measured (ui.css .ac-option: 44px on touch, 42px with a mouse). */
const OPTION = { coarse: 44, fine: 42 };
/** The list opens down when it has this much room there (or all it needs). */
const ENOUGH = 200;

/** How well a name matches, best first: the whole name, the start of any of its words, somewhere inside. */
function matchTier(name: string, key: string, q: string): number {
  if (key === q) return 0;
  let at = 0;
  for (const word of name.split(/[\s-]+/)) {
    if (key.startsWith(q, at)) return 1;
    at += compact(word).length;
  }
  return 2;
}

/** Lowercase, accent-free, letters and digits only ("Karl-Anthony Towns" → "karlanthonytowns"). */
const compact = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

const isCoarse = () => window.matchMedia("(pointer: coarse)").matches;

/** Down when there is room between the field and the bottom of what the player sees (keyboard left out), else the
 *  roomier side. A list already open (`current`) stays on its side while that still has room, so it never flips
 *  under a finger. Never taller than the room, at least two rows. */
function placeList(field: Element, listHeight: number, current?: Placement): Placement {
  const band = visibleBand();
  const box = field.getBoundingClientRect();
  const row = isCoarse() ? OPTION.coarse : OPTION.fine;
  const room = { down: band.bottom - box.bottom - LIST_GAP, up: box.top - band.top - LIST_GAP };
  const enough = Math.min(listHeight, ENOUGH);
  const side = current && room[current.side] >= enough ? current.side
    : room.down >= enough || room.down >= room.up ? "down" : "up";
  // 5 rows + the border.
  return { side, maxHeight: Math.max(2 * row + 2, Math.min(room[side], 5 * row + 2)) };
}

export default function AutocompleteInput({
  placeholder,
  value,
  setValue,
  suggestions,
  onSubmit,
  locked = false,
  disabled = false,
  right = false,
  boardFirst = false,
  customStyleInput,
  customStyleSuggestion,
  maxResults,
  ranked = false,
  nicknames,
  focusOn = null,
}: AutocompleteInputProps) {
  const [localSuggestions, setSuggestionList] = useState<string[]>([]);
  // Keyboard-highlighted option (-1 = none); DOM focus stays in the input (aria-activedescendant).
  const [highlight, setHighlight] = useState(-1);
  // Pointer-hovered option: styling only, so a resting mouse never hijacks Enter.
  const [hover, setHover] = useState(-1);
  const [placement, setPlacement] = useState<Placement>({ side: "down", maxHeight: 5 * OPTION.fine + 2 });
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const reduce = useReducedMotionSafe();

  const setLocalSuggestions = (next: string[]) => {
    setSuggestionList(next);
    setHighlight(-1);
    setHover(-1);
  };
  const close = () => setLocalSuggestions([]);

  // The game cleared the field (an answer went in) or locked it: the list goes with it, in the same render.
  if (localSuggestions.length > 0 && (locked || value === "")) close();
  const open = localSuggestions.length > 0 && !locked && value !== "";

  // Each suggestion's compact key, computed once per list instead of on every keystroke: with the ~5k player
  // list the per-input normalisation alone was a > 100 ms long animation frame on phones.
  const keyed = useMemo(
    () => (suggestions || []).filter((s) => typeof s === "string").map((s) => ({ s, k: compact(s), a: (nicknames?.get(s) ?? []).map(compact) })),
    [suggestions, nicknames]
  );

  // Keep the highlighted option visible inside the scrollable list (the list alone, never the page).
  useEffect(() => {
    const list = listRef.current;
    const option = highlight >= 0 ? document.getElementById(`${listId}-${highlight}`) : null;
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }, [highlight, listId]);

  // While open: a press anywhere else closes it (Confirm included: its click still submits), and it follows the
  // room there is as the page scrolls or the keyboard comes and goes.
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) return;
      setSuggestionList([]);
      setHighlight(-1);
      setHover(-1);
    };
    let raf = 0;
    const follow = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const field = inputRef.current;
        const list = listRef.current;
        if (!field || !list) return;
        setPlacement((prev) => {
          const next = placeList(field, list.scrollHeight + 2, prev);
          return next.side === prev.side && Math.abs(next.maxHeight - prev.maxHeight) < 1 ? prev : next;
        });
      });
    };
    follow(); // the real height, now that the options are laid out (a wrapped name is taller than one row)
    const vv = window.visualViewport;
    document.addEventListener("pointerdown", onPress, true);
    window.addEventListener("scroll", follow, { passive: true });
    window.addEventListener("resize", follow);
    vv?.addEventListener("resize", follow);
    vv?.addEventListener("scroll", follow);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("scroll", follow);
      window.removeEventListener("resize", follow);
      vv?.removeEventListener("resize", follow);
      vv?.removeEventListener("scroll", follow);
    };
  }, [open, localSuggestions]);

  // The answer is in and shows on the board: the phone's keyboard makes room for it (the row goes back under it).
  const letGo = locked || boardFirst;
  useEffect(() => { if (letGo && isCoarse()) inputRef.current?.blur(); }, [letGo]);

  // Set here, not as a prop: a field that is switched off while it has the focus sends no blur, and the keyboard's way down
  // (liftAboveKeyboard) starts with that.
  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    if (disabled) field.blur();
    field.disabled = disabled;
  }, [disabled]);

  useEffect(() => { if (focusOn !== null && !isCoarse()) inputRef.current?.focus({ preventScroll: true }); }, [focusOn]);

  // The keyboard moves the answer row, and the page only where that row would cover the board.
  useEffect(() => (inputRef.current ? liftAboveKeyboard(inputRef.current) : undefined), []);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value;
    setValue(inputValue);

    // Filter suggestions based on input (guard against non-string entries). Compared without accents, spaces and
    // punctuation, so "jokic" finds "Nikola Jokić" and "karl anthony" finds "Karl-Anthony Towns".
    const q = inputValue.trim().length >= 2 ? compact(inputValue) : "";
    const nick = (e: (typeof keyed)[number]) => ranked && e.a.some((x) => x.startsWith(q));
    let matches = q ? keyed.filter((e) => e.k.includes(q) || nick(e)) : [];
    if (ranked) {
      const tiers: (typeof keyed)[] = [[], [], []];
      // A nickname typed whole is as good as the whole name, its start as good as the start of a word.
      matches.forEach((e) => tiers[Math.min(e.k.includes(q) ? matchTier(e.s, e.k, q) : 2, e.a.includes(q) ? 0 : nick(e) ? 1 : 2)].push(e));
      matches = tiers.flat();
    } else if (maxResults && maxResults > 0) {
      // Prefer prefix matches, then shorter (closer) names, then cap — keeps
      // the dropdown tight and relevant for large pools.
      matches.sort((a, b) => {
        const ap = a.k.startsWith(q) ? 0 : 1;
        const bp = b.k.startsWith(q) ? 0 : 1;
        return ap !== bp ? ap - bp : a.s.length - b.s.length;
      });
    }
    const next = (maxResults && maxResults > 0 ? matches.slice(0, maxResults) : matches).map((e) => e.s);
    // Placed before it shows, so it enters from the right side.
    if (next.length > 0) {
      const height = next.length * (isCoarse() ? OPTION.coarse : OPTION.fine) + 2;
      setPlacement((prev) => placeList(e.target, height, open ? prev : undefined));
    }
    setLocalSuggestions(next);
  };

  const pick = (s: string) => {
    setValue(s);
    close();
  };
  const shift = reduce ? 0 : placement.side === "down" ? -6 : 6;

  return (
    <div
      ref={rootRef}
      className="ac"
      onBlur={(e) => { if (open && !(e.relatedTarget instanceof Node && rootRef.current?.contains(e.relatedTarget))) close(); }}
    >
      <input
        ref={inputRef}
        type="text"
        className={`ac-input${locked ? " is-locked" : ""}${right ? " is-right" : ""}`}
        placeholder={placeholder}
        value={value}
        onChange={handleChange}
        readOnly={locked}
        aria-disabled={locked || undefined}
        style={customStyleInput}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && highlight >= 0 ? `${listId}-${highlight}` : undefined}
        autoComplete="off"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && open) {
            e.preventDefault();
            setHighlight((h) => (h >= localSuggestions.length - 1 ? 0 : h + 1));
            return;
          }
          if (e.key === "ArrowUp" && open) {
            e.preventDefault();
            setHighlight((h) => (h <= 0 ? localSuggestions.length - 1 : h - 1));
            return;
          }
          if (e.key === "Escape" && open) {
            e.preventDefault();
            close();
            return;
          }
          if (e.key === "Tab" && open) {
            close(); // no preventDefault — Tab still moves focus
            return;
          }
          if (e.key === "Enter") {
            if (locked) {
              e.preventDefault();
              return;
            }
            if (open && highlight >= 0) {
              e.preventDefault();
              pick(localSuggestions[highlight]);
              return;
            }
            if (value.trim() !== "") {
              // The submit may move the focus to a button; without this the same Enter would press it.
              e.preventDefault();
              onSubmit(value);
              close();
            }
          }
        }}
      />

      <AnimatePresence>
        {open && (
          <motion.div
            className={`ac-pop is-${placement.side}`}
            initial={{ opacity: 0, y: shift }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: shift, pointerEvents: "none", transition: { duration: durations.fast, ease: easing.in } }}
            transition={{ duration: durations.base, ease: easing.out }}
            // A press on the list never takes the focus from the field (the phone keyboard stays up).
            onMouseDown={(e) => e.preventDefault()}
          >
            <ul ref={listRef} id={listId} role="listbox" className="ac-list" style={{ ...customStyleSuggestion, maxHeight: placement.maxHeight }}>
              {localSuggestions.map((s, idx) => (
                <li
                  key={idx}
                  id={`${listId}-${idx}`}
                  role="option"
                  aria-selected={idx === highlight}
                  className={`ac-option${idx === highlight || idx === hover ? " is-active" : ""}`}
                  onClick={() => pick(s)}
                  onMouseEnter={() => setHover(idx)}
                  onMouseLeave={() => setHover(-1)}
                >
                  {s}
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
