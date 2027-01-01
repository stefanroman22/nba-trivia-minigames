// "Beat your friend" links: a shared result that opens the round it came from (Guess the Series Winner only, the
// pilot). Pure on purpose (no imports), like shareResult.ts, so plain Node can test it (scripts/test-share-text.mjs).
//
// `?r=` names the five series and nothing else: a match_id is a season and two team ids in ascending order, so it
// never says who won. `?b=` is how many the sender got right: a claim anyone can edit, so it is shown to the friend
// and never sent to the server, stored or ranked. Neither holds anything about the sender.

/** One series is 6 base-36 characters: its season's start year and both team ids packed in one number. */
const CODE_LENGTH = 6;
const FIRST_YEAR = 1900;
const YEARS = 200;
const FIRST_TEAM = 1610610000;
const TEAMS = 3000; // every NBA team id, defunct clubs included, is within this range
const ROUND_LENGTH = 5;

const MATCH_ID = /^(\d{4})-(\d{2})-(\d{10})-(\d{10})$/;

export interface FriendRound {
  /** The round's match_ids, in the order the sender played them. */
  ids: string[];
  /** How many the sender says they got right. */
  hits: number;
}

function encodeSeries(matchId: string): string | null {
  const m = MATCH_ID.exec(matchId);
  if (!m) return null;
  const year = Number(m[1]) - FIRST_YEAR;
  const a = Number(m[3]) - FIRST_TEAM;
  const b = Number(m[4]) - FIRST_TEAM;
  if (year < 0 || year >= YEARS || [a, b].some((t) => t < 0 || t >= TEAMS)) return null;
  const code = ((year * TEAMS + a) * TEAMS + b).toString(36).padStart(CODE_LENGTH, "0");
  return decodeSeries(code) === matchId ? code : null;
}

function decodeSeries(code: string): string {
  const n = parseInt(code, 36);
  const b = n % TEAMS;
  const a = Math.floor(n / TEAMS) % TEAMS;
  const year = Math.floor(n / (TEAMS * TEAMS)) + FIRST_YEAR;
  return `${year}-${String((year + 1) % 100).padStart(2, "0")}-${FIRST_TEAM + a}-${FIRST_TEAM + b}`;
}

/** The link's extra query ("r=…&b=4"), or "" for a round that can't be named (the link then opens the game). */
export function friendRoundQuery({ ids, hits }: FriendRound): string {
  const codes = ids.map(encodeSeries);
  if (codes.length !== ROUND_LENGTH || codes.some((c) => c === null)) return "";
  return `r=${codes.join("")}&b=${hits}`;
}

/** The round a page address asks for, or null when it names none or is damaged. Unknown series are found out later,
 *  when the round is loaded. */
export function readFriendRound(search: string): FriendRound | null {
  const params = new URLSearchParams(search);
  const codes = (params.get("r") ?? "").toLowerCase();
  const claim = params.get("b") ?? "";
  if (!new RegExp(`^[0-9a-z]{${CODE_LENGTH * ROUND_LENGTH}}$`).test(codes) || !/^\d$/.test(claim)) return null;
  const hits = Number(claim);
  if (hits > ROUND_LENGTH) return null;
  const ids = Array.from({ length: ROUND_LENGTH }, (_, i) => decodeSeries(codes.slice(i * CODE_LENGTH, (i + 1) * CODE_LENGTH)));
  return new Set(ids).size === ROUND_LENGTH ? { ids, hits } : null;
}
