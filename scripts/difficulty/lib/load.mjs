// Every live question of a game, read-only, from the public data host players get them from, in one shape:
//   { id, eyebrow, title, lines[], answer, features: { name: value }, level? }
// `eyebrow`, `title` and `lines` are what the player sees, `answer` what he has to find. `features` are facts that
// could decide the level; add one here when the owner names a reason none of them measures.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { src } from "./ts-imports.mjs";

const { seriesDifficulty } = await src("utils/seriesDifficulty.ts");

const HOST = (process.env.VITE_DATA_BASE || "https://nba-minigames-data.vercel.app").replace(/\/$/, "");
const root = (p) => new URL(`../../../${p}`, import.meta.url);
const year = (season) => Number(String(season).slice(0, 4));

async function json(path, tries = 3) {
  for (let t = 1; ; t++) {
    try {
      const res = await fetch(`${HOST}/${path}`);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      return await res.json();
    } catch (err) {
      if (t >= tries) throw err;
      await new Promise((r) => setTimeout(r, 400 * t));
    }
  }
}

async function pool(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const k = next++;
      out[k] = await work(items[k]);
    }
  }));
  return out;
}

/** Rows of a record game, lookups expanded ("team_a@teams": 3 -> the team's fields under team_a_*). */
async function rows(game) {
  const entry = (await json("manifest.json")).games[game];
  if (!entry) throw new Error(`${game} is not published`);
  const { expand } = await src("utils/gameData.ts");
  const lookups = Object.fromEntries(await Promise.all(Object.entries(entry.lookups ?? {}).map(async ([n, p]) => [n, await json(p)])));
  const parts = await Promise.all((entry.chunks ?? [entry.file]).map((p) => json(p)));
  return expand(parts.flat(), lookups);
}

/** Every question file of a question game, with its index item. */
async function questions(game) {
  const entry = (await json("manifest.json")).games[game];
  if (!entry) throw new Error(`${game} is not published`);
  const index = await json(entry.index);
  return pool(index.items, 32, async (item) => ({ item, q: await json(`${game}/${item[0]}.${index.files[item[0]]}.json`) }));
}

