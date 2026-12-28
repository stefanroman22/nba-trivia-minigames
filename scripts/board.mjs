#!/usr/bin/env node
// The team board (docs/team/BOARD.md): tickets on the branch `team-state`, read and written through
// scripts/lib/board-store.mjs (BOARD_DIR=<dir>: a plain directory, no git). The commands and their printed JSON are
// in docs/team/BOARD.md, among them `decide`, `inbox`, `attach`,
// `pause` and `resume`. Text that came from a card, an agent or the owner goes in through --body-file / --note-file,
// never on a command line. Exit 1 on a store error, 2 on a usage error, 3 from check-pause when paused, 4 when claim,
// touch or sweep is refused (the ticket is not in the state it needs, or another claim holds it; nothing is written).
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { STATUS, loadConfig } from "./lib/team-config.mjs";
import { ATTACH_ROOT, openStore, readImageManifest } from "./lib/board-store.mjs";
import {
  DECISIONS, DIFFICULTIES, DROPPED, PRIORITIES, STATUSES, TARGETS, MAX_FILE_BYTES, allItems, allTickets, assembleSpec, claimTicket, editor,
  heldDecisionOf, isHeld, isReleasable, json, lastAlive, newTicketId, oneLine, readLog, readTicket, row, str, sweepTicket, ticketFiles, touchTicket, validId, wasDropped,
} from "./lib/board-model.mjs";
import { shipCommentText } from "./team/lib/check-card.mjs";
import { FEEDBACK_PATH, readFeedback } from "./team/lib/guidelines.mjs";

const cfg = loadConfig();
const MAX_ATTEMPTS = Number(cfg.maxAttempts ?? 2);
const [cmd, ...args] = process.argv.slice(2);

const die = (msg, code = 2) => { console.error(msg); process.exit(code); };
const arg = (a, flag) => { const i = a.indexOf(flag); return i > -1 ? a[i + 1] : undefined; };
const has = (a, flag) => a.includes(flag);
const allArgs = (a, flag) => a.flatMap((x, i) => (x === flag && a[i + 1] !== undefined ? [a[i + 1]] : []));
const readText = (f) => { if (!existsSync(f)) die(`no such file: ${f}`); return readFileSync(f, "utf8"); };
/** --note-file <path> (text from a card, an agent or the owner) or --note "<text>"; whitespace collapsed unless keep. */
const noteOf = (a, keep = false) => {
  const f = arg(a, "--note-file");
  const t = f ? readText(f) : arg(a, "--note") || "";
  return keep ? t.trim() : oneLine(t, 4000);
};
/** `--flag true|false` or a bare `--flag`. → true | false | undefined */
const boolFlag = (a, flag) => {
  const i = a.indexOf(flag);
  if (i < 0) return undefined;
  const v = a[i + 1];
  if (v === "true" || v === "false") return v === "true";
  return true;
};
const oneOf = (v, list, name) => { if (v !== undefined && !list.includes(v)) die(`${name} must be one of: ${list.join(", ")}`); return v; };
const isoArg = (a, flag) => { const v = arg(a, flag); if (v !== undefined && Number.isNaN(Date.parse(v))) die(`${flag} must be an ISO time`); return v ? new Date(v).toISOString() : undefined; };
const needId = (id) => { if (!validId(id)) die(`a ticket or inbox id is required (got ${id ?? "nothing"})`); return id; };
const out = (v) => console.log(typeof v === "string" ? v : JSON.stringify(v, null, 2));

let store;
try { store = openStore(); } catch (e) { die(`board: ${e.message}`, 1); }
const repoUrl = cfg.board?.repoUrl || "https://github.com/stefanroman22/nba-trivia-minigames";
const branch = process.env.TEAM_STATE_BRANCH || cfg.board?.branch || "team-state";
const urlOf = (id) => (store.kind === "dir" ? `board:${id}` : `${repoUrl}/blob/${branch}/tickets/${id}.md`);

