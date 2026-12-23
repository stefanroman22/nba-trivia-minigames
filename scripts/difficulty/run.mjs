// The tools of the assign-difficulty skill (.claude/skills/assign-difficulty/SKILL.md). Reads the live questions,
// never writes to production. Working files go to .difficulty/<game>/ (not committed); the owner's picks are kept
// in scripts/difficulty/picks/<game>.txt (committed).
//   node --experimental-strip-types scripts/difficulty/run.mjs <command> [game] [options]
//     context [game]                     what the game is; without a game, every game in one line
//     scan  <game>                       load every live question; what its features look like
//     ask   <game> --axes a,b,c          which questions to ask the owner, how many at least, and the page to do it on
//     save  <game> <file>                add the picks he pasted
//     audit <game> --axes a,b,c          wrong patterns in the levels that exist
//   --features <file.json>   extra features, { "<id>": { "<name>": value } }
//   --levels <file.json>     levels to audit instead of the live ones (a draft rule), { "<id>": "easy" }
//   --fresh                  load the questions again (scan always does)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gamesWithContext } from "./lib/games.mjs";
import { LEVELS, audit, doubt, firstSet, nextSet } from "./lib/model.mjs";
import { labelPage } from "./lib/page.mjs";

const { load, parsePicks, readPicks } = await import("./lib/load.mjs");
const [command, game, ...rest] = process.argv.slice(2);
const option = (name) => (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined);
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
process.stdout.on("error", (err) => process.exit(err.code === "EPIPE" ? 0 : 1)); // `| head`
const pct = (x) => `${Math.round(100 * x)}%`;
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const picksFile = (g) => fileURLToPath(new URL(`./picks/${g}.txt`, import.meta.url));
const workDir = (g) => {
  const dir = fileURLToPath(new URL(`../../.difficulty/${g}/`, import.meta.url));
  mkdirSync(dir, { recursive: true });
  return dir;
};

async function questions(fresh) {
  const file = `${workDir(game)}items.json`;
  let data;
  if (fresh || rest.includes("--fresh") || !existsSync(file)) {
    data = await load(game);
    writeFileSync(file, JSON.stringify(data));
  } else data = readJson(file);
  const extra = option("features") ? readJson(option("features")) : {};
  const levels = option("levels") ? readJson(option("levels")) : null;
  for (const i of data.items) {
    Object.assign(i.features, extra[i.id]);
    if (levels) i.level = levels[i.id];
  }
  return data;
}
function stored(items) {
  const { picks } = parsePicks(readPicks(picksFile(game)));
  const ids = new Set(items.map((i) => i.id));
  const gone = Object.keys(picks).filter((id) => !ids.has(id));
  for (const id of gone) delete picks[id];
  if (gone.length) console.log(`${gone.length} stored picks are of questions that are no longer live: left out`);
  return picks;
}
function axes() {
  const list = option("axes")?.split(",").map((a) => a.trim()).filter(Boolean);
  if (!list?.length) stop("name the axes: --axes season,round (run scan to see the features)");
  return list;
}

const all = await gamesWithContext();
const info = all.find((g) => g.id === game);
if (command !== "context" && !info) stop(game ? `no game "${game}": ${all.map((g) => g.id).join(", ")}` : "name a command and a game (see the top of scripts/difficulty/run.mjs)");

