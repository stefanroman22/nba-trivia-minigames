// Pure helpers of the owner's series labeling page (views/SeriesLabeler.tsx): the order pairings are offered in,
// the picks kept in this browser, and the text the owner copies into the chat.
import { isUnsure } from "./seriesDifficulty";
import type { Difficulty, PlayoffSeries } from "../types/types";

export interface SeriesPick { level: Difficulty; note?: string }
export type SeriesPicks = Record<string, SeriesPick>;

export const LEVELS: { key: Difficulty; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "medium", label: "Medium" },
  { key: "hard", label: "Hard" },
];

/** Decade a season starts in: "1989-90" → "1980s". */
export const decadeOf = (season: string) => `${season.slice(0, 3)}0s`;

const hash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  // Final mix, so ids that differ only in their last characters still spread out.
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
};

/**
 * Every series, the ones the rule is least sure about first, then one per round × decade group in turn, so the
 * picks cover the whole range instead of the 380 first rounds. Fixed order: the same on every visit.
 */
export function offerOrder(rows: PlayoffSeries[]): PlayoffSeries[] {
  const groups = new Map<string, PlayoffSeries[]>();
  for (const r of [...rows].sort((a, b) => hash(a.match_id) - hash(b.match_id))) {
    const key = `${r.round}|${decadeOf(r.season)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const lists = [...groups].sort(([a], [b]) => hash(a) - hash(b)).map(([, list]) => list);
  const out: PlayoffSeries[] = [];
  for (let i = 0; out.length < rows.length; i++) for (const list of lists) if (list[i]) out.push(list[i]);
  return [...out.filter(isUnsure), ...out.filter((r) => !isUnsure(r))];
}

/** The text for the chat: one line per pick, `match_id E|M|H  # note`. */
export function picksText(picks: SeriesPicks): string {
  const lines = Object.keys(picks).sort().map((id) => {
    const { level, note } = picks[id];
    return `${id} ${level[0].toUpperCase()}${note ? `  # ${note.replace(/\s+/g, " ")}` : ""}`;
  });
  return `Series difficulty picks (${lines.length})\n${lines.join("\n")}\n`;
}

const STORE = "sq:label:series-winner";

export function loadPicks(): SeriesPicks {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

/** False when the browser refused to store them (private mode, full storage). */
export function savePicks(picks: SeriesPicks): boolean {
  try {
    localStorage.setItem(STORE, JSON.stringify(picks));
    return true;
  } catch {
    return false;
  }
}
