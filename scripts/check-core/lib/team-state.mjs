#!/usr/bin/env node
// The divisions' calls into the team-state store (docs/team/BOARD.md): scripts/board.mjs (tickets) and scripts/notify.mjs
// (run records, inbox items, notes), one process per call. Used by the checks (check-run.mjs, board-push, check-bugs,
// channel resolve), the testers (smoke), seo, security and marketing, and by workflows through the CLI below.
//
// Auth. board.mjs / notify.mjs commit and push the branch team-state with git. On GitHub Actions the job gives its token
// as TEAM_STATE_TOKEN (or a script passes the token it already holds, e.g. CHECKS_STATE_TOKEN). It is taken out of this
// process's env on first use and handed to board.mjs / notify.mjs only, as their own TEAM_STATE_TOKEN (their store turns
// it into an http extraheader, scripts/lib/board-store.mjs): never a git config file, never a command line, never
// another child (agents). Use it with a `persist-credentials: false` checkout, so git does not send two Authorization
// headers. Locally (the PC) no token is needed: git's own credentials push.
//
// notify() / runRecord() / needsYou() / closeItems() / note() never throw and never fail the caller (a missing or failing notify.mjs is
// logged and returned as { ok: false }); board() throws on a non-zero exit, as notion.mjs calls did.
//
// CLI (workflows):
//   node scripts/check-core/lib/team-state.mjs run --division <d> --name <n> --status ok|partial|failed|skipped
//        --summary "<one plain sentence>" [--count key=n ...] [--needs-owner <n>] [--started <iso>]
//        [--from <record.json>]
//        one run record (notify.mjs run --summary-file --record); the Actions run URL is added on GitHub Actions.
//        --from: a JSON file a script wrote ({ status, summary, counts? }); its fields win, and --status / --summary are
//        the fallback for a missing or unreadable file (so one call covers "the script finished" and "it did not")
//   node scripts/check-core/lib/team-state.mjs needs-you --division <d> --kind held|failed|question|decision
//        --title "<text>" --why "<one or two plain sentences>" [--look <url>] [--ticket <id>]
//   node scripts/check-core/lib/team-state.mjs close --division <d> --title "<text>" --note "<why it is settled>"
//        the open failed / question item with exactly this division and title (and no ticket) is answered by the
//        pipeline; none: nothing. A held or decision item is never closed here
//   node scripts/check-core/lib/team-state.mjs board <board.mjs args…>     board.mjs with the auth above
//   Always exit 0 for run / needs-you / close (a record never fails a job); board passes board.mjs's exit code through.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './home.mjs';
import { editor } from '../../lib/board-model.mjs';
import { openStore } from '../../lib/board-store.mjs';

export const DIVISIONS = ['testers', 'checks', 'seo', 'security', 'marketing', 'data'];
export const RUN_STATUSES = ['ok', 'partial', 'failed', 'skipped'];
export const INBOX_KINDS = ['held', 'failed', 'question', 'decision'];
/** The kinds closeItems may settle: a `held` or `decision` item always waits for the owner's own answer. */
export const CLOSABLE_KINDS = ['failed', 'question'];
/** A board ticket id (BOARD.md "Ticket"): t-<yyyymmdd>-<slug>[-n]. A Notion page id never matches. */
export const TICKET_ID_RE = /^t-\d{8}-[a-z0-9][a-z0-9-]*$/;
export const isTicketId = (id) => TICKET_ID_RE.test(String(id ?? ''));
/** BOARD.md: a record's items list holds at most 40 entries. */
export const ITEMS_MAX = 40;
const SUMMARY_MAX = 300;

let held = null;
/** The token for team-state pushes: TEAM_STATE_TOKEN, taken out of the env on first use (no child ever sees it). */
export function takeToken(env = process.env) {
  if (env.TEAM_STATE_TOKEN) { held = env.TEAM_STATE_TOKEN; delete env.TEAM_STATE_TOKEN; }
  return held;
}
/** Use this token for every later call (a script that already holds the repo's token). */
export function useToken(token) { if (token) held = token; return held; }

