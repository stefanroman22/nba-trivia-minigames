#!/usr/bin/env node
// What reaches the owner, and the record of what ran (docs/team/BOARD.md). It replaced scripts/slack.mjs: no token, no
// network but git, and it never fails a run: any error is a warning on stderr and exit 0.
//   needs-you <json file>    an inbox item (a held ticket, a question): what reaches him
//   fail <json file>         a failure only he can unblock: an inbox item of kind `failed`
//   run --division <d> --name <n> --status ok|partial|failed|skipped --summary-file <file> [--record <json file>]
//   note --division <d> <text…> | --note-file <file>     into the division's current run record; never reaches him
//   report [--window morning|evening] [--inbox] [--now <iso>] [--no-git]   his overview as Markdown
//   images-sent <item id>...  the pictures of these items were sent to him: the next report lists them as already sent
//   decisions [--division <d>|all] [--peek]   inbox items he answered since the last call (the pipeline's intake)
// needs-you and fail take the pictures for him too (docs/team/BOARD.md): "images": [{ "file", "caption" }] on an item
// with a ticket (relative files from the JSON file), or "noImage": "<why there is none>". `report` copies them to
// .team/attachments/<ticket>/ and prints the local paths.
// Routine or not: an item whose title (and why) matches a rule of config notify.mute, and not its `unless`, is recorded
// as a note instead of an inbox item.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, STATUS, loadConfig } from "./lib/team-config.mjs";
import { ATTACH_ROOT, openStore, readImages } from "./lib/board-store.mjs";
import { INBOX_KINDS, MAX_IMAGES, RUN_STATUSES, allItems, allRuns, allTickets, editor, filesDir, inboxPath, isHeld, json, oneLine, str, validId } from "./lib/board-model.mjs";
import { inboxText, muted, reportText } from "./lib/report-format.mjs";
import { reportSlot } from "./lib/report-window.mjs";
import { allAnswers, readFeedback } from "./team/lib/guidelines.mjs";

const cfg = loadConfig();
const [cmd, ...args] = process.argv.slice(2);
const say = (msg) => console.error(`notify: warning: ${msg}`);
const warn = (msg) => { say(msg); process.exit(0); };
const arg = (flag) => { const i = args.indexOf(flag); return i > -1 ? args[i + 1] : undefined; };
const has = (flag) => args.includes(flag);
const readJsonFile = (f) => { if (!f || !existsSync(f)) warn(`no such file: ${f ?? "(none)"}`); return JSON.parse(readFileSync(f, "utf8").replace(/^﻿/, "")); };
const DIVISION_RX = /^[a-z][a-z0-9-]{0,30}$/;
const division = (d, fallback = "team") => { const v = d || fallback; if (!DIVISION_RX.test(v)) warn(`bad division "${v}"`); return v; };
const store = (() => { try { return openStore(); } catch (e) { return warn(e.message); } })();
function write(message, fn) {
  return store.update((files) => {
    const ed = editor(files, new Date().toISOString());
    const result = fn(ed);
    return { files: ed.done(), message: `notify: ${message}`, result };
  });
}
const parse = (v, d) => { try { return JSON.parse(str(v)); } catch { return d; } };
const currentPath = (d) => `runs/${d}/current.json`;

function addNote(ed, d, text) {
  const cur = parse(ed.files[currentPath(d)], { notes: [] });
  cur.notes = [...(cur.notes || []), { at: ed.now, text: oneLine(text, 600) }].slice(-100);
  ed.files[currentPath(d)] = JSON.stringify(cur, null, 2) + "\n";
}

/** The pictures of a needs-you / fail JSON; a bad one is a warning and the item goes without it. */
function picturesOf(j, ticket) {
  if (!j.images) return [];
  if (!ticket) { say("images need a ticket: the item goes without them"); return []; }
  const good = [j.images].flat().flatMap((e) => { try { return readImages([e], path.dirname(path.resolve(args[0]))); } catch (err) { say(`image left out: ${err.message}`); return []; } });
  if (good.length > MAX_IMAGES) say(`only the first ${MAX_IMAGES} images are kept`);
  return good.slice(0, MAX_IMAGES);
}

