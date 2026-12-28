// The board's data model (docs/team/BOARD.md), pure: a `files` map ({ "tickets/<id>.md": Buffer|string, … }) in,
// a changed map out. scripts/board.mjs and scripts/notify.mjs read and write it through lib/board-store.mjs.
import { STATUS } from "./team-config.mjs";

export const STATUSES = Object.values(STATUS);
export const PRIORITIES = ["P0", "P1", "P2"];
export const DIFFICULTIES = ["trivial", "standard", "hard"];
export const TARGETS = ["dev", "main"];
export const INBOX_KINDS = ["held", "failed", "question", "decision"];
export const DECISIONS = ["approved", "changes", "answer"];
/** `decide … --backlog`: the owner dropped the ticket. A recorded decision only, never typed as one. */
export const DROPPED = "dropped";
export const RUN_STATUSES = ["ok", "partial", "failed", "skipped"];
export const MAX_FILE_BYTES = 1 << 20;
/** Pictures for the owner (docs/team/BOARD.md): 1 to MAX_IMAGES per item, png or jpg, each under MAX_IMAGE_BYTES. */
export const MAX_IMAGE_BYTES = 300_000;
export const MAX_IMAGES = 4;
const KEY_ORDER = ["id", "title", "status", "priority", "category", "difficulty", "target", "source", "needsOwner", "paused",
  "attempts", "branch", "commit", "model", "holder", "heartbeatAt", "createdAt", "updatedAt", "doneAt"];
const ANSWERED_KEPT = 30;
const RUNS_INDEXED = 30;
const RUNS_KEPT = 200;
/** tickets/index.json keeps every ticket that is not Done, and this many of the Done ones (the newest by doneAt). */
export const DONE_INDEXED = 200;

export const str = (v) => (v === undefined || v === null ? "" : Buffer.isBuffer(v) ? v.toString("utf8") : String(v));
export const json = (v) => JSON.stringify(v, null, 2) + "\n";
const parse = (v, fallback = null) => { try { return v === undefined ? fallback : JSON.parse(str(v).replace(/^﻿/, "")); } catch { return fallback; } };
const ymd = (iso) => iso.slice(0, 10).replace(/-/g, "");

