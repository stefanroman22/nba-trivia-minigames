#!/usr/bin/env node
// Deterministic Notion I/O for the team pipeline. Zero deps (Node 18+ fetch).
// Env: NOTION_TOKEN (from .env.team or process env). Config: .claude/team/config.json
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, STATUS, CATEGORIES, loadEnvTeam, loadConfig, text } from "./lib/team-config.mjs";
import { assembleSpec, ownerDecisionOf } from "./lib/notion-spec.mjs";
import { shipCommentText } from "./team/lib/check-card.mjs";
import { markdownToBlocks, blockBatches } from "./lib/notion-blocks.mjs";

loadEnvTeam();
const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) { console.error("NOTION_TOKEN missing (set in .env.team or env)"); process.exit(2); }
const cfg = loadConfig();
const DB = process.env.NOTION_DB_ID || cfg.notionDbId;
const USER = process.env.NOTION_USER_ID || cfg.notionUserId;
const MAX_ATTEMPTS = Number(cfg.maxAttempts ?? 2);
const VERSION = "2022-06-28";
// The comments endpoint only returns `attachments` on newer API versions; everything
// else stays on the version the rest of this file was written against.
const COMMENTS_VERSION = process.env.NOTION_COMMENTS_VERSION || "2025-09-03";

async function api(path, method = "GET", body, version = VERSION) {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, "Notion-Version": version, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) { console.error(`Notion ${res.status}: ${json.message}`); process.exit(1); }
  return json;
}

const sel = (names, colors = {}) => ({ select: { options: names.map((n) => ({ name: n, ...(colors[n] ? { color: colors[n] } : {}) })) } });
const STATUS_COLORS = { [STATUS.BACKLOG]: "gray", [STATUS.TODO]: "red", [STATUS.IN_PROGRESS]: "blue", [STATUS.QA]: "yellow", [STATUS.DONE]: "green" };
const SCHEMA = {
  Name: { title: {} },
  Status: sel(Object.values(STATUS), STATUS_COLORS),
  Category: sel([...CATEGORIES]),
  Priority: sel(["P0", "P1", "P2"], { P0: "red", P1: "yellow", P2: "gray" }),
  Attachments: { files: {} },
  Attempts: { number: { format: "number" } },
  "Needs human": { checkbox: {} },
  Model: { rich_text: {} },
  Difficulty: sel(["trivial", "standard", "hard"], { trivial: "gray", standard: "blue", hard: "red" }),
  Commit: { rich_text: {} },
  Branch: { rich_text: {} },
  SlackTs: { rich_text: {} },
  Paused: { checkbox: {} },
  // checker cards (ui-check / logic-check): "<checker>-check fp:<key,…> ids:<id,…> run:<runId>"; Target = branch the fix ships to
  Source: { rich_text: {} },
  Target: sel(["dev", "main"], { dev: "blue", main: "red" }),
};
const TARGETS = ["dev", "main"];

const arg = (args, flag) => { const i = args.indexOf(flag); return i > -1 ? args[i + 1] : undefined; };
// --note-file <path> (text that came from a card, an agent or Slack: never on a command line) or --note "<text>"
const noteOf = (args) => { const f = arg(args, "--note-file"); return (f && fs.existsSync(f) ? fs.readFileSync(f, "utf8") : arg(args, "--note") || "").replace(/\s+/g, " ").trim(); };
const plain = (rich) => (rich || []).map((t) => t.plain_text).join("");
const isControl = (p) => plain(p.properties?.Name?.title).startsWith("CONTROL");
const row = (p) => ({
  id: p.id,
  title: plain(p.properties.Name?.title),
  priority: p.properties.Priority?.select?.name || "P2",
  category: p.properties.Category?.select?.name || "backend",
  difficulty: p.properties.Difficulty?.select?.name || null,
  attempts: p.properties.Attempts?.number || 0,
  commit: plain(p.properties.Commit?.rich_text),
  slackTs: plain(p.properties.SlackTs?.rich_text),
  source: plain(p.properties.Source?.rich_text),
  target: p.properties.Target?.select?.name || null,
  branch: plain(p.properties.Branch?.rich_text),
  needsHuman: Boolean(p.properties["Needs human"]?.checkbox),
  url: p.url,
});
// A card held for the owner (owner gate, docs/team/PIPELINE.md §17): its work waits on the branch review/<slug>.
const isHeld = (r) => /^review\//.test(r.branch || "");