if (command === "context") {
  if (game && !info) stop(`no game "${game}": ${all.map((g) => g.id).join(", ")}`);
  if (info) {
    console.log(`${info.name} (${info.id})`);
    for (const f of info.facts) console.log(`  ${f.label}: ${f.value}`);
    if (info.context.difficulty.rule) console.log(`  Rule: ${info.context.difficulty.rule}\n  Guide: ${info.context.difficulty.guide}`);
    console.log(`  Owner picks stored: ${Object.keys(parsePicks(readPicks(picksFile(game))).picks).length}`);
  } else for (const g of all) console.log(`${g.id.padEnd(15)} ${(g.hidden ? "hidden" : g.context.difficulty.status).padEnd(11)} ${g.context.difficulty.how}`);
} else if (command === "scan") {
  const { items, perGame } = await questions(true);
  const picks = stored(items);
  console.log(`${info.name}: ${items.length} live questions, ${perGame} a game, ${Object.keys(picks).length} labeled by the owner`);
  const with_ = items.filter((i) => i.level);
  if (with_.length) console.log(`levels now: ${LEVELS.map((l) => `${l} ${items.filter((i) => i.level === l).length}`).join(", ")}`);
  for (const name of Object.keys(items[0].features)) {
    const v = items.map((i) => i.features[name]);
    if (v.every((x) => typeof x === "number")) {
      const s = [...v].sort((a, b) => a - b);
      console.log(`  ${name}: ${[0, 0.25, 0.5, 0.75, 1].map((q) => s[Math.round(q * (s.length - 1))]).join(" | ")}  (lowest, quarters, highest)`);
    } else {
      const n = new Map();
      for (const x of v) n.set(x, (n.get(x) ?? 0) + 1);
      const top = [...n].sort((a, b) => b[1] - a[1]);
      console.log(`  ${name}: ${top.slice(0, 8).map(([k, c]) => `${k} ${c}`).join(", ")}${top.length > 8 ? `, and ${top.length - 8} more` : ""}`);
    }
  }
  console.log("examples:");
  for (let k = 0; k < 4; k++) {
    const i = items[Math.floor(((k + 0.5) * items.length) / 4)];
    console.log(`  ${i.id} | ${i.eyebrow} | ${i.title} | ${i.lines.join("; ")} | ${JSON.stringify(i.features)}`);
  }
} else if (command === "ask") {
  const { items } = await questions();
  const picks = stored(items);
  const on = axes();
  const first = !Object.keys(picks).length;
  let set;
  if (first) {
    set = firstSet(items, on);
    set.ids = set.ids.slice(0, Math.max(40, set.minimum * 3));
    console.log(`first set: at least ${set.minimum}. That shows him every value of ${on.join(", ")} three times and every common mix of the first two once.`);
  } else {
    const d = doubt(items, picks, on);
    set = nextSet(items, picks, on);
    console.log(`${d.labeled} picks so far. They predict each other ${pct(d.agreement)} of the time; ${pct(set.before)} of the questions could still go either way.`);
    if (!set.minimum) {
      console.log("No question is worth asking on these axes: one more answer would settle less than 0.4% of the game. Write the rule, or add an axis if the picks do not fit each other.");
      process.exit(0);
    }
    console.log(`next set: at least ${set.minimum}, which should bring that ${pct(set.before)} down to ${pct(set.after)}.`);
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const chosen = set.ids.map((id) => byId.get(id));
  const page = `${workDir(game)}label.html`;
  writeFileSync(page, labelPage({ game, name: info.name, minimum: set.minimum, questions: chosen }));
  console.log(`${chosen.length} questions on the page, the most useful first: ${page}`);
  for (const i of chosen.slice(0, set.minimum)) console.log(`  ${i.id} | ${i.eyebrow} | ${i.title} | ${on.map((a) => `${a} ${i.features[a]}`).join(", ")}`);
} else if (command === "save") {
  const from = rest.find((r) => !r.startsWith("--")) ?? stop("name the file with the pasted picks");
  const { items } = await questions();
  const ids = new Set(items.map((i) => i.id));
  const given = parsePicks(readFileSync(from, "utf8"));
  const unknown = Object.keys(given.picks).filter((id) => !ids.has(id));
  if (given.bad.length || unknown.length) stop(`nothing saved. Lines I cannot read: ${given.bad.join(" / ") || "none"}. Ids that are not live questions: ${unknown.join(", ") || "none"}`);
  const old = parsePicks(readPicks(picksFile(game)));
  const changed = Object.keys(given.picks).filter((id) => old.picks[id] && old.picks[id] !== given.picks[id]);
  const picks = { ...old.picks, ...given.picks };
  const notes = { ...old.notes };
  for (const id of Object.keys(given.picks)) {
    if (given.notes[id]) notes[id] = given.notes[id];
    else if (changed.includes(id)) delete notes[id];
  }
  const lines = Object.keys(picks).sort().map((id) => `${id} ${picks[id][0].toUpperCase()}${notes[id] ? `  # ${notes[id]}` : ""}`);
  writeFileSync(picksFile(game), `${lines.join("\n")}\n`);
  console.log(`${Object.keys(given.picks).length} picks read, ${lines.length} stored in ${picksFile(game)}`);
  for (const id of changed) console.log(`  he changed ${id}: ${old.picks[id]} -> ${given.picks[id]}`);
} else if (command === "audit") {
  const { items, perGame } = await questions();
  const picks = stored(items);
  const r = audit(items, picks, axes(), { perGame });
  const name = (id) => {
    const i = items.find((x) => x.id === id);
    return `${id} (${i.eyebrow}: ${i.title}${i.lines.length ? `, ${i.lines.join(" / ")}` : ""})`;
  };
  console.log(`${info.name}: ${items.length} questions, ${Object.keys(picks).length} picks`);
  for (const s of r.size) console.log(`  ${s.level.padEnd(6)} ${String(s.count).padStart(5)}  ${pct(s.share).padStart(4)}  ${s.games} games before a repeat`);
  if (r.agreement != null) console.log(`  picks predict each other ${pct(r.agreement)}; ${pct(r.inDoubt)} of the questions in doubt`);
  console.log(r.flags.length ? `problems:\n  ${r.flags.join("\n  ")}` : "problems: none");
  console.log("levels per group (easy/medium/hard, picks):");
  for (const g of r.groups.filter((x) => x.count >= 0.02 * items.length)) console.log(`  ${g.axis} ${g.value}: ${g.levels.easy}/${g.levels.medium}/${g.levels.hard}, ${g.picks} picks`);
  const show = (title, list, line) => list.length && console.log(`${title} (${list.length}):\n${list.slice(0, 12).map((x) => `  ${line(x)}`).join("\n")}`);
  show("his pick and the level differ", r.broken, (b) => `${name(b.id)}: he said ${b.picked}, level is ${b.level}`);
  show("picks that do not fit his others", r.odd, (o) => `${name(o.id)}: he said ${o.picked}, his others say ${o.others}`);
  show("levels his picks point away from", r.against, (a) => `${name(a.id)}: level ${a.level}, his picks say ${a.picksSay} (${pct(a.sure)})`);
  console.log(`hint: ${r.verdict}`);
} else stop(`no command "${command}": context, scan, ask, save, audit`);