/** needs-you / fail: one inbox item from a JSON file (hold.mjs, owner-gate, the triage, the divisions). */
function cmdItem(defaultKind) {
  const j = readJsonFile(args[0]);
  const d = division(j.division);
  const ticket = j.ticket || j.pageId || null;
  let kind = INBOX_KINDS.includes(j.kind) ? j.kind : j.kind === "direction" ? "question" : j.kind === "review" ? "held" : defaultKind;
  if (!kind) kind = ticket && /^review\//.test(j.branch || "") ? "held" : "question";
  const title = oneLine(j.title, 200) || "(untitled)";
  const why = oneLine(j.why || j.question || (j.stage ? `failed at ${j.stage}: ${j.reason || ""}` : j.reason), 600);
  const rule = muted(`${title}\n${why}`, cfg.notify?.mute);
  if (rule) {
    write(`note ${d}`, (ed) => addNote(ed, d, `${title}: ${why}`));
    console.log(`note (routine, notify.mute "${rule.match}"): ${title}`);
    return;
  }
  const pictures = picturesOf(j, ticket);
  const item = write(`inbox ${d} ${kind}`, (ed) => ed.openItem({
    images: pictures.length && ed.ticket(ticket) ? ed.addImages(ticket, pictures) : undefined, noImage: j.noImage,
    kind, ticket, division: d, title, why, look: j.look || null,
    did: j.did, open: Array.isArray(j.open) ? j.open.slice(0, 5) : undefined, branch: j.branch, priority: j.priority, category: j.category, rounds: j.rounds, key: j.key,
  }));
  console.log(JSON.stringify({ id: item.id, kind: item.kind, state: item.state }));
}

const compact = (iso) => iso.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z").replace(/(T\d{4})\d{2}Z$/, "$1Z");
function cmdRun() {
  const d = division(arg("--division"), null);
  const status = arg("--status");
  if (!RUN_STATUSES.includes(status)) warn(`--status must be one of ${RUN_STATUSES.join(", ")}`);
  const sf = arg("--summary-file");
  const summary = oneLine(sf && existsSync(sf) ? readFileSync(sf, "utf8") : arg("--summary") || "", 300);
  const rec = arg("--record") ? readJsonFile(arg("--record")) : {};
  const out = write(`run ${d} ${status}`, (ed) => {
    const finishedAt = rec.finishedAt ? new Date(rec.finishedAt).toISOString() : ed.now;
    const startedAt = rec.startedAt ? new Date(rec.startedAt).toISOString() : finishedAt;
    const base = `${d}-${compact(startedAt)}`;
    let id = base, n = 2;
    while (ed.files[`runs/${d}/${id}.json`] !== undefined) id = `${base}-${n++}`;
    const cur = parse(ed.files[currentPath(d)], { notes: [] });
    const record = {
      id, division: d, name: oneLine(arg("--name") || rec.name || d, 80), startedAt, finishedAt, status, summary: summary || rec.summary || "",
      counts: rec.counts && typeof rec.counts === "object" ? rec.counts : {},
      items: (Array.isArray(rec.items) ? rec.items : []).slice(0, 40).map((x) => ({ title: oneLine(x.title, 200), result: x.result, ref: x.ref ?? null })),
      needsOwner: Number.isFinite(rec.needsOwner) ? rec.needsOwner : allItems(ed.files).filter((i) => i.state === "open" && i.division === d).length,
      url: rec.url || null, notes: (cur.notes || []).slice(-40),
    };
    ed.files[`runs/${d}/${id}.json`] = JSON.stringify(record, null, 2) + "\n";
    delete ed.files[currentPath(d)];
    return record;
  });
  console.log(JSON.stringify({ id: out.id, needsOwner: out.needsOwner }));
}