const BAND = { 1: "star", 2: "known", 3: "deep", 4: "obscure" };
let fameCache;
/** The backend's own fame rule (trivia/questions/fame.py) over the player dataset: person_id and name -> { score, band }. */
function fame() {
  if (fameCache) return fameCache;
  const code = "import json,runpy,sys\nf=runpy.run_path(sys.argv[1])\nd=json.load(open(sys.argv[2],encoding='utf-8'))\nprint(json.dumps([[p['person_id'],p['full_name'],f['fame_score'](p),f['fame_band'](p)] for p in d]))";
  const args = ["-c", code, new URL("backend/trivia/questions/fame.py", root("")).pathname, root("backend/trivia/data_static/players_curated.json").pathname].map((a) => (process.platform === "win32" ? a.replace(/^\/([A-Za-z]:)/, "$1") : a));
  let out;
  for (const python of ["python3", "python", "py"]) {
    out = spawnSync(python, args, { encoding: "utf8", maxBuffer: 64e6, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    if (out.status === 0) break;
  }
  if (out.status !== 0) throw new Error(`the fame rule needs Python 3: ${out.stderr ?? out.error}`);
  fameCache = new Map();
  for (const [id, name, score, band] of JSON.parse(out.stdout)) {
    const f = { score, band: BAND[band] };
    fameCache.set(id, f);
    if (!fameCache.has(name) || fameCache.get(name).score < score) fameCache.set(name, f);
  }
  return fameCache;
}
const famous = (key) => fame().get(key) ?? { score: 0, band: "obscure" };

function player(p) {
  const f = famous(p.person_id);
  const ends = p.teams.map((t) => t.end_year ?? new Date().getFullYear());
  return {
    fame: f.score, fame_band: f.band, active: p.is_active, last_season: Math.max(...ends), first_season: Math.min(...p.teams.map((t) => t.start_year)),
    teams: p.teams.length, seasons: p.career?.seasons ?? 0, ppg: p.career?.ppg ?? 0, all_stars: p.awards?.allstar_count ?? 0, rings: p.awards?.rings?.length ?? 0, usa: p.country === "USA",
  };
}
const span = (t) => `${t.start_year}-${t.end_year ?? "now"}`;

/** Per game: `perGame` questions dealt a game, and the loader. */
export const LOADERS = {
  "series-winner": { perGame: 5, load: async () => (await rows("playoff")).map((r) => ({
    id: r.match_id, eyebrow: `${r.round} · ${r.season}`, title: "Who won the series?", lines: [r.team_a, r.team_b],
    answer: `${r.winner}, ${Math.max(r.team_a_wins, r.team_b_wins)}-${Math.min(r.team_a_wins, r.team_b_wins)}`, level: seriesDifficulty(r),
    features: { season: year(r.season), round: r.round, games: r.total_games, margin: Math.abs(r.team_a_wins - r.team_b_wins), team_a: r.team_a, team_b: r.team_b },
  })) },
  "guess-mvps": { perGame: 5, load: async () => (await rows("mvps")).map((r) => {
    const f = r.winners.map((w) => famous(w.person_id)).sort((a, b) => b.score - a.score)[0];
    return { id: `${r.season}|${r.award}`, eyebrow: r.award, title: r.prompt, lines: [], answer: r.winners.map((w) => `${w.name} (${w.team})`).join(" or "),
      features: { season: year(r.season), award: r.award, fame: f.score, fame_band: f.band, winners: r.winners.length } };
  }) },
  "starting-five": { perGame: 1, load: async () => (await rows("starting-five")).map((r) => {
    const f = r.starting_5.map((s) => famous(s.name));
    const known = f.filter((x) => x.band === "star" || x.band === "known").length;
    return { id: r.game_id, eyebrow: r.game_date, title: `Name the starting five of the ${r.winning_team}`, lines: [`${r.team_a} v ${r.team_b}, ${r.final_score}`], answer: r.starting_5.map((s) => `${s.name} (${s.position})`).join(", "),
      features: { year: year(r.game_date), known_starters: known, stars: f.filter((x) => x.band === "star").length, least_famous: Math.min(...f.map((x) => x.score)), mean_fame: Math.round(f.reduce((s, x) => s + x.score, 0) / f.length), team: r.winning_team } };
  }) },
  "fan-favorites": { perGame: 1, load: async () => (await rows("fan-favorites")).map((r) => {
    const total = r.answers.reduce((s, a) => s + a.count, 0) || 1;
    const f = r.answers.map((a) => famous(a.answer).score);
    return { id: r.qid, eyebrow: r.category, title: r.prompt, lines: [`${r.answers.length} answers to find`], answer: r.answers.map((a) => a.answer).join(", "),
      features: { answers: r.answers.length, category: r.category, top_share: Math.round((100 * r.answers[0].count) / total), known_answers: f.filter((s) => s >= 18).length, mean_fame: Math.round(f.reduce((a, b) => a + b, 0) / f.length) } };
  }) },
  "who-are-ya": { perGame: 1, load: async () => (await questions("who-are-ya")).map(({ q }) => ({
    id: q.qid, eyebrow: "Mystery player, 8 guesses", title: `Find ${q.player.full_name}`, lines: q.player.teams.map((t) => `${t.name} ${span(t)}`), answer: "", features: player(q.player),
  })) },
  "career-path": { perGame: 1, load: async () => (await questions("career-path")).map(({ q }) => ({
    id: q.qid, eyebrow: "Whose career is this?", title: q.player.teams.map((t) => t.name).join(" → "), lines: q.player.teams.map((t) => `${t.name} ${span(t)}`), answer: q.player.full_name, features: player(q.player),
  })) },
  tictactoe: { perGame: 1, load: async () => (await questions("tictactoe")).map(({ item, q }) => {
    const cells = q.valid.map((v) => ({ n: v.length, known: v.filter((id) => ["star", "known"].includes(famous(id).band)).length }));
    const kinds = q.cols.map((c) => c.type).sort();
    return { id: q.qid, eyebrow: "Tic-Tac-Toe board", title: q.cols.map((c) => c.label).join(" / "), lines: q.rows.map((r) => r.label), answer: `${cells.map((c) => c.n).join(", ")} players fit the nine cells`, level: item[1] ?? "hard",
      features: { fewest_answers: Math.min(...cells.map((c) => c.n)), fewest_known: Math.min(...cells.map((c) => c.known)), award_columns: kinds.filter((k) => k === "award").length, draft_columns: kinds.filter((k) => k === "draft").length, column_kinds: [...new Set(kinds)].join("+") } };
  }) },
};

export async function load(game) {
  const l = LOADERS[game];
  if (!l) throw new Error(`no loader for "${game}" (${Object.keys(LOADERS).join(", ")}): add one to scripts/difficulty/lib/load.mjs`);
  const items = await l.load();
  const ids = new Set(items.map((i) => i.id));
  if (ids.size !== items.length) throw new Error(`${game}: ${items.length - ids.size} question ids repeat`);
  return { game, perGame: l.perGame, items };
}

/** "<id> E|M|H  # note" lines (what the labeling page copies) -> { picks, notes }. */
export function parsePicks(text) {
  const picks = {};
  const notes = {};
  const bad = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const m = /^(.+?)\s+([EMH])(?:\s+#\s*(.*))?$/.exec(line);
    if (m) {
      picks[m[1]] = { E: "easy", M: "medium", H: "hard" }[m[2]];
      if (m[3]) notes[m[1]] = m[3];
      else delete notes[m[1]];
    } else if (line && !line.startsWith("#") && !/picks \(\d+\)/i.test(line)) bad.push(line);
  }
  return { picks, notes, bad };
}

export const readPicks = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return "";
    throw err;
  }
};