/** kebab-case, at most `max` chars, cut on a dash when it can be. */
export function slugOf(text, max = 40) {
  let s = String(text || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (s.length > max) { s = s.slice(0, max); const cut = s.lastIndexOf("-"); if (cut > max / 3) s = s.slice(0, cut); }
  return s.replace(/-+$/g, "") || "item";
}

const isTicketPath = (p) => /^tickets\/[^/]+\.md$/.test(p);
export const ticketPath = (id) => `tickets/${id}.md`;
export const logPath = (id) => `tickets/${id}.log.jsonl`;
export const filesDir = (id) => `tickets/${id}.files/`;
export const inboxPath = (id) => `inbox/${id}.json`;
export const validId = (id) => /^[a-z0-9][a-z0-9-]{0,80}$/.test(String(id || ""));

// ---------- tickets ----------

/** "---\nkey: <json>\n---\nbody" → { meta, body }. A value that is not JSON is kept as text. */
export function parseTicket(text) {
  const s = str(text).replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(s);
  if (!m) return { meta: {}, body: s };
  const meta = {};
  for (const line of m[1].split("\n")) {
    const kv = /^([A-Za-z][\w]*):\s?(.*)$/.exec(line);
    if (!kv) continue;
    try { meta[kv[1]] = JSON.parse(kv[2]); } catch { meta[kv[1]] = kv[2]; }
  }
  return { meta, body: m[2] };
}

export function serializeTicket(meta, body) {
  const keys = [...KEY_ORDER.filter((k) => k in meta), ...Object.keys(meta).filter((k) => !KEY_ORDER.includes(k)).sort()];
  return `---\n${keys.map((k) => `${k}: ${JSON.stringify(meta[k] ?? "")}`).join("\n")}\n---\n${String(body || "").replace(/\s+$/, "")}\n`;
}

/** Defaults for a ticket's front matter (every key BOARD.md names; holder and heartbeatAt only while a run holds it). */
export function normalizeMeta(m) {
  return {
    id: m.id, title: String(m.title || ""), status: STATUSES.includes(m.status) ? m.status : STATUS.TODO,
    priority: PRIORITIES.includes(m.priority) ? m.priority : "P2", category: m.category || "backend",
    difficulty: DIFFICULTIES.includes(m.difficulty) ? m.difficulty : "", target: m.target === "main" ? "main" : "dev",
    source: m.source || "", needsOwner: m.needsOwner === true, paused: m.paused === true, attempts: Number(m.attempts) || 0,
    branch: m.branch || "", commit: m.commit || "", model: m.model || "",
    ...(m.holder ? { holder: String(m.holder) } : {}), ...(m.heartbeatAt ? { heartbeatAt: m.heartbeatAt } : {}), createdAt: m.createdAt || "", updatedAt: m.updatedAt || m.createdAt || "",
    doneAt: m.doneAt || "", ...(m.archived ? { archived: true } : {}),
  };
}

export function readTicket(files, id) {
  const raw = files[ticketPath(id)];
  if (raw === undefined) return null;
  const { meta, body } = parseTicket(raw);
  return { meta: normalizeMeta({ ...meta, id }), body };
}

export function allTickets(files, { archived = false } = {}) {
  const out = [];
  for (const p of Object.keys(files)) {
    if (!isTicketPath(p)) continue;
    const id = p.slice("tickets/".length, -3);
    const t = readTicket(files, id);
    if (t && (archived || !t.meta.archived)) out.push(t);
  }
  return out.sort((a, b) => a.meta.createdAt.localeCompare(b.meta.createdAt) || a.meta.id.localeCompare(b.meta.id));
}

export function readLog(files, id) {
  return str(files[logPath(id)]).split("\n").filter((l) => l.trim()).map((l) => parse(l, null)).filter(Boolean);
}

/** Files attached to a ticket → [{ name, path }] (store paths). */
export function ticketFiles(files, id) {
  const pre = filesDir(id);
  return Object.keys(files).filter((p) => p.startsWith(pre)).sort().map((p) => ({ name: p.slice(pre.length), path: p }));
}

/** A new ticket id for a title, unique in `files`. */
export function newTicketId(files, title, now) {
  const base = `t-${ymd(now)}-${slugOf(title, 40)}`;
  let id = base, n = 2;
  while (files[ticketPath(id)] !== undefined) id = `${base}-${n++}`;
  return id;
}

const IMAGE_BYTES = [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0xff, 0xd8, 0xff]]; // png, jpg
/** [{ name, buf, caption }] within the limits above, or an error that names what is wrong. */
export function checkImages(images) {
  if (!Array.isArray(images) || !images.length) throw new Error("no image given");
  if (images.length > MAX_IMAGES) throw new Error(`${images.length} images given, at most ${MAX_IMAGES} are allowed`);
  for (const { name, buf, caption } of images) {
    if (!/\.(png|jpe?g)$/i.test(name)) throw new Error(`${name} is not a png or jpg`);
    if (!IMAGE_BYTES.some((magic) => magic.every((b, i) => buf[i] === b))) throw new Error(`${name} does not hold a png or jpg picture`);
    if (buf.length >= MAX_IMAGE_BYTES) throw new Error(`${name} is ${Math.ceil(buf.length / 1000)} KB, it must be under ${MAX_IMAGE_BYTES / 1000} KB`);
    if (!oneLine(caption)) throw new Error(`${name} has no caption`);
  }
  return images;
}

/** A held ticket: its work waits for the owner on review/<slug>. */
export const isHeld = (m) => /^review\//.test(m.branch || "");

/**
 * A mutable view of the files for one write: change tickets, logs and inbox items, then `done()` → the new files map
 * (indexes rebuilt). `now` is one ISO time for the whole write.
 */