function cmdNote() {
  const d = division(arg("--division"));
  const f = arg("--note-file");
  const skip = new Set(["--division", "--note-file"]);
  const text = f ? (existsSync(f) ? readFileSync(f, "utf8") : "") : args.filter((x, i) => !skip.has(x) && !skip.has(args[i - 1])).join(" ");
  if (!text.trim()) warn("note: no text");
  write(`note ${d}`, (ed) => addNote(ed, d, text));
  console.log("noted");
}

/** The items with their stored images copied to this machine (`path`); an image no longer on the ticket is left out. */
function withLocalImages(files, open) {
  return open.map((it) => {
    if (!it.images || !validId(it.ticket)) return it;
    const dir = path.join(ATTACH_ROOT, it.ticket);
    const images = it.images.map((i) => ({ ...i, name: path.basename(String(i.name)) })).filter((i) => files[filesDir(it.ticket) + i.name] !== undefined).map((i) => {
      const p = path.join(dir, i.name);
      try { mkdirSync(dir, { recursive: true }); writeFileSync(p, Buffer.from(files[filesDir(it.ticket) + i.name])); return { ...i, path: p }; } catch { return i; }
    });
    return { ...it, images };
  });
}

/** Open inbox items, plus a line for every ticket that needs him and has no open item (nothing is ever parked silently). */
function openForOwner(files) {
  const open = allItems(files).filter((i) => i.state === "open");
  for (const t of allTickets(files)) {
    const m = t.meta;
    if (!m.needsOwner || ![STATUS.TODO, STATUS.QA].includes(m.status) || open.some((i) => i.ticket === m.id)) continue;
    open.push({ id: m.id, kind: isHeld(m) ? "held" : m.status === STATUS.TODO ? "failed" : "question", ticket: m.id, division: "team", title: m.title, why: isHeld(m) ? `held on ${m.branch}` : "parked for you after its attempts ran out", look: m.branch || null });
  }
  return open;
}

/** Where the ticket that adds a rule to the guidelines stands. */
function ruleState(m) {
  if (m?.needsOwner) return "held for you";
  if (m?.status === STATUS.DONE) return "in production";
  if (m?.status === STATUS.QA) return "on dev, waits for your release";
  return m?.status === STATUS.BACKLOG ? "parked" : "queued";
}

function git(...a) { return execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 }).trim(); }

function cmdReport() {
  const now = arg("--now") ? new Date(arg("--now")) : new Date();
  if (Number.isNaN(now.getTime())) warn("--now must be an ISO time");
  const files = store.read();
  const inbox = has("--inbox");
  const open = inbox ? openForOwner(files) : withLocalImages(files, openForOwner(files));
  if (inbox) { console.log(open.length ? inboxText(open, { files: false }).join("\n") : "Nothing needs you."); return; }
  const which = arg("--window");
  if (which && !["morning", "evening"].includes(which)) warn("--window must be morning or evening");
  const w = reportSlot(now, cfg.report || {}, which || null);
  const prev = reportSlot(new Date(w.start.getTime() + 60_000), cfg.report || {}, null, 0);
  const [start, end] = [w.start.toISOString(), w.end.toISOString()];
  const metas = allTickets(files).map((t) => t.meta);
  const inWin = (iso) => iso && iso >= start && iso < end;
  const warnings = [];
  const inProduction = metas.filter((m) => m.status === STATUS.DONE && inWin(m.doneAt)).map((m) => ({ id: m.id, title: m.title, commit: m.commit }));
  let otherMain = 0;
  if (!has("--no-git")) {
    try {
      git("fetch", "--quiet", "origin", "main");
      const commits = git("log", "origin/main", `--since=${start}`, `--until=${end}`, "--no-merges", "--format=%H%x1f%s").split("\n").filter(Boolean).map((l) => l.split("\x1f"));
      const known = metas.filter((m) => m.commit).map((m) => m.commit.toLowerCase());
      for (const [sha, subject] of commits) {
        if (/^chore: back-merge/.test(subject)) continue;
        const m = metas.find((x) => x.commit && sha.toLowerCase().startsWith(x.commit.toLowerCase().slice(0, 12)));
        if (m && !inProduction.some((p) => p.id === m.id)) inProduction.push({ id: m.id, title: m.title, commit: sha });
        else if (!known.some((k) => sha.toLowerCase().startsWith(k.slice(0, 12)))) otherMain += 1;
      }
    } catch (e) { warnings.push(`git log of main (${String(e.message).split("\n")[0].slice(0, 120)})`); }
  }
  const onDev = metas.filter((m) => m.status === STATUS.QA && m.commit && !isHeld(m)).map((m) => ({ id: m.id, title: m.title }));
  let promote = null;
  if (onDev.length && !has("--no-git")) {
    try { git("fetch", "--quiet", "origin", "main", "dev"); promote = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, "scripts/team/promote-gate.mjs")], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 })); }
    catch { warnings.push("the promote gate"); }
  }
  const runs = allRuns(files).map((r) => r.rec).filter((r) => inWin(r.finishedAt || r.startedAt));
  const queue = {
    todo: metas.filter((m) => m.status === STATUS.TODO && !m.needsOwner).length,
    inProgress: metas.filter((m) => m.status === STATUS.IN_PROGRESS).length,
    held: metas.filter((m) => m.needsOwner && [STATUS.TODO, STATUS.QA].includes(m.status)).length,
    backlog: metas.filter((m) => m.status === STATUS.BACKLOG).length,
  };
  const feedback = readFeedback(files);
  const said = new Map(allAnswers(files).map((a) => [a.ref, a.note]));
  const dropped = new Set(feedback.drops.map((d) => d.ref));
  const rules = feedback.rules.filter((r) => inWin(r.at)).map((r) => ({
    ...r, note: said.get(r.ref) || "", state: dropped.has(r.ref) ? "dropped" : ruleState(metas.find((m) => m.id === r.ticket)),
  }));
  const { text } = reportText({ window: { label: w.label, startLabel: prev.label }, open, rules, inProduction, onDev, promote, otherMain, runs, queue, warnings });
  console.log(text);
}

