// Pre-generated questions: manifest (60 s) -> index -> one question file.
//
// Read from the manifest-v3 data host first (utils/gameData.ts, VITE_DATA_BASE) whenever its
// manifest publishes the game ("kind": "questions") / the "question_names" list; otherwise
// from the old Supabase Storage questions store below (VITE_QUESTIONS_BASE), logged once per
// game. The fallback keeps the switch safe before the first question publish, keeps the hidden
// games (superdraft, imposter) on the store, and covers a failing data host.
import type {
  FetchResult, NamesEntry, Question, QuestionIndex, QuestionsManifest,
} from "../types/types";
import { nameKey } from "./answerMatch";
import {
  NoQuestionsInBand, QUESTION_GAMES, fetchQuestion as fetchV3Question, fetchQuestionNames, getManifest as getV3Manifest,
  hasQuestions, isConfigured as v3Configured, pickQuestion,
} from "./gameData";
import { SEEN_GAMES, markSeen } from "./seenCore";

export { hashStr, pickDaily, pickRandom, pickWeighted, utcToday } from "./gameData";

const warnedFallback = new Set<string>();
function warnOnce(key: string, message: string, err?: unknown): void {
  if (warnedFallback.has(key)) return;
  warnedFallback.add(key);
  console.warn(`[questions] ${message}`, ...(err === undefined ? [] : [err]));
}

/** The v3 question for a game, or null to use the questions store (unset host = silent). An empty level
 *  throws instead: the store could deal a board of another level. */
async function v3Question(game: string, day?: string, difficulty?: string): Promise<Question | null> {
  if (!v3Configured()) return null;
  try {
    const m = await getV3Manifest();
    if (!hasQuestions(m, game)) {
      // Hidden games (superdraft, imposter) are never published there: no log for them.
      if (QUESTION_GAMES.has(game)) warnOnce(game, `${game}: not published on the data host yet, using the questions store`);
      return null;
    }
    return await fetchV3Question(game, Math.random, undefined, day, difficulty);
  } catch (err) {
    if (err instanceof NoQuestionsInBand) throw err;
    warnOnce(game, `${game}: data host unavailable, using the questions store`, err);
    return null;
  }
}

/** The v3 question names, or null to use the questions store's players-names.json. */
async function v3Names(): Promise<NamesEntry[] | null> {
  if (!v3Configured()) return null;
  try {
    const m = await getV3Manifest();
    if (!m.question_names) {
      warnOnce("names", "question names not published on the data host yet, using the questions store");
      return null;
    }
    return await fetchQuestionNames();
  } catch (err) {
    warnOnce("names", "data host unavailable for question names, using the questions store", err);
    return null;
  }
}

export const SUPPORTED_SCHEMA = 1;
const BASE = (process.env.VITE_QUESTIONS_BASE || "").replace(/\/$/, "");
const MANIFEST_TTL_MS = 60_000;
const LS_MANIFEST = "questions:manifest";

let manifestCache: { at: number; value: QuestionsManifest } | null = null;
let manifestPromise: Promise<QuestionsManifest> | null = null;
const mem = new Map<string, unknown>();

class QuestionsUnavailable extends Error {}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new QuestionsUnavailable(`${url} ${res.status}`);
  return (await res.json()) as T;
}

function readLs<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLs(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota / private mode: memory cache still serves this session
  }
}

function pruneOtherVersions(keep: string): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith("questions:v:") && !k.startsWith(`questions:v:${keep}:`)) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export async function getManifest(): Promise<QuestionsManifest> {
  if (manifestCache && Date.now() - manifestCache.at < MANIFEST_TTL_MS) return manifestCache.value;
  if (!manifestPromise) {
    manifestPromise = getJson<QuestionsManifest>(`${BASE}/questions/manifest.json`)
      .then((m) => {
        if (m.schema !== SUPPORTED_SCHEMA) throw new QuestionsUnavailable(`schema ${m.schema}`);
        manifestCache = { at: Date.now(), value: m };
        writeLs(LS_MANIFEST, m);
        pruneOtherVersions(m.version);
        return m;
      })
      .catch((err) => {
        const stale = readLs<QuestionsManifest>(LS_MANIFEST);
        if (stale && stale.schema === SUPPORTED_SCHEMA) return stale;
        throw err;
      })
      .finally(() => {
        manifestPromise = null;
      });
  }
  return manifestPromise;
}

