// Who Are Ya's chip feedback: how a guessed player compares with the mystery one (src/Game Renderers/WhoAreYa.tsx).
// Pure, so scripts/test-who-are-ya.mjs can test it.
import type { PlayerIndexEntry, PlayerTeamStint } from "../types/types";

/** A player as this game compares him. The data can lack a position (the names list and the
 *  question payload both carry `null` for a few dozen players) and a guessed player can lack a
 *  team, so both are read as possibly missing and shown as "—", never guessed at. */
export type WayaPlayer = Omit<PlayerIndexEntry, "position"> & { position: PlayerIndexEntry["position"] | null };

/** Franchise abbr -> conference/division (current NBA alignment). */
const TEAM_META: Record<string, { conference: "East" | "West"; division: string }> = {
  BOS: { conference: "East", division: "Atlantic" },
  BKN: { conference: "East", division: "Atlantic" },
  NYK: { conference: "East", division: "Atlantic" },
  PHI: { conference: "East", division: "Atlantic" },
  TOR: { conference: "East", division: "Atlantic" },
  CHI: { conference: "East", division: "Central" },
  CLE: { conference: "East", division: "Central" },
  DET: { conference: "East", division: "Central" },
  IND: { conference: "East", division: "Central" },
  MIL: { conference: "East", division: "Central" },
  ATL: { conference: "East", division: "Southeast" },
  CHA: { conference: "East", division: "Southeast" },
  MIA: { conference: "East", division: "Southeast" },
  ORL: { conference: "East", division: "Southeast" },
  WAS: { conference: "East", division: "Southeast" },
  DEN: { conference: "West", division: "Northwest" },
  MIN: { conference: "West", division: "Northwest" },
  OKC: { conference: "West", division: "Northwest" },
  POR: { conference: "West", division: "Northwest" },
  UTA: { conference: "West", division: "Northwest" },
  GSW: { conference: "West", division: "Pacific" },
  LAC: { conference: "West", division: "Pacific" },
  LAL: { conference: "West", division: "Pacific" },
  PHX: { conference: "West", division: "Pacific" },
  SAC: { conference: "West", division: "Pacific" },
  DAL: { conference: "West", division: "Southwest" },
  HOU: { conference: "West", division: "Southwest" },
  MEM: { conference: "West", division: "Southwest" },
  NOP: { conference: "West", division: "Southwest" },
  SAS: { conference: "West", division: "Southwest" },
};

export type ChipState = "hit" | "close" | "miss" | "na";
export interface ChipVal { text: string; state: ChipState; arrow?: "up" | "down" }
export interface FeedbackRow {
  key: string;          // person_id — stable list key
  name: string;
  correct: boolean;
  conf: ChipVal; div: ChipVal; team: ChipVal;
  pos: ChipVal; age: ChipVal; jersey: ChipVal; draft: ChipVal;
}

/** Current team = stint with the greatest start_year (contract: last stint); null with no stint. */
export const currentTeam = (p: WayaPlayer): PlayerTeamStint | null =>
  p.teams.length ? p.teams.reduce((a, b) => (b.start_year >= a.start_year ? b : a), p.teams[0]) : null;

const posFamily = (pos: PlayerIndexEntry["position"]) => new Set(pos.split("-"));
const familiesOverlap = (a: PlayerIndexEntry["position"], b: PlayerIndexEntry["position"]) =>
  [...posFamily(a)].some((x) => posFamily(b).has(x));

const THIS_YEAR = new Date().getFullYear();
const ageOf = (p: WayaPlayer) => (p.birth_year == null ? null : THIS_YEAR - p.birth_year);

/** Numeric chip: exact=hit, |diff|<=closeWithin=close, arrow points toward the mystery value. */
function numChip(guessVal: number | null, mysteryVal: number | null, closeWithin: number): ChipVal {
  if (guessVal == null || mysteryVal == null) {
    return { text: guessVal == null ? "—" : String(guessVal), state: "na" };
  }
  const diff = mysteryVal - guessVal;
  if (diff === 0) return { text: String(guessVal), state: "hit" };
  return {
    text: String(guessVal),
    state: Math.abs(diff) <= closeWithin ? "close" : "miss",
    arrow: diff > 0 ? "up" : "down",
  };
}

export function buildFeedback(guess: WayaPlayer, mystery: WayaPlayer): FeedbackRow {
  const g = currentTeam(guess);
  const m = currentTeam(mystery);
  const gMeta = g ? TEAM_META[g.abbr] : undefined;
  const mMeta = m ? TEAM_META[m.abbr] : undefined;
  const confState: ChipState =
    !gMeta || !mMeta ? "na" : gMeta.conference === mMeta.conference ? "hit" : "miss";
  const divState: ChipState =
    !gMeta || !mMeta ? "na" : gMeta.division === mMeta.division ? "hit" : "miss";
  // A missing position on either side cannot be compared: "na", like a missing age or number.
  const posState: ChipState =
    guess.position == null || mystery.position == null ? "na"
    : guess.position === mystery.position ? "hit"
    : familiesOverlap(guess.position, mystery.position) ? "close" : "miss";

  let draftChip: ChipVal;
  if (guess.draft == null && mystery.draft == null) draftChip = { text: "Undrafted", state: "hit" };
  else if (guess.draft == null || mystery.draft == null)
    draftChip = { text: guess.draft == null ? "Undrafted" : String(guess.draft.year), state: "miss" };
  else draftChip = numChip(guess.draft.year, mystery.draft.year, 3);

  return {
    key: String(guess.person_id),
    name: guess.full_name,
    correct: guess.person_id === mystery.person_id,
    conf: { text: gMeta?.conference ?? "—", state: confState },
    div: { text: gMeta?.division ?? "—", state: divState },
    team: !g || !m ? { text: g?.abbr ?? "—", state: "na" } : { text: g.abbr, state: g.abbr === m.abbr ? "hit" : "miss" },
    pos: { text: guess.position ?? "—", state: posState },
    age: numChip(ageOf(guess), ageOf(mystery), 2),
    jersey: numChip(guess.jersey, mystery.jersey, 5),
    draft: draftChip,
  };
}