function cmdImagesSent() {
  if (!args.length) warn("images-sent <item id>... required");
  const marked = write("images sent", (ed) => ed.items().filter((i) => args.includes(i.id) && i.images?.length).map((i) => {
    ed.files[inboxPath(i.id)] = json({ ...i, imagesSent: [...new Set([...(i.imagesSent || []), ...i.images.map((x) => x.name)])] });
    return i.id;
  }));
  for (const id of args) if (!marked.includes(id)) say(`no item ${id} with images`);
  console.log(JSON.stringify({ sent: marked }));
}

function cmdDecisions() {
  const d = arg("--division") || "team";
  const cursorPath = "inbox/cursor.json";
  const pick = (files) => {
    const cursor = parse(files[cursorPath], {});
    const since = d === "all" ? "" : cursor[d] || "";
    return allItems(files).filter((i) => i.state === "answered" && i.answer && (i.answer.by || "owner") === "owner" && (d === "all" || i.division === d) && String(i.answer.at) > since)
      .map((i) => ({ id: i.id, ticket: i.ticket, division: i.division, kind: i.kind, title: i.title, decision: i.answer.decision, note: i.answer.note, at: i.answer.at }));
  };
  if (has("--peek") || d === "all") { console.log(JSON.stringify(pick(store.read()), null, 2)); return; }
  const list = write(`decisions read by ${d}`, (ed) => {
    const got = pick(ed.files);
    const cursor = parse(ed.files[cursorPath], {});
    cursor[division(d)] = ed.now;
    ed.files[cursorPath] = JSON.stringify(cursor, null, 2) + "\n";
    return got;
  });
  console.log(JSON.stringify(list, null, 2));
}

const run = {
  "needs-you": () => cmdItem(null),
  "fail": () => cmdItem("failed"),
  "run": cmdRun,
  "note": cmdNote,
  "report": cmdReport,
  "images-sent": cmdImagesSent,
  "decisions": cmdDecisions,
}[cmd];
if (!run) warn(`unknown command ${cmd ?? "(none)"}: needs-you, fail, run, note, report, images-sent, decisions`);
try { run(); } catch (e) { warn(String(e?.message || e).split("\n")[0]); }