/** Read the store (fresh: the branch is fetched every time). */
function read() {
  try { return store.read(); } catch (e) { die(`board: store not read (${String(e.message).split("\n")[0]})`, 1); }
}
/** One write: fn(editor) → result (printed by the caller); the files are committed and pushed as one commit. */
function write(message, fn) {
  try {
    return store.update((files) => {
      const ed = editor(files, new Date().toISOString());
      const result = fn(ed);
      return { files: ed.done(), message: `board: ${message}`, result };
    });
  } catch (e) {
    if (e.code === "NOT_FOUND") die(e.message, 1);
    if (e.code === "REFUSED") die(e.message, 4);
    die(`board: store not written (${String(e.message).split("\n")[0]})`, 1);
  }
}
const tickets = (files) => allTickets(files).map((t) => t.meta);

// ---------- reads ----------

function cmdCheckPause() {
  const c = (() => { try { return JSON.parse(str(read()["control.json"]) || "{}"); } catch { return {}; } })();
  if (c.paused === true) { console.log("PAUSED"); process.exit(3); }
  console.log("RUNNING");
}

const RANK = { P0: 0, P1: 1, P2: 2 };
function cmdListTodo() {
  const rows = tickets(read()).filter((m) => m.status === STATUS.TODO && !m.needsOwner && !m.paused)
    .sort((a, b) => (RANK[a.priority] - RANK[b.priority]) || a.createdAt.localeCompare(b.createdAt))
    .map((m) => { const { commit, needsHuman, needsOwner, paused, ...r } = row(m, urlOf(m.id)); return r; });
  out(rows);
}

function cmdListNeedsHuman() {
  out(tickets(read()).filter((m) => m.needsOwner && [STATUS.TODO, STATUS.QA].includes(m.status))
    .map((m) => ({ id: m.id, title: m.title, category: m.category, priority: m.priority, status: m.status, held: isHeld(m), branch: m.branch, url: urlOf(m.id), since: m.updatedAt })));
}

function cmdListDoneSince(iso) {
  if (!iso || Number.isNaN(Date.parse(iso))) die("list-done-since <ISO time> required");
  const since = new Date(iso).toISOString();
  out(tickets(read()).filter((m) => m.status === STATUS.DONE && (m.doneAt || m.updatedAt) >= since)
    .map((m) => ({ id: m.id, title: m.title, category: m.category, commit: m.commit, url: urlOf(m.id), doneAt: m.doneAt || m.updatedAt })));
}

function cmdListQa() {
  out(tickets(read()).filter((m) => m.status === STATUS.QA)
    .map((m) => ({ id: m.id, title: m.title, category: m.category, commit: m.commit, url: urlOf(m.id), held: isHeld(m) && m.needsOwner })));
}

function cmdListInProgress() {
  out(tickets(read()).filter((m) => m.status === STATUS.IN_PROGRESS).map((m) => ({ id: m.id, title: m.title, lastEditedTime: lastAlive(m), holder: m.holder || null })));
}

function getTicket(files, id) {
  const t = readTicket(files, needId(id));
  if (!t) die(`no ticket ${id}`, 1);
  return t;
}

function cmdGetCard(id) {
  const files = read();
  const t = getTicket(files, id);
  out({ ...row(t.meta, urlOf(t.meta.id)), status: t.meta.status, createdAt: t.meta.createdAt, updatedAt: t.meta.updatedAt, doneAt: t.meta.doneAt,
    model: t.meta.model, files: ticketFiles(files, t.meta.id).map((f) => f.name), body: t.body });
}

// Stored files are copied to .team/attachments/<id>/<name>, so a checker ticket's findings.json reaches the brief and
// scripts/ui-check/verify.mjs --from.
function cmdGetSpec(id) {
  const files = read();
  const t = getTicket(files, id);
  const dir = path.join(ATTACH_ROOT, t.meta.id);
  const stored = ticketFiles(files, t.meta.id);
  const local = (name) => {
    const f = stored.find((x) => x.name === name);
    if (!f) return null;
    try { mkdirSync(dir, { recursive: true }); const p = path.join(dir, name); writeFileSync(p, Buffer.from(files[f.path])); return p; } catch { return null; }
  };
  console.log(assembleSpec({ body: t.body, log: readLog(files, t.meta.id), files: stored, local }));
}