/** The env of a board.mjs / notify.mjs child: TEAM_STATE_TOKEN is the given token, or absent without one. */
export function authEnv(token, env = process.env) {
  const out = { ...env, GIT_TERMINAL_PROMPT: '0' };
  delete out.TEAM_STATE_TOKEN;
  if (token) out.TEAM_STATE_TOKEN = token;
  return out;
}

const lastLine = (s) => String(s ?? '').trim().split(/\r?\n/).pop() || '';
const why = (r) => lastLine(r.stderr || r.stdout || r.error?.message || `exit ${r.status}`);

/** One call of scripts/<script> → spawnSync's result. `spawn` is injectable (tests never start board/notify). */
export function runCli(script, args, { root = ROOT, token = held ?? takeToken(), spawn = spawnSync, timeout = 180_000 } = {}) {
  return spawn(process.execPath, [path.join(root, 'scripts', script), ...args],
    { cwd: root, encoding: 'utf8', env: authEnv(token), timeout, maxBuffer: 32 << 20, windowsHide: true });
}

/** board.mjs <args> → its stdout (trimmed); throws on a non-zero exit. */
export function board(args, opts = {}) {
  const r = runCli('board.mjs', args, opts);
  if (r.status !== 0) throw new Error(`board.mjs ${args[0]} failed: ${why(r)}`);
  return String(r.stdout || '').trim();
}

/** create-card's output (`{ "id": … }`, BOARD.md) → the ticket id. */
export function createdId(out) {
  const text = String(out ?? '').trim();
  try { const j = JSON.parse(text); if (j && typeof j.id === 'string' && j.id) return j.id; } catch { /* not one JSON value */ }
  const line = text.split(/\r?\n/).reverse().find((l) => l.trim().startsWith('{'));
  if (line) { try { const j = JSON.parse(line); if (j?.id) return j.id; } catch { /* fall through */ } }
  throw new Error(`board.mjs create-card printed no ticket id (${lastLine(text) || 'nothing'})`);
}

/**
 * Ticket calls for the card pushers (the same shape their Notion clients had):
 *   findCards(keys) · listComments(id) · comment(id, text) · getCard(id)
 *   createCard(meta, bodyFile, attach = []) → id: one create-card with `--attach <file>` per file, so the ticket and its
 *   files (a checker's findings.json) land in one write: an intake never sees the ticket without them, and a file that
 *   cannot be attached means no ticket at all (create-card fails, this throws).
 */
export function boardClient(opts = {}) {
  const b = (...a) => board(a, opts);
  return {
    findCards: (keys) => JSON.parse(b('find-cards', ...keys.flatMap((k) => ['--source-fp', k])) || '[]'),
    listComments: (id) => JSON.parse(b('list-comments', id) || '[]'),
    comment: (id, text) => b('comment', id, text),
    getCard: (id) => JSON.parse(b('get-card', id)),
    createCard: (m, bodyFile, attach = []) => {
      const args = ['create-card', m.title, '--category', m.category, '--priority', m.priority];
      if (m.difficulty) args.push('--difficulty', m.difficulty);
      if (m.source) args.push('--source', m.source);
      if (m.target) args.push('--target', m.target);
      if (m.status) args.push('--status', m.status);
      args.push('--body-file', bodyFile);
      for (const f of attach) args.push('--attach', f);
      return createdId(b(...args));
    },
  };
}

/** notify.mjs <args> → { ok, out?, error? }. Never throws. */
export function notify(args, { log = () => {}, ...opts } = {}) {
  try {
    const r = runCli('notify.mjs', args, opts);
    if (r.status === 0) return { ok: true, out: String(r.stdout || '').trim() };
    const error = why(r);
    log(`notify ${args[0]}: failed (${error})`);
    return { ok: false, error };
  } catch (e) {
    log(`notify ${args[0]}: failed (${e.message})`);
    return { ok: false, error: e.message };
  }
}