async function queryAll(filter) {
  let cursor, results = [];
  do {
    const r = await api(`databases/${DB}/query`, "POST", { ...(filter ? { filter } : {}), page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    results = results.concat(r.results);
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return results.filter((p) => !isControl(p));
}

async function setStatus(pageId, status) {
  await api(`pages/${pageId}`, "PATCH", { properties: { Status: { select: { name: status } } } });
}

async function comment(pageId, body, mention) {
  const rich = [];
  if (mention && USER) rich.push({ type: "mention", mention: { user: { id: USER } } }, { type: "text", text: { content: " " } });
  rich.push({ type: "text", text: { content: String(body).slice(0, 1900) } });
  await api("comments", "POST", { parent: { page_id: pageId }, rich_text: rich });
}

// ---------- commands ----------

async function cmdSetup(parentPageId) {
  const db = await api("databases", "POST", { parent: { type: "page_id", page_id: parentPageId }, title: text("NBA Team Board"), properties: SCHEMA });
  console.log(`DB created: ${db.id}`);
  await api("pages", "POST", { parent: { database_id: db.id }, properties: { Name: { title: text("CONTROL — do not delete") }, Paused: { checkbox: false } } });
  console.log("CONTROL row created");
}

async function cmdWhoamiUser(email) {
  let cursor, found;
  do {
    const r = await api(`users?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    found = r.results.find((u) => u.person?.email === email);
    cursor = r.has_more ? r.next_cursor : null;
  } while (!found && cursor);
  if (!found) { console.error(`No user with email ${email}`); process.exit(1); }
  console.log(found.id);
}

async function cmdCheckPause() {
  const r = await api(`databases/${DB}/query`, "POST", { filter: { property: "Paused", checkbox: { equals: true } } });
  if (r.results.some(isControl)) { console.log("PAUSED"); process.exit(3); }
  console.log("RUNNING");
}

async function cmdListTodo() {
  const pages = await queryAll({ and: [
    { property: "Status", select: { equals: STATUS.TODO } },
    { property: "Needs human", checkbox: { equals: false } },
  ] });
  const rank = { P0: 0, P1: 1, P2: 2 };
  const rows = pages.map((p) => ({ ...row(p), created: p.created_time }))
    .sort((a, b) => (rank[a.priority] - rank[b.priority]) || a.created.localeCompare(b.created))
    .map(({ created, commit, slackTs, needsHuman, ...r }) => r);
  console.log(JSON.stringify(rows, null, 2));
}

// Everything that waits for Stefan: held cards (QA + Needs human, work on review/<slug>) and parked failures (To Do + Needs human).
async function cmdListNeedsHuman() {
  const pages = await queryAll({ and: [
    { property: "Needs human", checkbox: { equals: true } },
    { or: [{ property: "Status", select: { equals: STATUS.TODO } }, { property: "Status", select: { equals: STATUS.QA } }] },
  ] });
  console.log(JSON.stringify(pages.map((p) => { const r = row(p); return { id: r.id, title: r.title, category: r.category, priority: r.priority, status: p.properties.Status?.select?.name || null, held: isHeld(r), branch: r.branch, url: r.url, since: p.last_edited_time }; }), null, 2));
}

// Cards that reached production since <iso> (mark-done is the last edit of a card, so its edit time is the promotion).
async function cmdListDoneSince(iso) {
  if (!iso || Number.isNaN(Date.parse(iso))) { console.error("list-done-since <ISO time> required"); process.exit(2); }
  const pages = await queryAll({ and: [
    { property: "Status", select: { equals: STATUS.DONE } },
    { timestamp: "last_edited_time", last_edited_time: { on_or_after: new Date(iso).toISOString() } },
  ] });
  console.log(JSON.stringify(pages.map((p) => { const r = row(p); return { id: r.id, title: r.title, category: r.category, commit: r.commit, url: r.url }; }), null, 2));
}

async function cmdListQa() {
  const pages = await queryAll({ property: "Status", select: { equals: STATUS.QA } });
  console.log(JSON.stringify(pages.map((p) => { const r = row(p); return { id: r.id, title: r.title, category: r.category, commit: r.commit, url: r.url, held: isHeld(r) && r.needsHuman }; }), null, 2));
}

async function cmdListInProgress() {
  const pages = await queryAll({ property: "Status", select: { equals: STATUS.IN_PROGRESS } });
  console.log(JSON.stringify(pages.map((p) => ({ id: p.id, title: plain(p.properties.Name?.title), lastEditedTime: p.last_edited_time })), null, 2));
}

// Some external image hosts (e.g. Wikimedia) reject requests that carry no User-Agent.
const IMAGE_UA = "nba-minigames-team-pipeline/1.0 (+https://github.com/stefanroman22/nba-trivia-minigames)";
// Non-image files with a plain name keep it (an attached findings.json lands at .team/attachments/<pageId>/findings.json).
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
function downloader(pageId) {
  return async (url, index, name) => {
    if (!url) return null;
    let res;
    try { res = await fetch(url, { headers: { "User-Agent": IMAGE_UA } }); } catch { return null; }
    if (!res.ok) { console.error(`Attachment download failed (${res.status}): ${url}`); return null; }
    const ct = res.headers.get("content-type") || "";
    const ext = ct.includes("png") ? "png" : ct.includes("gif") ? "gif" : ct.includes("webp") ? "webp" : ct.includes("pdf") ? "pdf" : ct.includes("jpeg") ? "jpg" : "bin";
    const dir = resolve(ROOT, ".team/attachments", pageId);
    mkdirSync(dir, { recursive: true });
    const path = resolve(dir, name && SAFE_NAME.test(name) && !ct.startsWith("image/") ? name : `${index}.${ext}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    return path;
  };
}

async function cmdGetSpec(pageId) {
  let cursor, blocks = [];
  do {
    const r = await api(`blocks/${pageId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    blocks = blocks.concat(r.results);
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  const page = await api(`pages/${pageId}`);
  const files = page.properties?.Attachments?.files || [];
  let ccur, comments = [];
  do {
    const r = await api(`comments?block_id=${pageId}&page_size=100${ccur ? `&start_cursor=${ccur}` : ""}`, "GET", undefined, COMMENTS_VERSION);
    comments = comments.concat(r.results);
    ccur = r.has_more ? r.next_cursor : null;
  } while (ccur);
  const me = await api("users/me");
  console.log(await assembleSpec({ blocks, files, comments, botId: me.id, download: downloader(pageId) }));
}

async function cmdClaim(pageId, args) {
  const model = arg(args, "--model") || "";
  await api(`pages/${pageId}`, "PATCH", { properties: { Status: { select: { name: STATUS.IN_PROGRESS } }, Model: { rich_text: text(model) } } });
  await comment(pageId, `🤖 started · ${model}`, false);
  console.log("claimed");
}

async function cmdShipCard(pageId, args) {
  // --target main: a check card shipped to production; --pr <url>: a relay change left as a PR to main for the owner
  const commitSha = arg(args, "--commit"), branch = arg(args, "--branch"), model = arg(args, "--model") || "", devUrl = arg(args, "--dev-url") || cfg.devSiteUrl || "";
  const target = arg(args, "--target") || "dev", pr = arg(args, "--pr");
  if (!commitSha) { console.error("--commit required"); process.exit(2); }
  await api(`pages/${pageId}`, "PATCH", { properties: {
    Status: { select: { name: STATUS.QA } },
    Commit: { rich_text: text(commitSha) },
    ...(branch ? { Branch: { rich_text: text(branch) } } : {}),
    Model: { rich_text: text(model) },
  } });
  await comment(pageId, shipCommentText({ sha: commitSha, target, pr, devUrl }), true);
  console.log("shipped");
}

async function cmdFailCard(pageId, args) {
  const stage = arg(args, "--stage") || "unknown", reason = arg(args, "--reason") || "";
  const pmPath = arg(args, "--postmortem-file");
  const postmortem = pmPath ? readFileSync(pmPath, "utf8") : reason;
  const page = await api(`pages/${pageId}`);
  const attempts = (page.properties?.Attempts?.number || 0) + 1;
  const needsHuman = attempts >= MAX_ATTEMPTS;
  await api(`pages/${pageId}`, "PATCH", { properties: {
    Status: { select: { name: STATUS.TODO } },
    Attempts: { number: attempts },
    "Needs human": { checkbox: needsHuman },
  } });
  const head = `❌ attempt ${attempts}/${MAX_ATTEMPTS} failed at ${stage}: ${reason}` + (needsHuman ? " — Needs human is set; uncheck it to let the pipeline retry." : " — back in To Do, retries next run.");
  await comment(pageId, `${head}\n\n${postmortem}`, true);
  console.log(JSON.stringify({ attempts, needsHuman, maxAttempts: MAX_ATTEMPTS }));
}

// Owner gate: the finished work waits for Stefan on review/<slug>. QA + Needs human keeps it out of the To Do queue,
// and the promote job skips it (no Commit). His Slack reaction brings it back through intake (release-card).
async function cmdHoldCard(pageId, args) {
  const branch = arg(args, "--branch"), reason = arg(args, "--reason") || "needs the owner", model = arg(args, "--model");
  if (!branch) { console.error("--branch required"); process.exit(2); }
  await api(`pages/${pageId}`, "PATCH", { properties: {
    Status: { select: { name: STATUS.QA } },
    "Needs human": { checkbox: true },
    Branch: { rich_text: text(branch) },
    Commit: { rich_text: [] },
    ...(model ? { Model: { rich_text: text(model) } } : {}),
  } });
  await comment(pageId, `🟡 held for the owner on \`${branch}\`: ${reason}`, true);
  console.log("held");
}

// Stefan answered a held card: back to To Do with his decision, which get-spec shows the next run as "## Owner decision".
// A card that used up its attempts gets ONE triage by the owner agent (.claude/skills/owner-review, job 2) before it
// may reach Stefan. retry: one more attempt, with the guidance in the spec. backlog: out of the queue, quietly.
// (action "owner" needs no command: fail-card already set Needs human.)
async function cmdTriageCard(pageId, args) {
  const action = arg(args, "--action"), note = noteOf(args);
  if (!["retry", "backlog"].includes(action)) { console.error("--action must be retry or backlog"); process.exit(2); }
  if (action === "retry") {
    if (!note) { console.error("--note (the guidance for the next attempt) is required for retry"); process.exit(2); }
    await api(`pages/${pageId}`, "PATCH", { properties: { Status: { select: { name: STATUS.TODO } }, "Needs human": { checkbox: false }, Attempts: { number: Math.max(0, MAX_ATTEMPTS - 1) } } });
    await comment(pageId, `TRIAGE-GUIDANCE: ${note}`, false);
  } else {
    await api(`pages/${pageId}`, "PATCH", { properties: { Status: { select: { name: STATUS.BACKLOG } }, "Needs human": { checkbox: false } } });
    await comment(pageId, `↩️ moved to Backlog by triage${note ? `: ${note}` : ""}`, false);
  }
  console.log(action === "retry" ? "retrying" : "backlog");
}
async function cmdReleaseCard(pageId, args) {
  const decision = arg(args, "--decision"), note = noteOf(args);
  if (!["approved", "changes"].includes(decision)) { console.error("--decision must be approved or changes"); process.exit(2); }
  // the answer first: a card back in To Do without it would be picked up with no decision, or with an older one
  await comment(pageId, `OWNER-DECISION: ${decision}${note ? ` — ${note}` : ""}`, false);
  await api(`pages/${pageId}`, "PATCH", { properties: { Status: { select: { name: STATUS.TODO } }, "Needs human": { checkbox: false }, Attempts: { number: 0 } } });
  console.log("released");
}

// Stefan's answer to a held card as JSON ({ decision, note, at }) or null: scripts/lib/notion-spec.mjs ownerDecisionOf.
async function cmdHeldDecision(pageId) {
  let cur, comments = [];
  do {
    const r = await api(`comments?block_id=${pageId}&page_size=100${cur ? `&start_cursor=${cur}` : ""}`, "GET", undefined, COMMENTS_VERSION);
    comments = comments.concat(r.results);
    cur = r.has_more ? r.next_cursor : null;
  } while (cur);
  const me = await api("users/me");
  console.log(JSON.stringify(ownerDecisionOf(comments, me.id)));
}

async function cmdMarkDone(pageId) {
  await setStatus(pageId, STATUS.DONE);
  await comment(pageId, "🚀 in production", true);
  console.log("done");
}

async function cmdSetProps(pageId, args) {
  const props = {};
  const b = arg(args, "--branch"); if (b) props.Branch = { rich_text: text(b) };
  const c = arg(args, "--commit"); if (c) props.Commit = { rich_text: text(c) };
  const s = arg(args, "--slack-ts"); if (s) props.SlackTs = { rich_text: text(s) };
  const cat = arg(args, "--category"); if (cat) props.Category = { select: { name: cat } };
  const pri = arg(args, "--priority");
  if (pri) {
    if (!["P0", "P1", "P2"].includes(pri)) { console.error("--priority must be P0, P1 or P2"); process.exit(1); }
    props.Priority = { select: { name: pri } };
  }
  const diff = arg(args, "--difficulty");
  if (diff) {
    if (!["trivial", "standard", "hard"].includes(diff)) { console.error("--difficulty must be trivial, standard or hard"); process.exit(1); }
    props.Difficulty = { select: { name: diff } };
  }
  const title = arg(args, "--title"); if (title) props.Name = { title: text(title) };
  const source = arg(args, "--source"); if (source) props.Source = { rich_text: text(source) };
  const target = targetProp(args); if (target) props.Target = target;
  if (args.includes("--needs-human")) props["Needs human"] = { checkbox: true }; // parks the card (list-todo skips it)
  if (args.includes("--no-needs-human")) props["Needs human"] = { checkbox: false };
  await api(`pages/${pageId}`, "PATCH", { properties: props });
  console.log("props set");
}

// Uploads a local image through Notion's file-upload API and returns an image block that
// references it (Notion serves it back as a normal file block, which assembleSpec downloads).
const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const FILE_TYPES = { ...IMAGE_TYPES, json: "application/json", txt: "text/plain", md: "text/plain", pdf: "application/pdf" };
// Two-step file_uploads (create, then send the bytes); returns the upload id to reference from a block or a files property.
async function uploadFile(path, type) {
  const name = path.split(/[\\/]/).pop();
  const created = await api("file_uploads", "POST", { filename: name, content_type: type });
  const form = new FormData();
  form.append("file", new Blob([readFileSync(path)], { type }), name);
  const sent = await fetch(`https://api.notion.com/v1/file_uploads/${created.id}/send`, {
    method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Notion-Version": VERSION }, body: form,
  });
  const json = await sent.json();
  if (!sent.ok) { console.error(`Notion upload ${sent.status} (${name}): ${json.message}`); process.exit(1); }
  return created.id;
}
async function uploadedImageBlock(path, caption) {
  const ext = path.split(".").pop().toLowerCase();
  const type = IMAGE_TYPES[ext];
  if (!type) { console.error(`Unsupported image type: ${path}`); process.exit(1); }
  const id = await uploadFile(path, type);
  return { object: "block", type: "image", image: { type: "file_upload", file_upload: { id }, caption: caption ? text(caption) : [] } };
}
// A file for the Attachments property (get-spec downloads it as "[File attached: …]").
async function uploadedAttachment(path) {
  const type = FILE_TYPES[path.split(".").pop().toLowerCase()];
  if (!type) { console.error(`Unsupported attachment type: ${path}`); process.exit(1); }
  return { type: "file_upload", file_upload: { id: await uploadFile(path, type) }, name: path.split(/[\\/]/).pop() };
}
const allArgs = (args, flag) => args.flatMap((a, i) => (a === flag && args[i + 1] !== undefined ? [args[i + 1]] : []));
function targetProp(args) {
  const t = arg(args, "--target");
  if (t && !TARGETS.includes(t)) { console.error("--target must be dev or main"); process.exit(1); }
  return t ? { select: { name: t } } : null;
}

// --body: a single paragraph (as before). --body-file: markdown-lite file (headings, bullets,
// paragraphs, and ![caption](local-image-path) lines that are uploaded and embedded in place).
// --source <text> / --target dev|main (checker cards); --attach <file> (repeatable) → Attachments property.
async function cmdCreateCard(title, args) {
  const priority = arg(args, "--priority") || "P1";
  if (!["P0", "P1", "P2"].includes(priority)) { console.error("--priority must be P0, P1 or P2"); process.exit(1); }
  // --status Backlog: a suggestion (direction review, marketing, the difficulty plan) that waits for someone to queue it
  const status = arg(args, "--status") || STATUS.TODO;
  if (![STATUS.TODO, STATUS.BACKLOG].includes(status)) { console.error(`--status must be "${STATUS.TODO}" or "${STATUS.BACKLOG}"`); process.exit(1); }
  const props = { Name: { title: text(title) }, Status: { select: { name: status } }, Priority: { select: { name: priority } } };
  const cat = arg(args, "--category"); if (cat) props.Category = { select: { name: cat } };
  // Difficulty override: classify honors it over its own guess (hard => design round).
  const difficulty = arg(args, "--difficulty");
  if (difficulty) {
    if (!["trivial", "standard", "hard"].includes(difficulty)) { console.error("--difficulty must be trivial, standard or hard"); process.exit(1); }
    props.Difficulty = { select: { name: difficulty } };
  }
  const source = arg(args, "--source"); if (source) props.Source = { rich_text: text(source) };
  const target = targetProp(args); if (target) props.Target = target;
  const attach = allArgs(args, "--attach");
  if (attach.length) props.Attachments = { files: await Promise.all(attach.map(uploadedAttachment)) };
  const page = { parent: { database_id: DB }, properties: props };
  const body = arg(args, "--body");
  const bodyFile = arg(args, "--body-file");
  let children = [];
  if (bodyFile) children = await markdownToBlocks(readFileSync(bodyFile, "utf8"), uploadedImageBlock);
  else if (body) children = [{ object: "block", type: "paragraph", paragraph: { rich_text: text(body) } }];
  // Notion takes at most 100 children per request: create with the first batch, append the rest.
  const [first = [], ...more] = blockBatches(children);
  if (first.length) page.children = first;
  const r = await api("pages", "POST", page);
  for (const batch of more) await api(`blocks/${r.id}/children`, "PATCH", { children: batch });
  console.log(r.id);
}

async function cmdArchiveCard(pageId) { await api(`pages/${pageId}`, "PATCH", { archived: true }); console.log("archived"); }

async function cmdListAwaitingFeedback() {
  const pages = await queryAll({ property: "SlackTs", rich_text: { is_not_empty: true } });
  console.log(JSON.stringify(pages.map((p) => { const r = row(p); return { id: r.id, title: r.title, slackTs: r.slackTs, category: r.category, held: isHeld(r) && r.needsHuman }; }).filter((x) => x.slackTs), null, 2));
}

async function cmdClearSlackTs(pageId) { await api(`pages/${pageId}`, "PATCH", { properties: { SlackTs: { rich_text: [] } } }); console.log("slack-ts cleared"); }

// One-shot migration from the v1 board (Ready/In Progress/In Review/Blocked/…) to v2.
// --qa <id>:<sha>,...       Done cards whose commit is on dev but not main → QA with Commit set
// --category <id>=<cat>,... Category for existing cards (Area is dropped)
async function cmdMigrateV2(args) {
  const qa = Object.fromEntries((arg(args, "--qa") || "").split(",").filter(Boolean).map((s) => s.split(":")));
  const cats = Object.fromEntries((arg(args, "--category") || "").split(",").filter(Boolean).map((s) => s.split("=")));
  const OLD = ["Backlog", "Ready", "In Progress", "In Review", "Blocked", "Blocked-approval", "Done"];
  // 1. add the new options + properties while the old options still exist
  await api(`databases/${DB}`, "PATCH", { properties: {
    Status: sel([...Object.values(STATUS), ...OLD.filter((o) => !Object.values(STATUS).some((s) => s.toLowerCase() === o.toLowerCase()))], STATUS_COLORS),
    Category: SCHEMA.Category, Attachments: SCHEMA.Attachments, Attempts: SCHEMA.Attempts,
    "Needs human": SCHEMA["Needs human"], Model: SCHEMA.Model, Commit: SCHEMA.Commit,
  } });
  // 2. move every row
  const map = { Ready: STATUS.TODO, "In Progress": STATUS.IN_PROGRESS, "In Review": STATUS.QA, Blocked: STATUS.TODO, "Blocked-approval": STATUS.TODO };
  for (const p of await queryAll()) {
    const old = p.properties.Status?.select?.name;
    const props = { Attempts: { number: 0 } };
    if (qa[p.id]) { props.Status = { select: { name: STATUS.QA } }; props.Commit = { rich_text: text(qa[p.id]) }; }
    else if (map[old]) props.Status = { select: { name: map[old] } };
    if (old === "Blocked" || old === "Blocked-approval") props["Needs human"] = { checkbox: true };
    if (cats[p.id]) props.Category = { select: { name: cats[p.id] } };
    await api(`pages/${p.id}`, "PATCH", { properties: props });
    console.log(`migrated ${p.id}: ${old} → ${props.Status?.select?.name || old}`);
  }
  // 3. final option set, drop Area + PR
  await api(`databases/${DB}`, "PATCH", { properties: { Status: SCHEMA.Status, Area: null, PR: null } });
  console.log("schema finalized");
}

// v3: Source + Target for checker cards (additive; existing rows keep empty values).
async function cmdMigrateV3() {
  await api(`databases/${DB}`, "PATCH", { properties: { Source: SCHEMA.Source, Target: SCHEMA.Target } });
  console.log("schema v3: Source (rich_text), Target (select dev|main)");
}

// Non-archived cards whose Source contains any of the given fingerprint keys (optionally only one Status).
async function cmdFindCards(args) {
  const fps = allArgs(args, "--source-fp");
  if (!fps.length) { console.error("--source-fp required"); process.exit(2); }
  const status = arg(args, "--status");
  const or = { or: fps.map((fp) => ({ property: "Source", rich_text: { contains: fp } })) };
  const pages = await queryAll(status ? { and: [or, { property: "Status", select: { equals: status } }] } : or);
  console.log(JSON.stringify(pages.map((p) => ({ ...row(p), status: p.properties.Status?.select?.name || null, created: p.created_time })), null, 2));
}

// Non-archived cards whose Commit is one of the given SHAs (matched on the first 12 characters, at most 50): which
// cards a push to main shipped (relay-deploy.yml reports its deploy on them).
async function cmdFindByCommit(args) {
  const shas = [...new Set(args.filter((a) => /^[0-9a-f]{7,40}$/i.test(a)).map((s) => s.slice(0, 12).toLowerCase()))].slice(0, 50);
  if (!shas.length) { console.error("find-by-commit <sha> [<sha> …] required"); process.exit(2); }
  const pages = await queryAll({ or: shas.map((s) => ({ property: "Commit", rich_text: { contains: s } })) });
  console.log(JSON.stringify(pages.map((p) => ({ ...row(p), status: p.properties.Status?.select?.name || null })), null, 2));
}

// One card's properties (+ status) as JSON: what channel.mjs resolve needs (Status Done and its Commit).
async function cmdGetCard(pageId) {
  if (!pageId) { console.error("get-card <pageId> required"); process.exit(2); }
  const p = await api(`pages/${pageId}`);
  console.log(JSON.stringify({ ...row(p), status: p.properties.Status?.select?.name || null }, null, 2));
}

async function cmdListComments(pageId) {
  let cursor, comments = [];
  do {
    const r = await api(`comments?block_id=${pageId}&page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    comments = comments.concat(r.results);
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  console.log(JSON.stringify(comments.map((c) => ({ id: c.id, created: c.created_time, by: c.created_by?.id, text: plain(c.rich_text) })), null, 2));
}

const [cmd, ...args] = process.argv.slice(2);
const run = {
  "setup": () => cmdSetup(args[0]),
  "whoami-user": () => cmdWhoamiUser(args[0]),
  "check-pause": cmdCheckPause,
  "list-todo": cmdListTodo,
  "list-qa": cmdListQa,
  "list-needs-human": cmdListNeedsHuman,
  "list-done-since": () => cmdListDoneSince(args[0]),
  "hold-card": () => cmdHoldCard(args[0], args.slice(1)),
  "release-card": () => cmdReleaseCard(args[0], args.slice(1)),
  "held-decision": () => cmdHeldDecision(args[0]),
  "triage-card": () => cmdTriageCard(args[0], args.slice(1)),
  "list-in-progress": cmdListInProgress,
  "get-spec": () => cmdGetSpec(args[0]),
  "claim": () => cmdClaim(args[0], args.slice(1)),
  "ship-card": () => cmdShipCard(args[0], args.slice(1)),
  "fail-card": () => cmdFailCard(args[0], args.slice(1)),
  "mark-done": () => cmdMarkDone(args[0]),
  "set-status": () => setStatus(args[0], args[1]).then(() => console.log("status set")),
  "set-props": () => cmdSetProps(args[0], args.slice(1)),
  "comment": () => comment(args[0], args.filter((a) => a !== "--mention").slice(1).join(" "), args.includes("--mention")).then(() => console.log("commented")),
  "create-card": () => cmdCreateCard(args[0], args.slice(1)),
  "archive-card": () => cmdArchiveCard(args[0]),
  "list-awaiting-feedback": cmdListAwaitingFeedback,
  "clear-slack-ts": () => cmdClearSlackTs(args[0]),
  "migrate-v2": () => cmdMigrateV2(args),
  "migrate-v3": cmdMigrateV3,
  "find-cards": () => cmdFindCards(args),
  "find-by-commit": () => cmdFindByCommit(args),
  "get-card": () => cmdGetCard(args[0]),
  "list-comments": () => cmdListComments(args[0]),
}[cmd];
if (!run) { console.error(`Unknown command: ${cmd}`); process.exit(2); }
await run();