function cmdHeldDecision(id) {
  const files = read();
  getTicket(files, id);
  console.log(JSON.stringify(heldDecisionOf(readLog(files, id))));
}

function cmdListComments(id) {
  const files = read();
  getTicket(files, id);
  out(readLog(files, id).map((l, n) => ({ id: `${id}#${n + 1}`, created: l.at, by: l.by, kind: l.kind, text: l.text || (l.kind === "decision" ? `${l.decision}${l.note ? ` — ${l.note}` : ""}` : "") })));
}

// --releasable: the Backlog tickets the owner agent may release by itself (board-model isReleasable), oldest first.
function cmdFindCards(a) {
  const fps = allArgs(a, "--source-fp"), words = arg(a, "--title");
  const status = arg(a, "--status"), releasable = has(a, "--releasable");
  if (!fps.length && !words && !status && !releasable) die("--source-fp <key> (repeatable), --title <words>, --status <status> or --releasable required");
  const terms = String(words || "").toLowerCase().split(/\s+/).filter(Boolean);
  const files = read();
  out(tickets(files).filter((m) => (!status || m.status === status)
    && (fps.length ? fps.some((fp) => m.source.includes(fp)) : terms.every((w) => m.title.toLowerCase().includes(w)))
    && (!releasable || isReleasable(m, readLog(files, m.id))))
    .sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id))
    .map((m) => ({ ...row(m, urlOf(m.id)), status: m.status, created: m.createdAt })));
}

function cmdFindByCommit(a) {
  const shas = [...new Set(a.filter((x) => /^[0-9a-f]{7,40}$/i.test(x)).map((s) => s.slice(0, 12).toLowerCase()))].slice(0, 50);
  if (!shas.length) die("find-by-commit <sha> [<sha> …] required");
  out(tickets(read()).filter((m) => m.commit && shas.some((s) => m.commit.toLowerCase().includes(s))).map((m) => ({ ...row(m, urlOf(m.id)), status: m.status })));
}

function cmdInbox(a) {
  const items = allItems(read());
  out(has(a, "--all") ? items : items.filter((i) => i.state === "open"));
}

// ---------- writes ----------

const tokenArg = (a) => { const t = arg(a, "--token"); if (has(a, "--token") && !/^[a-z0-9][\w-]{7,63}$/i.test(t || "")) die("--token must be the token `claim` printed"); return t; };

// claim <id> [--model <m>] [--token <t>]: prints `claimed <token>`. --token only for a claim this run already holds.
function cmdClaim(id, a) {
  const model = arg(a, "--model") || "";
  // made outside the write: a write applied again after a rejected push is still the same claim
  const token = tokenArg(a) || randomUUID();
  write(`claim ${needId(id)}`, (ed) => claimTicket(ed, id, { model, token }));
  console.log(`claimed ${token}`);
}

// touch <id> --token <t>: the heartbeat of the run that holds the ticket, and its check before it ships.
function cmdTouch(id, a) {
  const token = tokenArg(a);
  if (!token) die("touch <id> --token <token> required");
  write(`touch ${needId(id)}`, (ed) => touchTicket(ed, id, { token }));
  console.log("touched");
}

// sweep <id> --max-age <min>: a dead run's ticket back to To Do (scripts/team/intake.mjs).
function cmdSweep(id, a) {
  const maxAgeMin = Number(arg(a, "--max-age"));
  if (!(maxAgeMin > 0)) die("sweep <id> --max-age <minutes> required");
  write(`sweep ${needId(id)}`, (ed) => sweepTicket(ed, id, { maxAgeMin }));
  console.log("swept");
}