export function editor(filesIn, now) {
  const files = { ...filesIn };
  const ed = {
    files, now,
    ticket(id) { return readTicket(files, id); },
    must(id) {
      const t = readTicket(files, id);
      if (!t) throw Object.assign(new Error(`no ticket ${id}`), { code: "NOT_FOUND" });
      return t;
    },
    /** Write a ticket's front matter (merged) and optionally its body. Done sets doneAt and deletes the ticket's images.
     *  A ticket that is not In progress is held by no run, so whatever moves it out also ends the claim. */
    put(id, patch, body) {
      const cur = readTicket(files, id);
      const meta = normalizeMeta({ ...(cur?.meta || {}), ...patch, id });
      if (meta.status === STATUS.DONE && !meta.doneAt) meta.doneAt = patch.doneAt || now;
      if (meta.status !== STATUS.IN_PROGRESS) { delete meta.holder; delete meta.heartbeatAt; }
      if (!("updatedAt" in patch)) meta.updatedAt = now;
      files[ticketPath(id)] = serializeTicket(meta, body === undefined ? cur?.body || "" : body);
      if (meta.status === STATUS.DONE) for (const f of ticketFiles(files, id)) if (IMAGE_RX.test(f.name)) delete files[f.path];
      return meta;
    },
    log(id, line) {
      const entry = { at: now, by: "pipeline", kind: "comment", text: "", ...line };
      files[logPath(id)] = str(files[logPath(id)]) + JSON.stringify(entry) + "\n";
      return entry;
    },
    addFile(id, name, buf) {
      if (buf.length > MAX_FILE_BYTES) throw new Error(`${name} is larger than 1 MB`);
      let n = safeName(name), i = 2;
      const dot = n.lastIndexOf(".");
      while (files[filesDir(id) + n] !== undefined && Buffer.compare(Buffer.from(files[filesDir(id) + n]), buf) !== 0) {
        n = dot > 0 ? `${safeName(name).slice(0, dot)}-${i}${safeName(name).slice(dot)}` : `${safeName(name)}-${i}`; i += 1;
      }
      files[filesDir(id) + n] = buf;
      return n;
    },
    /** Store pictures for the owner on a ticket → [{ name, caption }], what its inbox item lists as `images`. */
    addImages(id, images) {
      ed.must(id);
      return checkImages(images).map(({ name, buf, caption }) => ({ name: ed.addFile(id, name, buf), caption: oneLine(caption, 200) }));
    },
    items() { return allItems(files); },
    openItemsOf(ticketId) { return allItems(files).filter((i) => i.state === "open" && i.ticket === ticketId); },
    /** Open an inbox item, or refresh the open one for the same ticket (or, without a ticket, the same division+title). */
    openItem(fields) {
      const kind = INBOX_KINDS.includes(fields.kind) ? fields.kind : "question";
      const ticket = fields.ticket || null, division = fields.division || "team";
      const title = oneLine(fields.title, 200) || "(untitled)";
      const same = allItems(files).find((i) => i.state === "open" && (ticket ? i.ticket === ticket : !i.ticket && i.division === division && i.title === title));
      const extra = {};
      for (const k of ["did", "open", "branch", "priority", "category", "rounds", "key"]) if (fields[k] !== undefined && fields[k] !== null && fields[k] !== "") extra[k] = fields[k];
      const core = {
        id: same?.id || newItemId(files, ticket ? ticket.replace(/^t-\d{8}-/, "") : title, now),
        kind, ticket, division, title,
        why: oneLine(fields.why, 600) || same?.why || "needs you",
        look: fields.look || same?.look || null,
        askedAt: same?.askedAt || now, updatedAt: now, state: "open", answer: null,
      };
      // pictures, or the reason there are none: a call that brings either replaces both, any other call keeps them
      const { images, noImage, ...kept } = same || {};
      const pictures = fields.images?.length ? { images: fields.images } : fields.noImage ? { noImage: oneLine(fields.noImage, 300) } : { ...(images ? { images } : {}), ...(noImage ? { noImage } : {}) };
      const item = { ...core, ...kept, ...extra, ...pictures, ...core };
      files[inboxPath(item.id)] = json(item);
      return item;
    },
    closeItem(item, answer) {
      const next = { ...item, state: "answered", answer: { decision: answer.decision, note: answer.note || "", at: now, by: answer.by || "owner" }, updatedAt: now };
      files[inboxPath(item.id)] = json(next);
      return next;
    },
    done() { return withIndexes(files, now); },
  };
  return ed;
}

const safeName = (name) => String(name || "file").split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "").slice(0, 100) || "file";
export const oneLine = (t, max = 600) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

// ---------- claims ----------
// Every run writes as `pipeline`, so a claim is identified by its token (`holder`), never by a name. These run inside
// the store's compare-and-swap loop: the check is made again on what is on the board now each time a push is rejected.

/** Nothing is written; scripts/board.mjs exits 4. */
const refuse = (msg) => { throw Object.assign(new Error(msg), { code: "REFUSED" }); };
const holds = (meta, token) => meta.status === STATUS.IN_PROGRESS && Boolean(token) && meta.holder === token;
/** The time the stale sweep looks at: the holder's last heartbeat; updatedAt for a ticket nobody claimed with a token. */
export const lastAlive = (meta) => meta.heartbeatAt || meta.updatedAt;

