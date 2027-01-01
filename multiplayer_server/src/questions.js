// multiplayer_server/src/questions.js
// Pre-generated questions. Mirrors src/utils/questions.ts.
//
// deal() / loadNames() read the manifest-v3 data host first (gameData.js, DATA_PUBLIC_BASE)
// whenever its manifest publishes the game / "question_names", so a room gets the same
// question files single-player reads; otherwise (not published yet, hidden games, host down)
// they fall back to the old Supabase Storage questions store below (QUESTIONS_PUBLIC_BASE),
// logged once per game. turnGames.js (tictactoe, imposter) and index.js both go through here.
const { normalizeAnswer } = require("./answerMatch");
const gameData = require("./gameData");

// The question games the publisher puts on the data host (publish_v3.QUESTION_GAMES).
const PUBLISHED_GAMES = new Set(["career-path", "who-are-ya", "tictactoe", "contexto"]);
const warned = new Set();
function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[questions] ${message}`);
}

/** The published question, or null to use the store (DATA_PUBLIC_BASE unset = silent). */
async function publishedQuestion(gameId, level) {
  if (!gameData.isConfigured()) return null;
  try {
    const m = await gameData.getManifest();
    if (!gameData.hasQuestions(m, gameId)) {
      if (PUBLISHED_GAMES.has(gameId)) warnOnce(gameId, `${gameId}: not published on the data host yet, using the questions store`);
      return null;
    }
    return await gameData.fetchQuestion(gameId, Math.random, undefined, level);
  } catch (err) {
    warnOnce(gameId, `${gameId}: data host unavailable (${err.message}), using the questions store`);
    return null;
  }
}

async function publishedNames() {
  if (!gameData.isConfigured()) return null;
  try {
    const m = await gameData.getManifest();
    if (!m.question_names) {
      warnOnce("names", "question names not published on the data host yet, using the questions store");
      return null;
    }
    return await gameData.fetchQuestionNames();
  } catch (err) {
    warnOnce("names", `data host unavailable for question names (${err.message}), using the questions store`);
    return null;
  }
}

const BASE = (process.env.QUESTIONS_PUBLIC_BASE || "").replace(/\/$/, "");
const SUPPORTED_SCHEMA = 1;
const MANIFEST_TTL_MS = 60_000;

let manifest = null;      // { at, value }
let testFiles = null;     // url -> object (test seam)
const files = new Map();  // `${version}:${key}` -> object

async function getJson(url) {
  if (testFiles) {
    if (!(url in testFiles)) throw new Error(`test file missing: ${url}`);
    return testFiles[url];
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); // a hung store must not hang the room
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}

async function getManifest() {
  if (manifest && Date.now() - manifest.at < MANIFEST_TTL_MS) return manifest.value;
  const m = await getJson(`${BASE}/questions/manifest.json`);
  if (m.schema !== SUPPORTED_SCHEMA) throw new Error(`questions schema ${m.schema} unsupported`);
  manifest = { at: Date.now(), value: m };
  for (const k of files.keys()) if (!k.startsWith(`${m.version}:`)) files.delete(k);
  return m;
}

async function cached(version, key, url) {
  const k = `${version}:${key}`;
  if (files.has(k)) return files.get(k);
  const v = await getJson(url);
  files.set(k, v);
  return v;
}

async function loadNames() {
  const published = await publishedNames();
  if (published) return published;
  const m = await getManifest();
  return cached(m.version, "names", m.names);
}

async function loadIndex(game) {
  const m = await getManifest();
  const entry = m.games[game];
  if (!entry) throw new Error(`no questions for ${game}`);
  return cached(m.version, `${game}:index`, entry.index);
}

async function loadQuestion(game, qid) {
  const m = await getManifest();
  const url = m.games[game].index.replace(/index\.json$/, `${qid}.json`);
  return cached(m.version, `${game}:${qid}`, url);
}

// The pickers are shared with the published path (gameData.js mirrors src/utils/gameData.ts).
const { pickRandom, pickDaily, PICKERS } = gameData;

/** One question for a game id (a room deals once so every member plays the same one), on `level` when there is one. */
async function deal(gameId, level = null) {
  const published = await publishedQuestion(gameId, level);
  if (published) return published;
  const index = gameData.onLevel(await loadIndex(gameId), level);
  if (!index.items.length) throw new Error(`no questions for ${gameId}`);
  const qid = (PICKERS[gameId] || pickRandom)(index);
  return loadQuestion(gameId, qid);
}

// names is the manifest's players-names.json: an array of NamesEntry objects
// ({ id, full_name, aliases, ... }, mirrors src/types/types.tsx), not tuples —
// same shape src/utils/questions.ts's buildNameLookup consumes.
// Mirrors buildNameLookup: `toIds` gives every player of a typed name (namesakes like the two Eddie Johnsons), exact
// full names and aliases first, then the names that only differ by a Jr./Sr./II/III suffix, then a typed suffix the
// name does not carry; `toId` is the first. Keys are normalized without spaces ("Shaquille O Neal").
const NAME_SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;
const nameKey = (s) => normalizeAnswer(s).replace(/\s+/g, "");
function nameLookup(names) {
  const exact = new Map();
  const loose = new Map();
  const nameOf = new Map();
  const infoOf = new Map();
  const add = (m, key, id) => {
    if (!key) return;
    const ids = m.get(key);
    if (!ids) m.set(key, [id]);
    else if (!ids.includes(id)) ids.push(id);
  };
  for (const n of names) {
    nameOf.set(n.id, n.full_name);
    infoOf.set(n.id, n);
    add(exact, nameKey(n.full_name), n.id);
    for (const a of n.aliases || []) add(exact, nameKey(a), n.id);
    for (const s of [n.full_name, ...(n.aliases || [])]) {
      if (NAME_SUFFIX.test(s)) add(loose, nameKey(s.replace(NAME_SUFFIX, "")), n.id);
    }
  }
  const toIds = (g) => {
    const key = nameKey(g);
    const out = [];
    for (const ids of [exact.get(key), loose.get(key)]) for (const id of ids || []) if (!out.includes(id)) out.push(id);
    const typed = String(g).trim();
    const bare = !out.length && NAME_SUFFIX.test(typed) ? typed.replace(NAME_SUFFIX, "") : null;
    return bare ? [...(exact.get(nameKey(bare)) || [])] : out;
  };
  // Mirrors buildNameLookup's resolveIds: an exact full name or alias wins outright ("Gary Payton" is
  // only Gary Payton, never Gary Payton II); else the suffix-less match ("Bobby Portis"); else the
  // name without a suffix it does not carry ("Mike Conley Jr"). For judging one answer right or wrong.
  const resolveIds = (g) => {
    const key = nameKey(g);
    const hit = exact.get(key) ?? loose.get(key);
    if (hit?.length) return [...hit];
    const typed = String(g).trim();
    return NAME_SUFFIX.test(typed) ? [...(exact.get(nameKey(typed.replace(NAME_SUFFIX, ""))) || [])] : [];
  };
  return { toId: (g) => toIds(g)[0] ?? null, toIds, resolveIds, nameOf: (id) => nameOf.get(id) ?? null, infoOf: (id) => infoOf.get(id) ?? null };
}

function _setForTest(fixture) { testFiles = fixture ? fixture.files : null; manifest = null; files.clear(); warned.clear(); }

module.exports = { getManifest, loadNames, loadIndex, loadQuestion, deal, nameLookup, pickDaily, _setForTest };