function cmdShipCard(id, a) {
  const commit = arg(a, "--commit"), br = arg(a, "--branch"), model = arg(a, "--model") || "", devUrl = arg(a, "--dev-url") || cfg.devSiteUrl || "";
  const target = arg(a, "--target") || "dev", pr = arg(a, "--pr");
  if (!commit) die("--commit required");
  write(`ship ${needId(id)}`, (ed) => {
    ed.must(id);
    ed.put(id, { status: STATUS.QA, commit, ...(br ? { branch: br } : {}), model });
    ed.log(id, { kind: "ship", text: shipCommentText({ sha: commit, target, pr, devUrl }), commit, target, ...(pr ? { pr } : {}) });
  });
  console.log("shipped");
}

function cmdFailCard(id, a) {
  const stage = arg(a, "--stage") || "unknown";
  const reason = arg(a, "--reason-file") ? oneLine(readText(arg(a, "--reason-file")), 300) : arg(a, "--reason") || "";
  const pm = arg(a, "--postmortem-file") ? readText(arg(a, "--postmortem-file")).trim() : reason;
  const res = write(`fail ${needId(id)}`, (ed) => {
    const t = ed.must(id);
    const attempts = t.meta.attempts + 1;
    const needsHuman = attempts >= MAX_ATTEMPTS;
    ed.put(id, { status: STATUS.TODO, attempts, needsOwner: needsHuman });
    const head = `❌ attempt ${attempts}/${MAX_ATTEMPTS} failed at ${stage}: ${reason}` + (needsHuman ? " — needs the owner (the triage decides who unblocks it)." : " — back in To Do, retries next run.");
    ed.log(id, { kind: "fail", text: `${head}\n\n${pm}`, stage, attempts });
    return { attempts, needsHuman, maxAttempts: MAX_ATTEMPTS };
  });
  console.log(JSON.stringify(res));
}

// Owner gate: the finished work waits for the owner on review/<slug>. QA + needsOwner keeps it out of the To Do
// queue and out of the promotion (no commit). The hold line, the status, the inbox item and its pictures (--images
// <manifest>, or --no-image-file <why there is none>) are one commit.
function cmdHoldCard(id, a) {
  const br = arg(a, "--branch"), model = arg(a, "--model");
  if (!br) die("--branch required");
  const reason = (arg(a, "--note-file") ? noteOf(a) : arg(a, "--reason")) || "needs the owner";
  const kind = arg(a, "--kind") === "direction" ? "question" : "held";
  const manifest = arg(a, "--images"), noImage = arg(a, "--no-image-file") ? oneLine(readText(arg(a, "--no-image-file")), 300) : "";
  let pictures = null;
  try { if (manifest) pictures = readImageManifest(manifest); } catch (e) { die(`--images ${manifest}: ${e.message}`); }
  write(`hold ${needId(id)}`, (ed) => {
    const t = ed.must(id);
    ed.log(id, { kind: "hold", text: `🟡 held for the owner on ${br}: ${reason}`, branch: br });
    ed.put(id, { status: STATUS.QA, needsOwner: true, branch: br, commit: "", ...(model ? { model } : {}) });
    ed.openItem({ kind, ticket: id, division: "team", title: t.meta.title, why: reason, look: kind === "held" ? `branch ${br}` : null, priority: t.meta.priority, category: t.meta.category,
      ...(pictures ? { images: ed.addImages(id, pictures) } : { noImage }) });
  });
  console.log("held");
}

// A ticket out of attempts gets ONE triage by the owner agent. retry: one more attempt, with the guidance in the spec.
// backlog: out of the queue, quietly. (action "owner" is notify.mjs fail: fail-card already set needsOwner.)
function cmdTriageCard(id, a) {
  const action = arg(a, "--action"), note = noteOf(a);
  if (!["retry", "backlog"].includes(action)) die("--action must be retry or backlog");
  if (action === "retry" && !note) die("--note-file (the guidance for the next attempt) is required for retry");
  write(`triage ${needId(id)} ${action}`, (ed) => {
    ed.must(id);
    if (action === "retry") ed.put(id, { status: STATUS.TODO, needsOwner: false, attempts: Math.max(0, MAX_ATTEMPTS - 1) });
    else ed.put(id, { status: STATUS.BACKLOG, needsOwner: false });
    ed.log(id, { kind: "triage", by: "owner-agent", action, text: note });
    for (const it of ed.openItemsOf(id)) ed.closeItem(it, { decision: "answer", note: `resolved by the triage (${action})`, by: "owner-agent" });
  });
  console.log(action === "retry" ? "retrying" : "backlog");
}