/** To Do → In progress, held by `token`. A ticket `token` already holds passes too (a run resuming its own card). */
export function claimTicket(ed, id, { model = "", token }) {
  const { meta } = ed.must(id);
  const resumed = holds(meta, token);
  if (!resumed && meta.status !== STATUS.TODO) refuse(`claim refused: ${id} is ${meta.status}, not ${STATUS.TODO}`);
  ed.put(id, { status: STATUS.IN_PROGRESS, holder: token, heartbeatAt: ed.now, ...(model || !resumed ? { model } : {}) });
  ed.log(id, { kind: "claim", text: `${resumed ? "resumed" : "started"} · ${model}` });
}

/** The holder's heartbeat, and its check that it still holds the ticket. */
export function touchTicket(ed, id, { token }) {
  const { meta } = ed.must(id);
  if (!holds(meta, token)) refuse(`touch refused: ${id} is ${meta.status} and not held by this claim`);
  ed.put(id, { heartbeatAt: ed.now });
}

/** In progress → To Do when its run gave no sign of life for maxAgeMin minutes. */
export function sweepTicket(ed, id, { maxAgeMin }) {
  const { meta } = ed.must(id);
  if (meta.status !== STATUS.IN_PROGRESS) refuse(`sweep refused: ${id} is ${meta.status}, not ${STATUS.IN_PROGRESS}`);
  const age = Date.parse(ed.now) - Date.parse(lastAlive(meta));
  if (!(age > maxAgeMin * 60_000)) refuse(`sweep refused: ${id} was alive at ${lastAlive(meta) || "an unknown time"}`);
  ed.put(id, { status: STATUS.TODO });
  ed.log(id, { kind: "comment", text: "↩️ previous run died before finishing this card — back in To Do" });
}

// ---------- inbox ----------

export function allItems(files) {
  return Object.keys(files).filter((p) => /^inbox\/i-[^/]+\.json$/.test(p)).map((p) => parse(files[p])).filter((i) => i && i.id)
    .sort((a, b) => String(a.askedAt).localeCompare(String(b.askedAt)) || a.id.localeCompare(b.id));
}

function newItemId(files, text, now) {
  const base = `i-${ymd(now)}-${slugOf(text, 40)}`;
  let id = base, n = 2;
  while (files[inboxPath(id)] !== undefined) id = `${base}-${n++}`;
  return id;
}

// ---------- runs ----------

export function allRuns(files, division = null) {
  return Object.keys(files).filter((p) => /^runs\/[^/]+\/[^/]+\.json$/.test(p) && !p.endsWith("/current.json") && (!division || p.startsWith(`runs/${division}/`)))
    .map((p) => ({ path: p, rec: parse(files[p]) })).filter((r) => r.rec && r.rec.id)
    .sort((a, b) => String(b.rec.startedAt || b.rec.finishedAt).localeCompare(String(a.rec.startedAt || a.rec.finishedAt)));
}

// ---------- indexes ----------

/**
 * tickets/index.json, inbox/index.json and runs/index.json rebuilt from the files (and old run files pruned). The
 * tickets index is for the admin page (read whole, under 1 MB): every ticket that is not Done, oldest first, then the
 * DONE_INDEXED newest Done ones, newest first. The commands read the ticket files, never this index.
 */
export function withIndexes(filesIn, now) {
  const files = { ...filesIn };
  const metas = allTickets(files).map((t) => t.meta);
  const doneAt = (m) => m.doneAt || m.updatedAt || "";
  const done = metas.filter((m) => m.status === STATUS.DONE).sort((a, b) => doneAt(b).localeCompare(doneAt(a)) || b.id.localeCompare(a.id));
  files["tickets/index.json"] = json({ updatedAt: now, tickets: [...metas.filter((m) => m.status !== STATUS.DONE), ...done.slice(0, DONE_INDEXED)] });
  const items = allItems(files);
  const answered = items.filter((i) => i.state !== "open").sort((a, b) => String(b.answer?.at || b.updatedAt).localeCompare(String(a.answer?.at || a.updatedAt))).slice(0, ANSWERED_KEPT);
  files["inbox/index.json"] = json({ updatedAt: now, items: [...items.filter((i) => i.state === "open"), ...answered] });
  const divisions = {};
  for (const d of new Set(Object.keys(files).filter((p) => /^runs\/[^/]+\/[^/]+\.json$/.test(p)).map((p) => p.split("/")[1]))) {
    const runs = allRuns(files, d);
    for (const r of runs.slice(RUNS_KEPT)) delete files[r.path];
    if (runs.length) divisions[d] = runs.slice(0, RUNS_INDEXED).map((r) => r.rec);
  }
  files["runs/index.json"] = json({ updatedAt: now, divisions });
  return files;
}

