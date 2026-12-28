// The store behind scripts/board.mjs and scripts/notify.mjs (docs/team/BOARD.md): the branch `team-state` of this
// repository, or a plain directory (BOARD_DIR=<dir>: tests and dry runs, no git).
//
// The git store reuses the checks' store (scripts/check-core/lib/state-store.mjs): its fetch, its fast-forward-only
// push that tells a rejected push from a broken one, and its compare-and-swap loop `update()` (fetch → apply the change
// to what is there now → commit on that commit → push without force; on a rejection fetch again and re-apply). No
// working tree, index or checkout is touched, so it is safe from any checkout. Only the reading and the commit are
// replaced here, by batched versions: the board is many small files, and the checks' store spawns one git process per
// file, which would make every board command take seconds on Windows.
//
// Auth: the remote's own credentials (the owner's credential manager, a checkout that persisted its token). Where the
// checkout does not persist one, TEAM_STATE_TOKEN (GitHub Actions: `${{ github.token }}` with contents: write) is
// passed as an http extraheader through git's env config. Never set both: GitHub refuses two Authorization headers.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { storeGit, update } from "../check-core/lib/state-store.mjs";
import { checkImages } from "./board-model.mjs";
import { ROOT, loadConfig } from "./team-config.mjs";

export const DEFAULT_BRANCH = "team-state";
/** Where files stored on a ticket are copied to on this machine: <ATTACH_ROOT>/<ticket id>/<name>. */
export const ATTACH_ROOT = process.env.TEAM_ATTACH_DIR ? path.resolve(process.env.TEAM_ATTACH_DIR) : path.resolve(ROOT, ".team/attachments");
export const README = `# team-state

The team pipelines' board, the owner's inbox and the run records (docs/team/BOARD.md on dev). Written only by
scripts/board.mjs and scripts/notify.mjs (fast-forward pushes, never force). Never merge this branch anywhere.
The repository is public: nothing private goes here.
`;

const WHO = { GIT_AUTHOR_NAME: "nba-team", GIT_AUTHOR_EMAIL: "nba-team@users.noreply.github.com", GIT_COMMITTER_NAME: "nba-team", GIT_COMMITTER_EMAIL: "nba-team@users.noreply.github.com" };

/** Every file under dir (relative posix paths) → { rel: Buffer }. */
function readTree(dir) {
  const out = {};
  const walk = (d, rel) => {
    let ents = [];
    try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name === ".git") continue;
      const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile() && !/\.tmp$/.test(e.name)) out[r] = readFileSync(p);
    }
  };
  walk(dir, "");
  return out;
}

/** Manifest entries [{ file, caption }], relative files from `dir` → checked [{ name, buf, caption }]; throws on a bad one.
 *  What it returns is published: only a regular file (no link) inside `dir` is read. */
export function readImages(entries, dir) {
  if (!Array.isArray(entries)) throw new Error("the images are not a list of { file, caption }");
  return checkImages(entries.map((e) => {
    if (!e?.file) throw new Error("an image has no file");
    const file = path.resolve(dir, e.file);
    if (!lstatSync(file).isFile()) throw new Error(`${e.file} is a link or not a regular file`);
    const rel = path.relative(realpathSync(dir), realpathSync(file));
    if (rel.split(path.sep)[0] === ".." || path.isAbsolute(rel)) throw new Error(`${e.file} is outside ${dir}`);
    return { name: path.basename(file), buf: readFileSync(file), caption: e.caption };
  }));
}

