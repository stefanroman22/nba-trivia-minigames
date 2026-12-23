// Which files a security card may change on the owner agent's approval (docs/team/PIPELINE.md §17, class 1): read from
// the private draft security advisory the card names. The gate trusts that record while it is a draft of the last 30
// days. It is read here; a copy in the run directory is never used, since an agent can edit that.
// Its text is private: nothing here prints it, and an error says nothing about it.
import { loadEnvTeam } from "../../lib/team-config.mjs";
import { namedFiles } from "./clear-classes.mjs";

const LINE_RE = /^\s*Security advisory \(private\): (GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})\s*$/gm;
/** The commit trailer that says which advisory the promote gate reads again. It proves nothing by itself. */
export const ADVISORY_KEY = "Security-Advisory";
/** The one line that names an advisory on a public surface (scripts/security/lib/advisory.mjs advisoryLine). */
export const advisoryLine = (id) => `Security advisory (private): ${id}`;

const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
/** Is this creation time readable, past and at most 30 days ago? An old finding clears nothing for ever. */
const isFresh = (at, now) => { const age = now - Date.parse(typeof at === "string" ? at : ""); return age >= 0 && age < MAX_AGE_MS; };

/** readAdvisory with the read-only token bound, or null when there is no token or no such module yet. */
async function defaultRead(env, load) {
  if (env === process.env) loadEnvTeam();
  const token = env.SECURITY_ADVISORY_READ_TOKEN;
  if (!token) return null;
  const { readAdvisory } = await load();
  return (id) => readAdvisory(id, { token });
}

/**
 * @param {string} text the ticket, or a commit's Security-Advisory trailers written as advisoryLine()
 * @param {{ env?: object, read?: ((id: string) => object|Promise<object>)|null, load?: () => Promise<object>, now?: number }} [o] read, load, now: injected by tests
 * @returns {Promise<import("./clear-classes.mjs").FindingScope|null>} the union over every advisory named; null on any
 *   doubt (none named, no token, one unreadable, one that is not a draft or not younger than 30 days), and then class 1 clears nothing
 */
export async function findingScope(text, { env = process.env, read = null, load = () => import("../../security/lib/advisory.mjs"), now = Date.now() } = {}) {
  const ids = [...new Set([...String(text ?? "").matchAll(LINE_RE)].map((m) => m[1]))];
  if (!ids.length) return null;
  const scope = { ids, files: [], secretFiles: {}, text: "" };
  try {
    const get = read || await defaultRead(env, load);
    if (!get) return null;
    for (const id of ids) {
      const a = await get(id);
      if (!a || a.id !== id || a.state !== "draft" || !isFresh(a.created_at, now) || typeof a.description !== "string") return null;
      const { files, secretFiles } = namedFiles(a.description);
      for (const f of files) if (!scope.files.includes(f)) scope.files.push(f);
      Object.assign(scope.secretFiles, secretFiles);
      scope.text += `${a.description}\n`;
    }
  } catch { return null; }
  return scope;
}