// ---------- reads the pipeline makes ----------

/**
 * The owner's answer to a held ticket from its log: the last `decision` line after the last `hold` line, or null. A
 * `dropped` decision (he parked it) is never something to resume, and an earlier answer does not count after it.
 */
export function heldDecisionOf(log) {
  let answer = null;
  for (const l of log || []) {
    if (l.kind === "hold" || (l.kind === "decision" && l.decision === DROPPED)) { answer = null; continue; }
    if (l.kind === "decision" && ["approved", "changes"].includes(l.decision)) answer = { decision: l.decision, note: String(l.note || ""), at: l.at };
  }
  return answer;
}

/** The last `decision` line of a log says he dropped the ticket (`decide … --backlog`). A line that drops one rule
 *  (`decide … --drop-rule`) says nothing about the ticket. */
export const wasDropped = (log) => [...(log || [])].reverse().find((l) => l.kind === "decision" && !l.dropRule)?.decision === DROPPED;

const RELEASE_BLOCKERS = new Set(["decision", "triage", "fail", "hold"]);
/**
 * A Backlog ticket the owner agent may release to To Do by itself (find-cards --releasable): not paused, not waiting
 * for the owner, never attempted, not one of the owner agent's own questions or declines (title `[owner ·…` /
 * `[declined]…`), and nothing in its log that someone decided, triaged, failed or held.
 */
export function isReleasable(meta, log) {
  return meta.status === STATUS.BACKLOG && !meta.paused && !meta.needsOwner && meta.attempts === 0
    && !meta.title.startsWith("[owner ·") && !meta.title.startsWith("[declined]")
    && !(log || []).some((l) => RELEASE_BLOCKERS.has(l.kind));
}

const IMAGE_RX = /\.(png|jpe?g|gif|webp|svg)$/i;

/**
 * The spec a run builds from (board.mjs get-spec): the ticket text, its files, the comments of people and
 * divisions, and the two pipeline records the next attempt must read (the owner's decision and the triage guidance).
 * `local(name)` → the local path a stored file was copied to (or null: a copy that failed).
 */
export function assembleSpec({ body, log, files: attached = [], local }) {
  const out = [];
  const used = new Set();
  const fileLine = (name, image) => {
    const p = local(name);
    if (!p) return `[${image ? "Image" : "File"} attached: COPY FAILED — ${name} is on the ticket but could not be read]`;
    return image ? `[Image attached: ${p}]` : `[File attached: ${p} (${name})]`;
  };
  for (const line of String(body || "").replace(/\r\n/g, "\n").split("\n")) {
    const img = /^!\[([^\]]*)\]\(files\/([^)]+)\)\s*$/.exec(line.trim());
    if (img) { used.add(img[2]); out.push(fileLine(img[2], true)); continue; }
    out.push(line);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  for (const f of attached) if (!used.has(f.name)) out.push(fileLine(f.name, IMAGE_RX.test(f.name)));
  for (const l of log || []) {
    const day = String(l.at || "").slice(0, 10);
    if (l.kind === "decision" && l.dropRule) continue; // about one rule, not about this ticket
    // a drop is why the ticket was parked, not an instruction for the build that releases it again
    if (l.kind === "decision" && l.decision !== DROPPED) { out.push(`## Owner decision (${day})`, `${l.decision}${l.note ? ` — ${l.note}` : ""}`); continue; }
    if (l.kind === "decision") continue;
    if (l.kind === "triage" && l.action === "retry") { out.push(`## Triage guidance (${day})`, String(l.text || "")); continue; }
    if (l.kind === "comment" && l.by && l.by !== "pipeline") { out.push(`## Comment (${l.by}, ${day})`); if (l.text) out.push(String(l.text)); }
  }
  return out.join("\n");
}

/** One ticket as the list commands print it. */
export function row(meta, url) {
  return {
    id: meta.id, title: meta.title, priority: meta.priority, category: meta.category, difficulty: meta.difficulty || null,
    attempts: meta.attempts, commit: meta.commit, source: meta.source, target: meta.target || null, branch: meta.branch,
    needsHuman: meta.needsOwner, needsOwner: meta.needsOwner, paused: meta.paused, url,
  };
}