/** Text squeezed to one plain line of at most 300 characters (a run summary is one sentence). */
export function oneSentence(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > SUMMARY_MAX ? `${s.slice(0, SUMMARY_MAX - 1)}…` : s;
}

/** The Actions run URL, or null outside GitHub Actions. */
export function actionsUrl(env = process.env) {
  return env.GITHUB_ACTIONS === 'true' && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
}

const workDir = (dir) => { if (dir) { mkdirSync(dir, { recursive: true }); return dir; } return mkdtempSync(path.join(os.tmpdir(), 'team-state-')); };

/**
 * One run record (notify.mjs run). `record`: the optional fields of BOARD.md's run record (startedAt, finishedAt, counts,
 * items, needsOwner, url); url defaults to the Actions run, items are cut to 40. Never throws. → notify()'s result.
 */
export function runRecord({ division, name, status, summary, record = {}, dir = null, log = () => {}, ...opts }) {
  if (!DIVISIONS.includes(division)) return { ok: false, error: `unknown division ${division}` };
  if (!RUN_STATUSES.includes(status)) return { ok: false, error: `unknown status ${status}` };
  try {
    const d = workDir(dir);
    const summaryFile = path.join(d, 'summary.txt');
    writeFileSync(summaryFile, `${oneSentence(summary)}\n`);
    const rec = { url: actionsUrl(), ...record };
    if (Array.isArray(rec.items)) rec.items = rec.items.slice(0, ITEMS_MAX);
    const recordFile = path.join(d, 'record.json');
    writeFileSync(recordFile, JSON.stringify(rec, null, 2) + '\n');
    const r = notify(['run', '--division', division, '--name', name, '--status', status, '--summary-file', summaryFile, '--record', recordFile], { log, ...opts });
    log(`run record ${division}/${name} ${status}: ${oneSentence(summary)}${r.ok ? '' : ' (not written)'}`);
    return r;
  } catch (e) {
    log(`run record ${division}/${name}: not written (${e.message})`);
    return { ok: false, error: e.message };
  }
}

/** One inbox item for the owner (notify.mjs needs-you). `item`: { kind, title, why, look?, ticket?, division }. Never throws. */
export function needsYou(item, { dir = null, log = () => {}, ...opts } = {}) {
  try {
    const full = { kind: 'question', ticket: null, look: null, ...item };
    if (!INBOX_KINDS.includes(full.kind)) return { ok: false, error: `unknown kind ${full.kind}` };
    const file = path.join(workDir(dir), 'needs-you.json');
    writeFileSync(file, JSON.stringify(full, null, 2) + '\n');
    const r = notify(['needs-you', file], { log, ...opts });
    log(`inbox: ${full.title}${r.ok ? '' : ' (not written)'}`);
    return r;
  } catch (e) {
    log(`inbox: not written (${e.message})`);
    return { ok: false, error: e.message };
  }
}

/** openStore() with this process's token: it reads TEAM_STATE_TOKEN from the env, where takeToken leaves none. */
function boardStore(token) {
  if (token) process.env.TEAM_STATE_TOKEN = token;
  try { return openStore(); } finally { delete process.env.TEAM_STATE_TOKEN; }
}

/**
 * Settles the open inbox item(s) of `division` titled exactly `title`: what they asked for happened without the owner.
 * Only a `failed` or `question` item without a ticket is matched, never one of a ticket, `held` or `decision`. Answered `by: 'pipeline'`, so no intake reads it as
 * his answer. Never throws. → { ok, closed: [ids] } or { ok: false, error }.
 */