function cmdMarkDone(id) {
  write(`done ${needId(id)}`, (ed) => {
    ed.must(id);
    ed.put(id, { status: STATUS.DONE, needsOwner: false });
    ed.log(id, { kind: "comment", text: "🚀 in production" });
    for (const it of ed.openItemsOf(id)) ed.closeItem(it, { decision: "answer", note: "in production", by: "pipeline" });
  });
  console.log("done");
}

function cmdSetStatus(id, status) {
  oneOf(status, STATUSES, "status");
  write(`status ${needId(id)} ${status}`, (ed) => { ed.must(id); ed.put(id, { status }); });
  console.log("status set");
}

/** Why a parked ticket needs the owner: the newest pipeline line on it. */
const lastWhy = (log) => [...log].reverse().find((l) => ["comment", "ship", "fail", "hold"].includes(l.kind) && l.text)?.text || "it needs you";

function cmdSetProps(id, a) {
  const p = {};
  for (const [flag, key] of [["--branch", "branch"], ["--commit", "commit"], ["--category", "category"], ["--title", "title"], ["--source", "source"], ["--model", "model"]]) {
    const v = arg(a, flag); if (v !== undefined) p[key] = v;
  }
  const pri = oneOf(arg(a, "--priority"), PRIORITIES, "--priority"); if (pri) p.priority = pri;
  const diff = oneOf(arg(a, "--difficulty"), DIFFICULTIES, "--difficulty"); if (diff) p.difficulty = diff;
  const target = oneOf(arg(a, "--target"), TARGETS, "--target"); if (target) p.target = target;
  const needs = has(a, "--no-needs-human") || has(a, "--no-needs-owner") ? false : boolFlag(a, "--needs-human") ?? boolFlag(a, "--needs-owner");
  if (needs !== undefined) p.needsOwner = needs;
  const paused = has(a, "--no-paused") ? false : boolFlag(a, "--paused");
  if (paused !== undefined) p.paused = paused;
  write(`props ${needId(id)}`, (ed) => {
    const t = ed.must(id);
    const m = ed.put(id, p);
    if (needs === true && !ed.openItemsOf(id).length) {
      const kind = isHeld(m) ? "held" : m.status === STATUS.TODO ? "failed" : "question";
      ed.openItem({ kind, ticket: id, title: m.title, why: lastWhy(readLog(ed.files, id)), look: m.branch || null });
    }
    if (needs === false && t.meta.needsOwner) for (const it of ed.openItemsOf(id)) ed.closeItem(it, { decision: "answer", note: "cleared", by: "pipeline" });
  });
  console.log("props set");
}

// comment <id> <text…> | --note-file <file>  [--by <who>] [--mention: the owner must look → an inbox item]
// --by owner is refused: the spec shows a comment under its author, and only `decide` writes as the owner.
function cmdComment(id, a) {
  const by = arg(a, "--by") || "pipeline";
  if (by.trim().toLowerCase() === "owner") die("comment --by owner is refused: only `decide` writes as the owner (the owner agent is --by owner-agent)");
  const flags = new Set(["--by", "--note-file", "--note", "--division"]);
  const words = a.filter((x, i) => x !== "--mention" && !flags.has(x) && !flags.has(a[i - 1]));
  const text = arg(a, "--note-file") || arg(a, "--note") ? noteOf(a, true) : words.join(" ").trim();
  if (!text) die("comment <id> <text> or --note-file <file> required");
  write(`comment ${needId(id)}`, (ed) => {
    const t = ed.must(id);
    ed.log(id, { kind: "comment", by, text });
    if (has(a, "--mention")) ed.openItem({ kind: "failed", ticket: id, division: arg(a, "--division") || "team", title: t.meta.title, why: text, look: t.meta.branch || null });
  });
  console.log("commented");
}