/** An image manifest (scripts/team/owner-shot.mjs writes one): a JSON file with those entries. */
export const readImageManifest = (file) => readImages(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")), path.dirname(path.resolve(file)));

const same = (a, b) => a !== undefined && b !== undefined && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** BOARD_DIR: a plain directory, read and written in place. */
export function dirStore(dir) {
  const root = path.resolve(dir);
  return {
    kind: "dir",
    where: root,
    read: () => readTree(root),
    update(mutate) {
      mkdirSync(root, { recursive: true });
      const before = readTree(root);
      const r = mutate(before);
      if (!r || !r.files) return r?.result;
      const after = { "README.md": README, ...r.files };
      for (const [p, v] of Object.entries(after)) {
        if (same(before[p], v)) continue;
        const f = path.join(root, ...p.split("/"));
        mkdirSync(path.dirname(f), { recursive: true });
        const tmp = `${f}.${process.pid}.tmp`;
        writeFileSync(tmp, Buffer.from(v));
        renameSync(tmp, f);
      }
      for (const p of Object.keys(before)) if (!(p in after)) rmSync(path.join(root, ...p.split("/")), { force: true });
      return r.result;
    },
  };
}

/**
 * The branch store. `cwd` a repository with the remote (default: this checkout), `remote` a name or URL.
 * → { kind: "git", read(), update(mutate) } where mutate(files) → { files, message, result } | null (a read).
 */
export function gitStore({ cwd = ROOT, remote = "origin", branch = DEFAULT_BRANCH, token = null } = {}) {
  const base = storeGit({ cwd, remote, branch, token });
  const run = (args, { input, env = {} } = {}) => {
    const r = spawnSync("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env }, input, maxBuffer: 256 << 20, windowsHide: true });
    if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr || r.error?.message || "").trim().split("\n").slice(-2).join(" ")}`);
    return r.stdout;
  };
  let known = new Map(); // path → { sha, buf } of the commit read last: unchanged files are not hashed again

  /** The files of a commit in two git processes (ls-tree, cat-file --batch). */
  function files(sha) {
    known = new Map();
    if (!sha) return {};
    const ents = String(run(["ls-tree", "-r", "-z", sha])).split("\0").filter(Boolean).map((e) => /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(e)).filter(Boolean);
    if (!ents.length) return {};
    const out = run(["cat-file", "--batch"], { input: ents.map((m) => m[1]).join("\n") + "\n" });
    const res = {};
    let at = 0;
    for (const m of ents) {
      const nl = out.indexOf(10, at);
      const head = out.subarray(at, nl).toString();
      const size = Number(head.split(" ")[2]);
      if (!head.startsWith(m[1]) || !Number.isFinite(size)) throw new Error(`git cat-file: unexpected header "${head}"`);
      const buf = Buffer.from(out.subarray(nl + 1, nl + 1 + size));
      at = nl + 1 + size + 1;
      res[m[2]] = buf;
      known.set(m[2], { sha: m[1], buf });
    }
    return res;
  }

  /** Commit `files` on `parent`: new or changed blobs hashed in one process, one temporary index. → sha */
  function commit(filesIn, parent, message) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "team-state-"));
    try {
      const paths = Object.keys(filesIn).sort();
      const shas = new Map();
      const fresh = [];
      paths.forEach((p, i) => {
        const buf = Buffer.from(filesIn[p]);
        const k = known.get(p);
        if (k && Buffer.compare(k.buf, buf) === 0) shas.set(p, k.sha);
        else { const f = path.join(tmp, `b${i}`); writeFileSync(f, buf); fresh.push({ p, f }); }
      });
      if (fresh.length) {
        const out = String(run(["hash-object", "-w", "--stdin-paths"], { input: fresh.map((x) => x.f).join("\n") + "\n" })).trim().split(/\r?\n/);
        if (out.length !== fresh.length) throw new Error("git hash-object: wrong number of results");
        fresh.forEach((x, i) => shas.set(x.p, out[i].trim()));
      }
      const index = path.join(tmp, "index");
      run(["update-index", "--add", "--index-info"], { input: paths.map((p) => `100644 ${shas.get(p)}\t${p}`).join("\n") + "\n", env: { GIT_INDEX_FILE: index } });
      const tree = String(run(["write-tree"], { env: { GIT_INDEX_FILE: index } })).trim();
      return String(run(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message], { env: WHO })).trim();
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }

  const git = { ...base, files, commit };
  return {
    kind: "git",
    where: `${remote} ${branch}`,
    read() { return files(git.fetch()); },
    update(mutate) {
      return update(git, (current) => {
        const r = mutate(current);
        if (!r || !r.files) return r ? { result: r.result } : null;
        return { files: { ...r.files, "README.md": README }, message: r.message || "team-state: update", result: r.result };
      }).result;
    },
  };
}

/** The store for this process: BOARD_DIR, else the branch (config board.branch, TEAM_STATE_BRANCH overrides). */
export function openStore() {
  if (process.env.BOARD_DIR) return dirStore(process.env.BOARD_DIR);
  const cfg = loadConfig();
  const branch = process.env.TEAM_STATE_BRANCH || cfg.board?.branch || DEFAULT_BRANCH;
  if (["main", "dev"].includes(branch)) throw new Error(`the board branch must not be ${branch}`);
  return gitStore({ cwd: ROOT, remote: process.env.TEAM_STATE_REMOTE || "origin", branch, token: process.env.TEAM_STATE_TOKEN || null });
}

