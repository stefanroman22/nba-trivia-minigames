// Turns "files touched" into "what QA must exercise" via .claude/team/qa-map.json (design §7).
// Map keys are globs (`**` = any depth, `*` = within a segment); values are
// { game?: string, games?: "*", routes?: string[], backend?: boolean }.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../../lib/team-config.mjs";
import { gameIdFor } from "./touched.mjs";

export const QA_MAP_PATH = resolve(ROOT, ".claude/team/qa-map.json");

export function loadQaMap(path = QA_MAP_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") { re += ".*"; i++; if (glob[i + 1] === "/") i++; }
      else re += "[^/]*";
    } else if (/[.+?^${}()|[\]\\]/.test(c)) re += "\\" + c;
    else re += c;
  }
  return new RegExp("^" + re + "$");
}

/**
 * The screens gate 2 looks at (scripts/ui-check/look.mjs: the layout scan at the five hand-over sizes): every touched
 * route plus the page of every audited game. /admin is behind a login the lane does not have, and the not-found page answers 404,
 * which the look takes for a page that is gone (the smoke does open it).
 */
export function lookRoutes(plan, games) {
  const all = [...plan.routes, ...(games || []).map((g) => `/${g}`)];
  return [...new Set(all.map((r) => r.replace(/[?#].*$/, "")))].filter((r) => r && r !== "/admin" && r !== "/this-route-does-not-exist");
}

/** look.mjs output → { failures, notes }: one failure per finding or unopened screen; no summary line = it did not run. */
export function parseLook(stdout, stderr, status) {
  const lines = String(stdout || "").split(/\r?\n/).filter(Boolean);
  const summary = lines.find((l) => l.startsWith("LOOK: "));
  const failures = lines.filter((l) => l !== summary && (l.startsWith("ERROR ") || / · \//.test(l))).map((l) => `look: ${l.slice(0, 400)}`);
  if (!summary) failures.push(`look: the layout scan did not finish (exit ${status}): ${String(stderr || "").split("\n").filter(Boolean).slice(-2).join(" | ").slice(0, 300)}`);
  return { failures, notes: summary ? [summary] : [] };
}

/**
 * Findings the screen already had before the card (the same look at the base commit) are notes for the reviewer, only new ones
 * fail: a card is not held, or failed as "no progress", for what it did not touch. `now` / `before`: look.mjs --json. No
 * `before` (the base could not be looked at) → everything counts as new.
 */
export function newLookFindings(now, before) {
  const key = (f) => [f.rule, f.route, String(f.selector).replace(/:nth-of-type\(\d+\)/g, "")].join("|");
  const old = new Set(((before && before.findings) || []).map(key));
  const line = (f) => `look: ${f.rule} · ${f.route} · ${f.where.slice(0, 6).join(", ")} · ${f.selector}: ${f.measured} (expected ${f.expected})`.slice(0, 400);
  return { fresh: now.findings.filter((f) => !old.has(key(f))).map(line), old: now.findings.filter((f) => old.has(key(f))).map((f) => `already there before this card: ${line(f)}`) };
}

/**
 * @returns {{ games: string[]|'*', routes: string[], backend: boolean, unmapped: string[] }}
 */
export function resolveQa(files, map) {
  const entries = Object.entries(map || {}).map(([g, v]) => ({ re: globToRegExp(g), v }));
  let games = [];
  let allGames = false;
  const routes = [];
  const unmapped = [];
  let backend = false;
  const addRoute = (r) => { if (!routes.includes(r)) routes.push(r); };
  const addGame = (g) => { if (g && !games.includes(g)) games.push(g); };

  for (const file of files || []) {
    const f = file.replace(/\\/g, "/");
    const hits = entries.filter((e) => e.re.test(f));
    // a renderer or its per-game stylesheet maps to its own game without a map entry
    const rendererId = /^src\/(Game Renderers|styles)\//.test(f) ? gameIdFor(f) : null;
    if (rendererId) { addGame(rendererId); addRoute("/" + rendererId); }
    // a page's own folder names its route: src/app/privacy/page.tsx → /privacy (the home page and [game] are in the map)
    const page = /^src\/app\/((?:[^/[\]()]+\/)+)(?:page|layout|template)\.tsx$/.exec(f);
    if (page && !hits.length) { addRoute("/" + page[1].slice(0, -1)); continue; }
    if (!hits.length) {
      if (!rendererId && /^src\//.test(f)) { unmapped.push(f); addRoute("/"); }
      if (/^backend\//.test(f)) { backend = true; addRoute("/"); }
      continue;
    }
    for (const { v } of hits) {
      if (v.games === "*") allGames = true;
      if (v.game) addGame(v.game);
      if (v.backend) backend = true;
      for (const r of v.routes || []) addRoute(r);
    }
  }
  return { games: allGames ? "*" : games, routes, backend, unmapped };
}