function attachTo(ed, id, file) {
  if (!existsSync(file)) die(`no such file: ${file}`);
  const buf = readFileSync(file);
  if (buf.length > MAX_FILE_BYTES) die(`${file} is larger than 1 MB`);
  return ed.addFile(id, path.basename(file), buf);
}

function cmdAttach(id, file) {
  if (!file) die("attach <id> <file> required");
  const name = write(`attach ${needId(id)}`, (ed) => { ed.must(id); return attachTo(ed, id, file); });
  out({ id, file: name });
}

// create-card "<title>" [--body-file <md> | --body <text>] [--attach <file>]… and every front matter key as a flag:
// --status --priority --category --difficulty --target --source --needs-owner [true|false] --paused --attempts --branch
// --commit --model --created-at --updated-at --done-at. Prints {"id": …} on one line.
function cmdCreateCard(title, a) {
  if (!title || title.startsWith("--")) die('create-card "<title>" required');
  const status = oneOf(arg(a, "--status") || STATUS.TODO, STATUSES, "--status");
  const meta = {
    title: oneLine(title, 200), status,
    priority: oneOf(arg(a, "--priority") || "P1", PRIORITIES, "--priority"),
    category: arg(a, "--category") || "backend",
    difficulty: oneOf(arg(a, "--difficulty"), DIFFICULTIES, "--difficulty") || "",
    target: oneOf(arg(a, "--target"), TARGETS, "--target") || "dev",
    source: arg(a, "--source") || "",
    needsOwner: (has(a, "--needs-human") ? true : boolFlag(a, "--needs-owner")) === true,
    paused: boolFlag(a, "--paused") === true,
    attempts: Number(arg(a, "--attempts") || 0) || 0,
    branch: arg(a, "--branch") || "", commit: arg(a, "--commit") || "", model: arg(a, "--model") || "",
  };
  const createdAt = isoArg(a, "--created-at"), updatedAt = isoArg(a, "--updated-at"), doneAt = isoArg(a, "--done-at");
  const bodyFile = arg(a, "--body-file");
  const bodyIn = bodyFile ? readText(bodyFile) : arg(a, "--body") || "";
  const attach = allArgs(a, "--attach");
  for (const f of attach) if (!existsSync(f)) die(`no such file: ${f}`);
  const id = write(`create ${oneLine(title, 60)}`, (ed) => {
    const at = createdAt || ed.now;
    const newId = newTicketId(ed.files, title, at);
    // ![caption](local image) lines: the image is stored with the ticket and the line points at it
    const body = bodyIn.replace(/\r\n/g, "\n").split("\n").map((line) => {
      const m = /^!\[([^\]]*)\]\((.+)\)\s*$/.exec(line.trim());
      if (!m || /^(https?:|files\/)/.test(m[2])) return line;
      const p = path.resolve(m[2]);
      if (!existsSync(p)) return line;
      return `![${m[1]}](files/${attachTo(ed, newId, p)})`;
    }).join("\n");
    const m = ed.put(newId, { ...meta, createdAt: at, ...(updatedAt ? { updatedAt } : {}), ...(status === STATUS.DONE ? { doneAt: doneAt || at } : doneAt ? { doneAt } : {}) }, body);
    for (const f of attach) attachTo(ed, newId, f);
    if (m.needsOwner && ![STATUS.DONE, STATUS.BACKLOG].includes(m.status)) {
      const why = body.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#")) || "it needs you before it can be built";
      ed.openItem({ kind: isHeld(m) ? "held" : "question", ticket: newId, title: m.title, why, look: m.branch || null });
    }
    return newId;
  });
  console.log(JSON.stringify({ id }));
}