async function cached<T>(version: string, key: string, url: string): Promise<T> {
  const k = `questions:v:${version}:${key}`;
  const inMem = mem.get(k);
  if (inMem) return inMem as T;
  const stored = readLs<T>(k);
  if (stored) {
    mem.set(k, stored);
    return stored;
  }
  const value = await getJson<T>(url);
  mem.set(k, value);
  writeLs(k, value);
  return value;
}

export async function loadNames(): Promise<NamesEntry[]> {
  const published = await v3Names();
  if (published) return published;
  const m = await getManifest();
  return cached<NamesEntry[]>(m.version, "names", m.names);
}

export async function loadIndex(game: string): Promise<QuestionIndex> {
  const m = await getManifest();
  const entry = m.games[game];
  if (!entry) throw new QuestionsUnavailable(`no questions for ${game}`);
  return cached<QuestionIndex>(m.version, `${game}:index`, entry.index);
}

export async function loadQuestion<T extends Question>(game: string, qid: string): Promise<T> {
  const m = await getManifest();
  const entry = m.games[game];
  if (!entry) throw new QuestionsUnavailable(`no questions for ${game}`);
  const url = entry.index.replace(/index\.json$/, `${qid}.json`);
  try {
    return await cached<T>(m.version, `${game}:${qid}`, url);
  } catch (err) {
    // Retention race: the manifest we hold may point at a version that was just pruned.
    manifestCache = null;
    const fresh = await getManifest();
    const freshUrl = fresh.games[game].index.replace(/index\.json$/, `${qid}.json`);
    if (freshUrl === url) throw err;
    return cached<T>(fresh.version, `${game}:${qid}`, freshUrl);
  }
}

const UNAVAILABLE = {
  success: false,
  error: {
    title: "Unable to connect to the server",
    message: "Please check your internet connection or try again later.",
  },
} as const;

/** One question for a game, in the { success, data: [question] } shape MiniGame expects. `day` is a
 *  daily game's day ("YYYY-MM-DD", from the server's daily gate); without it the picker uses its own.
 *  `difficulty` deals from that band only when the index has a `bands` map (an empty band fails); an older
 *  index falls back to every question (gameData.pickQuestion). */
export async function fetchQuestion(game: string, day?: string, difficulty?: string): Promise<FetchResult> {
  try {
    const published = await v3Question(game, day, difficulty);
    if (published) return { success: true, data: [published] };
    const index = await loadIndex(game);
    if (!index.items.length) return { success: false, error: { title: "No data available", message: "Please try again later." } };
    const qid = pickQuestion(game, index, Math.random, day, difficulty);
    const q = await loadQuestion<Question>(game, qid);
    if (SEEN_GAMES.has(game)) markSeen(game, [qid]);
    return { success: true, data: [q] };
  } catch {
    return UNAVAILABLE;
  }
}

const NAME_SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;
/** The name without a trailing generational suffix ("Bobby Portis Jr." → "Bobby Portis"), or null when it has none. */
const withoutSuffix = (name: string) => (NAME_SUFFIX.test(name) ? name.replace(NAME_SUFFIX, "") : null);

/** Folded to plain letters, to tell a nickname from the same name without its accents. */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** How well known a player probably is, lowest first. The list holds no fame of its own; the nearest it has is a nickname or
 *  second name somebody wrote down (Kobe, KD, Dr. J), then how high he was drafted. */
function fameRank(n: NamesEntry): number {
  if (n.aliases.some((a) => plain(a) !== plain(n.full_name))) return 0;
  return n.draft?.pick ?? 1000;
}