export function closeItems({ division, title, note: why }, { store = null, token = held ?? takeToken(), log = () => {} } = {}) {
  try {
    const closed = (store ?? boardStore(token)).update((files) => {
      const ed = editor(files, new Date().toISOString());
      const open = ed.items().filter((i) => i.state === 'open' && !i.ticket && CLOSABLE_KINDS.includes(i.kind) && i.division === division && i.title === title);
      if (!open.length) return { result: [] };
      for (const i of open) ed.closeItem(i, { decision: 'answer', note: why, by: 'pipeline' });
      return { files: ed.done(), message: `inbox: close ${division}`, result: open.map((i) => i.id) };
    });
    log(closed.length ? `inbox: closed "${title}"` : `inbox: "${title}" is not open`);
    return { ok: true, closed };
  } catch (e) {
    log(`inbox: "${title}" not closed (${e.message})`);
    return { ok: false, error: e.message };
  }
}

/** A note into the division's current run record (never reaches the owner). Never throws. */
export const note = (division, text, opts = {}) => notify(['note', '--division', division, oneSentence(text)], opts);

function cliArgs(argv) {
  const o = { counts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error(`unexpected ${a}`);
    const v = argv[++i];
    if (v === undefined) throw new Error(`${a} needs a value`);
    if (a === '--count') { const m = /^([\w-]+)=(\d+)$/.exec(v); if (!m) throw new Error('--count key=<n>'); o.counts[m[1]] = Number(m[2]); }
    else o[a.slice(2)] = v;
  }
  return o;
}

export function cli(argv, { log = console.log, err = console.error, ...opts } = {}) {
  const [cmd, ...rest] = argv;
  if (cmd === 'board') {
    const r = runCli('board.mjs', rest, opts);
    if (r.stdout) log(String(r.stdout).trimEnd());
    if (r.status !== 0) err(`board.mjs ${rest[0] || ''} failed: ${why(r)}`);
    return r.status ?? 1;
  }
  let o;
  try { o = cliArgs(rest); } catch (e) { err(`team-state: ${e.message}`); return 2; }
  if (cmd === 'run') {
    if (!o.division || !o.name || !o.status || !o.summary) { err('team-state run: --division, --name, --status and --summary are required'); return 2; }
    let from = {};
    if (o.from) {
      try { from = JSON.parse(readFileSync(o.from, 'utf8')) || {}; } catch (e) { log(`team-state run: ${o.from} not read (${e.code || e.message}), using --status/--summary`); from = {}; }
    }
    const status = RUN_STATUSES.includes(from.status) ? from.status : o.status;
    const summary = typeof from.summary === 'string' && from.summary.trim() ? from.summary : o.summary;
    const counts = { ...o.counts };
    if (from.counts && typeof from.counts === 'object') for (const [k, v] of Object.entries(from.counts)) if (Number.isFinite(v)) counts[k] = v;
    const record = { finishedAt: new Date().toISOString() };
    if (o.started) record.startedAt = o.started;
    if (Object.keys(counts).length) record.counts = counts;
    if (o['needs-owner'] !== undefined) record.needsOwner = Number(o['needs-owner']) || 0;
    runRecord({ division: o.division, name: o.name, status, summary, record, log, ...opts });
    return 0;
  }
  if (cmd === 'needs-you') {
    if (!o.division || !o.title || !o.why) { err('team-state needs-you: --division, --title and --why are required'); return 2; }
    needsYou({ kind: o.kind || 'question', division: o.division, title: o.title, why: o.why, look: o.look || null, ticket: o.ticket || null }, { log, ...opts });
    return 0;
  }
  if (cmd === 'close') {
    if (!o.division || !o.title || !o.note) { err('team-state close: --division, --title and --note are required'); return 2; }
    closeItems({ division: o.division, title: o.title, note: o.note }, { log, ...opts });
    return 0;
  }
  err('usage: node scripts/check-core/lib/team-state.mjs run|needs-you|close|board …');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = cli(process.argv.slice(2));