function cmdArchiveCard(id) {
  write(`archive ${needId(id)}`, (ed) => {
    ed.must(id);
    ed.put(id, { archived: true, needsOwner: false });
    for (const it of ed.openItemsOf(id)) ed.closeItem(it, { decision: "answer", note: "archived", by: "pipeline" });
  });
  console.log("archived");
}

function setPause(paused, a) {
  const note = noteOf(a);
  write(paused ? "pause" : "resume", (ed) => { ed.files["control.json"] = JSON.stringify({ paused, at: ed.now, ...(note ? { note } : {}) }, null, 2) + "\n"; });
  console.log(paused ? "PAUSED" : "RUNNING");
}

// decide <ticket or inbox id> approved|changes|answer --note-file <file> [--backlog]
// decide <rules ticket id> answer --note-file <file> --drop-rule <ref>: he drops one guideline rule (dropRule below)
// The owner's answer, given in a chat (the team-report skill). The only writer of a `decision` line, which is the only
// thing the pipeline reads as his approval (held-decision). Refused inside a pipeline run (TEAM_PIPELINE_RUN=1).
function cmdDecide(id, decision, a) {
  if (process.env.TEAM_PIPELINE_RUN === "1") die("decide records the owner's own answer: it is never run inside a pipeline run", 1);
  needId(id);
  oneOf(decision, DECISIONS, "the decision");
  const note = noteOf(a, true);
  if (decision !== "approved" && !note) die("--note-file with his words is required for changes and answer");
  if (has(a, "--drop-rule")) return dropRule(id, decision, note, a);
  const toBacklog = has(a, "--backlog");
  const res = write(`decide ${id} ${decision}`, (ed) => {
    const answer = { decision, note, by: "owner" };
    if (id.startsWith("i-")) {
      const item = ed.items().find((i) => i.id === id);
      if (!item) throw Object.assign(new Error(`no inbox item ${id}`), { code: "NOT_FOUND" });
      if (!item.ticket) {
        const recorded = toBacklog ? DROPPED : decision;
        return { item: ed.closeItem(item, { ...answer, decision: recorded }).id, ticket: null, decision: recorded };
      }
      return decideTicket(ed, item.ticket, decision, note, toBacklog);
    }
    return decideTicket(ed, id, decision, note, toBacklog);
  });
  out(res);
}

/** His "drop that one": the decision line and the drop, which the next `owner-feedback.mjs file` turns into a removal.
 *  The rules ticket keeps its status and its inbox item, and no follow-up ticket is filed. */
function dropRule(id, decision, note, a) {
  const ref = arg(a, "--drop-rule");
  if (decision !== "answer" || !ref || ref.startsWith("--") || has(a, "--backlog")) die("decide <rules ticket id> answer --note-file <file> --drop-rule <ref> (without --backlog)");
  out(write(`decide ${id} drop a rule`, (ed) => {
    ed.must(id);
    const feedback = readFeedback(ed.files);
    const filed = feedback.rules.find((r) => r.ref === ref && r.ticket === id);
    if (!filed) throw Object.assign(new Error(`no rule ${ref} was filed on ${id}`), { code: "NOT_FOUND" });
    ed.log(id, { kind: "decision", by: "owner", decision: "answer", note, dropRule: ref });
    if (!feedback.drops.some((d) => d.ref === ref)) feedback.drops.push({ ref, rule: filed.rule, file: filed.file, at: ed.now, note, ticket: null });
    ed.files[FEEDBACK_PATH] = json(feedback);
    return { ticket: id, decision: "answer", droppedRule: ref };
  }));
}