/**
 * Typed name → players. Several players can share a name (two Eddie Johnsons): `toIds` gives every one, so a game that
 * knows which ids it accepts (Tic-Tac-Toe's cell) can pick the right one; `toId` keeps the first, as before. A name
 * typed without its suffix ("Bobby Portis") falls back to the players whose name only differs by it, after every
 * exact full name or alias, so "Gary Payton" stays Gary Payton and not Gary Payton II; a suffix the player's name
 * does not carry ("Mike Conley Jr") falls back to the name without it. Names compare by nameKey.
 * `suggestions` comes best known first; players who share a name are told apart by their birth year
 * ("Eddie Johnson (born 1959)"), and that text means only that player.
 */
export function buildNameLookup(names: NamesEntry[]) {
  const exact = new Map<string, number[]>();
  const loose = new Map<string, number[]>();
  const byId = new Map<number, NamesEntry>();
  const add = (m: Map<string, number[]>, key: string, id: number) => {
    if (!key) return;
    const ids = m.get(key);
    if (!ids) m.set(key, [id]);
    else if (!ids.includes(id)) ids.push(id);
  };
  for (const n of names) {
    byId.set(n.id, n);
    add(exact, nameKey(n.full_name), n.id);
    for (const a of n.aliases) add(exact, nameKey(a), n.id);
    for (const s of [n.full_name, ...n.aliases]) {
      const bare = withoutSuffix(s);
      if (bare) add(loose, nameKey(bare), n.id);
    }
  }
  const sharing = new Map<string, number>();
  for (const n of names) sharing.set(n.full_name, (sharing.get(n.full_name) ?? 0) + 1);
  const shown = (n: NamesEntry) => ((sharing.get(n.full_name) ?? 0) > 1 && n.birth_year ? `${n.full_name} (born ${n.birth_year})` : n.full_name);
  for (const n of names) add(exact, nameKey(shown(n)), n.id);
  const toIds = (guess: string): number[] => {
    const key = nameKey(guess);
    const out: number[] = [];
    for (const ids of [exact.get(key), loose.get(key)]) for (const id of ids ?? []) if (!out.includes(id)) out.push(id);
    const bare = out.length ? null : withoutSuffix(guess.trim());
    return bare ? [...(exact.get(nameKey(bare)) ?? [])] : out;
  };
  /** The players a typed name means, by precedence: an exact full name or alias wins outright, so "Gary Payton"
   *  is only Gary Payton, never Gary Payton II; else the suffix-less match ("Bobby Portis"); else the name
   *  without a suffix it does not carry ("Mike Conley Jr"). For games that judge one answer right or wrong. */
  const resolveIds = (guess: string): number[] => {
    const key = nameKey(guess);
    const hit = exact.get(key) ?? loose.get(key);
    if (hit?.length) return [...hit];
    const bare = withoutSuffix(guess.trim());
    return bare ? [...(exact.get(nameKey(bare)) ?? [])] : [];
  };
  return {
    suggestions: names.map((n) => ({ n, rank: fameRank(n) })).sort((a, b) => a.rank - b.rank).map(({ n }) => shown(n)),
    /** Suggestion → the player's other names (KD, Shaq, Dr. J), so typing one suggests him. */
    nicknames: new Map(names.filter((n) => n.aliases.length > 0).map((n) => [shown(n), n.aliases] as const)),
    toId: (guess: string) => toIds(guess)[0] ?? null,
    toIds,
    resolveIds,
    nameOf: (id: number) => byId.get(id)?.full_name ?? null,
    getEntry: (id: number) => byId.get(id) ?? null,
  };
}

/**
 * Which of a typed name's players (`resolveIds`) a guess means: the target when he is one of them (the mystery is the
 * second of two Eddie Johnsons), else the first one `accept` allows (every one by default), else null.
 */
export function pickGuessId(ids: number[], targetId: number | null | undefined, accept?: (id: number) => boolean): number | null {
  if (targetId != null && ids.includes(targetId)) return targetId;
  return ids.find((id) => !accept || accept(id)) ?? null;
}