function decideTicket(ed, id, decision, note, toBacklog) {
  const t = ed.must(id);
  const m = t.meta;
  const held = isHeld(m) && m.needsOwner;
  const dropped = wasDropped(readLog(ed.files, id));
  // --backlog: he dropped it ("drop it", "not now"). Otherwise his words on held work are the change to make.
  const recorded = toBacklog ? DROPPED : held && decision === "answer" ? "changes" : decision;
  const result = { ticket: id, decision: recorded };
  ed.log(id, { kind: "decision", by: "owner", decision: recorded, note });
  // dropped: parked out of every queue (paused, so nobody releases it by rule); its attempts are left as they are
  if (toBacklog) ed.put(id, { status: STATUS.BACKLOG, needsOwner: false, paused: true });
  else if (held || (m.needsOwner && m.status === STATUS.TODO)) ed.put(id, { status: STATUS.TODO, needsOwner: false, attempts: 0 });
  // a question waiting in Backlog for his yes (the owner agent filed it there, needsOwner), or a ticket he dropped
  // earlier: any answer of his releases it, his words going with it as the decision line
  else if (m.status === STATUS.BACKLOG && (m.needsOwner || (dropped && m.paused))) ed.put(id, { status: STATUS.TODO, needsOwner: false, paused: false, attempts: 0 });
  else if ([STATUS.QA, STATUS.DONE].includes(m.status) && decision !== "approved") {
    // shipped work he wants changed: a follow-up ticket with his words (what a 🔄 on a shipped card did)
    const fid = newTicketId(ed.files, `Follow-up: ${m.title}`, ed.now);
    ed.put(fid, { title: `Follow-up: ${m.title}`, status: STATUS.TODO, priority: m.priority, category: m.category, target: "dev", source: `owner chat ${ed.now.slice(0, 10)}`, createdAt: ed.now },
      `## Goal\n${note}\n\n## Context\nThe owner's answer on ${id} (${m.title}), which is already shipped (${m.commit || "no commit"}).\n`);
    if (m.needsOwner) ed.put(id, { needsOwner: false });
    result.followUp = fid;
  } else if (m.needsOwner) ed.put(id, { needsOwner: false });
  result.status = ed.ticket(id).meta.status;
  result.closed = ed.openItemsOf(id).map((it) => ed.closeItem(it, { decision: recorded, note, by: "owner" }).id);
  return result;
}

const run = {
  "check-pause": cmdCheckPause,
  "pause": () => setPause(true, args),
  "resume": () => setPause(false, args),
  "list-todo": cmdListTodo,
  "list-qa": cmdListQa,
  "list-needs-human": cmdListNeedsHuman,
  "list-done-since": () => cmdListDoneSince(args[0]),
  "list-in-progress": cmdListInProgress,
  "get-spec": () => cmdGetSpec(args[0]),
  "get-card": () => cmdGetCard(args[0]),
  "held-decision": () => cmdHeldDecision(args[0]),
  "list-comments": () => cmdListComments(args[0]),
  "find-cards": () => cmdFindCards(args),
  "find-by-commit": () => cmdFindByCommit(args),
  "inbox": () => cmdInbox(args),
  "claim": () => cmdClaim(args[0], args.slice(1)),
  "touch": () => cmdTouch(args[0], args.slice(1)),
  "sweep": () => cmdSweep(args[0], args.slice(1)),
  "ship-card": () => cmdShipCard(args[0], args.slice(1)),
  "fail-card": () => cmdFailCard(args[0], args.slice(1)),
  "hold-card": () => cmdHoldCard(args[0], args.slice(1)),
  "triage-card": () => cmdTriageCard(args[0], args.slice(1)),
  "mark-done": () => cmdMarkDone(args[0]),
  "set-status": () => cmdSetStatus(args[0], args[1]),
  "set-props": () => cmdSetProps(args[0], args.slice(1)),
  "comment": () => cmdComment(args[0], args.slice(1)),
  "attach": () => cmdAttach(args[0], args[1]),
  "create-card": () => cmdCreateCard(args[0], args.slice(1)),
  "archive-card": () => cmdArchiveCard(args[0]),
  "decide": () => cmdDecide(args[0], args[1], args.slice(2)),
}[cmd];
if (!run) die(`Unknown command: ${cmd ?? "(none)"}`);
run();
