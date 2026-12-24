#!/usr/bin/env node
// The owner's answers become guideline rules (`owner-direction` skill, step 0). The owner agent judges and words them;
// this script picks the unread answers, keeps the cursor and writes the entries.
//   pending                                  { waiting, upTo, answers[], drops[] }: his answers since the cursor, and the
//                                            rules he dropped that no ticket removes yet. `waiting` is a feedback ticket
//                                            that has not shipped: nothing new is read until it has
//   file <verdicts.json> [--repo <dir>]      { upTo, verdicts: [{ ref, rule|null, file, confidence, replaces? }] } → moves the
//                                            cursor and files one ticket with the rules (no doc is edited here). A rule he
//                                            dropped is not filed again; each pending drop whose rule is in its doc on
//                                            dev (or in --repo when dev cannot be read) becomes a removal on the same
//                                            ticket, and one that cannot be settled stays pending.
//                                            { upTo: null, verdicts: [] } files the removals alone
//   write <guidelines.json> [--repo <dir>]   puts that ticket's rules in (and takes the dropped ones out of) the docs of
//                                            --repo (default: this checkout)
// Exit 1 when something is refused (nothing is written then), 2 on a usage error.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, STATUS } from "../lib/team-config.mjs";
import { openStore } from "../lib/board-store.mjs";
import { editor, json, newTicketId, readTicket } from "../lib/board-model.mjs";
import {
  CONFIDENCE, FEEDBACK_PATH, SOURCE, insertRule, readFeedback, removeRule, replacedText, ruleProblem, sameRule, unreadAnswers,
  waitingTicket,
} from "./lib/guidelines.mjs";

const RULES_KEPT = 100;
const [cmd, file, ...rest] = process.argv.slice(2);
const repo = path.resolve(rest[0] === "--repo" && rest[1] ? rest[1] : ROOT);
const out = (v) => console.log(JSON.stringify(v, null, 2));
const readJson = (f) => JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

/**
 * The changed docs { file: new text }, and the rules with the text each one removes (`removes`). A `drop: true` entry
 * takes its rule out. Throws when a rule may not be written, or when `replaces` is not one plain entry or no longer the
 * entry that was filed.
 */
function applied(rules) {
  const before = {}, after = {}, checked = [];
  for (const r of rules) {
    const problem = ruleProblem(r);
    if (problem) throw new Error(`${r.id}: ${problem}`);
    before[r.file] ??= readFileSync(path.join(repo, r.file), "utf8");
    const text = after[r.file] ?? before[r.file];
    if (r.drop) { after[r.file] = removeRule(text, r); checked.push(r); continue; }
    const removes = replacedText(text, r);
    if (removes !== null && r.removes !== undefined && removes !== r.removes) throw new Error(`${r.id}: the entry to replace in ${r.file} has changed since the rule was filed`);
    after[r.file] = insertRule(text, r);
    checked.push(removes === null ? r : { ...r, removes });
  }
  return { docs: Object.fromEntries(Object.entries(after).filter(([f, text]) => text !== before[f])), rules: checked };
}

const pendingDrops = (feedback) => feedback.drops.filter((d) => d.ticket === null);

/** A doc as it is on dev now, or null when that cannot be read. The rules land on dev, and the checkout that runs this
 *  can be behind it. */
let fetched;
function devDoc(f) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 64 << 20, timeout: 60_000, stdio: ["ignore", "pipe", "ignore"] });
  try {
    fetched ??= (git("fetch", "--quiet", "origin", "dev"), git("rev-parse", "FETCH_HEAD").trim());
    return git("show", `${fetched}:${f}`);
  } catch { return null; }
}

/**
 * What to do with a drop: `entry`, the removal of its rule, or `gone`: the rule is in no doc and will not get there.
 * Neither: it stays pending for the next run, because this checkout cannot show that the rule is not on dev.
 */
function removalOf(drop, files) {
  const dev = devDoc(drop.file);
  const text = dev ?? readFileSync(path.join(repo, drop.file), "utf8");
  const id = drop.ref.split("@")[0];
  // a drop carries neither the date nor the confidence of the written line: the ones that find it
  const dates = new Set([...text.matchAll(/\(owner, (\d{4}-\d{2}-\d{2}), ([^)\s]+)\)/g)].filter((m) => m[2] === id).map((m) => m[1]));
  for (const date of dates) for (const confidence of CONFIDENCE) {
    const entry = { rule: drop.rule, file: drop.file, confidence, date, id, ref: drop.ref, drop: true };
    if (removeRule(text, entry) !== text) return { entry, gone: false };
  }
  if (text.includes(drop.rule.trim())) return { entry: null, gone: false };
  const from = readFeedback(files).rules.find((r) => r.ref === drop.ref)?.ticket;
  const ticket = from ? readTicket(files, from)?.meta : null;
  const neverShipped = Boolean(ticket) && !ticket.commit && ![STATUS.QA, STATUS.DONE].includes(ticket.status);
  return { entry: null, gone: dev !== null || neverShipped };
}

function pending() {
  const files = openStore().read();
  const waiting = waitingTicket(files);
  const answers = waiting ? [] : unreadAnswers(files);
  out({ waiting, upTo: answers.at(-1)?.at ?? null, answers, drops: pendingDrops(readFeedback(files)) });
}

const ticketBody = (rules, drops) => `## Goal
What the owner answered holds beyond the tickets he answered it on, so the agents read it as a rule from now on.

## Context
The night run read his new answers and worded these rules (\`owner-direction\` skill, step 0). They are attached as \`guidelines.json\`.

${rules.map((r) => (r.drop
    ? `- ${r.file}: remove "${r.rule}" (dropped by the owner, ${drops.find((d) => d.ref === r.ref).at.slice(0, 10)})`
    : `- ${r.file}: ${r.rule} (from ${r.ref})${r.removes ? `\n  It removes this entry:\n~~~~text\n${r.removes}\n~~~~` : ""}`)).join("\n")}

## Scope
In: run \`node scripts/team/owner-feedback.mjs write <path of the attached guidelines.json>\` in the worktree. Out: every other change.

## Constraints
- The repository is public: no names, contact data, money figures or details of an open security hole.

## Done when
- \`grep -F\` finds the text of each rule added above in its file, and no line of a rule removed above is left.
- \`npm run check:ids\` passes.
`;

function fileVerdicts() {
  const { upTo, verdicts } = readJson(file);
  if (!Array.isArray(verdicts)) throw new Error("verdicts must be a list");
  out(openStore().update((files) => {
    const feedback = readFeedback(files);
    const dropping = pendingDrops(feedback);
    if (upTo ? upTo <= feedback.cursor : !dropping.length) return { result: { ticket: null, rules: 0, cursor: feedback.cursor } }; // read before
    const waiting = waitingTicket(files);
    if (waiting) throw new Error(`${waiting} has not shipped yet`);
    const answers = upTo ? unreadAnswers(files).filter((a) => a.at <= upTo) : [];
    if (upTo && answers.at(-1)?.at !== upTo) throw new Error("upTo must be the value `pending` printed");
    const byRef = new Map(verdicts.map((v) => [v.ref, v]));
    const missing = answers.filter((a) => byRef.get(a.ref)?.rule === undefined).map((a) => a.ref);
    if (missing.length) throw new Error(`no verdict for: ${missing.join(", ")}`);
    if (byRef.size !== answers.length || verdicts.length !== answers.length) throw new Error("one verdict per pending answer, and no others");
    // a rule he dropped never comes back: not from the same answer, and not word for word from another one
    const dropped = (v) => feedback.drops.some((d) => d.ref === v.ref || sameRule(d, v));
    const worded = answers.filter((a) => byRef.get(a.ref).rule !== null && !dropped(byRef.get(a.ref))).map((a) => {
      const v = byRef.get(a.ref);
      return { rule: v.rule, file: v.file, confidence: v.confidence, date: a.at.slice(0, 10), id: a.ref.split("@")[0], ref: a.ref, ...(v.replaces ? { replaces: v.replaces } : {}) };
    });
    const found = new Map(dropping.map((d) => [d.ref, removalOf(d, files)]));
    const removals = [...found.values()].map((f) => f.entry).filter(Boolean);
    const { rules } = applied([...removals, ...worded]); // a rule that `write` would refuse is refused here, where the agent can still reword it
    const added = rules.filter((r) => !r.drop);

    const ed = editor(files, new Date().toISOString());
    let ticket = null;
    if (rules.length) {
      const day = ed.now.slice(0, 10);
      const title = removals.length
        ? `Update the guidelines from the owner's answers (${added.length} added, ${removals.length} dropped)`
        : `Add ${added.length === 1 ? "a rule" : `${added.length} rules`} from the owner's answers to the guidelines`;
      ticket = newTicketId(ed.files, title, ed.now);
      ed.put(ticket, { title, status: STATUS.TODO, priority: "P1", category: "docs", source: `${SOURCE} ${day}`, createdAt: ed.now }, ticketBody(rules, dropping));
      ed.addFile(ticket, "guidelines.json", Buffer.from(json(rules)));
    }
    const filed = added.map((r) => ({ at: ed.now, rule: r.rule, file: r.file, ticket, ref: r.ref }));
    const endOf = (d) => { const f = found.get(d.ref); return f.entry ? ticket : f.gone ? "none" : null; };
    const drops = feedback.drops.map((d) => (d.ticket === null ? { ...d, ticket: endOf(d) } : d));
    const cursor = upTo || feedback.cursor;
    ed.files[FEEDBACK_PATH] = json({ cursor, rules: [...feedback.rules, ...filed].slice(-RULES_KEPT), drops });
    return { files: ed.done(), message: `board: owner feedback read (${added.length} rules, ${removals.length} dropped)`, result: { ticket, rules: added.length, dropped: removals.length, cursor } };
  }));
}

function write() {
  // a rule he dropped while its ticket waited is not written
  const gone = new Set(readFeedback(openStore().read()).drops.map((d) => d.ref));
  const { docs } = applied(readJson(file).filter((r) => r.drop || !gone.has(r.ref)));
  for (const [f, text] of Object.entries(docs)) writeFileSync(path.join(repo, f), text);
  out({ changed: Object.keys(docs) });
}

const run = { pending, file: fileVerdicts, write }[cmd];
if (!run || (cmd !== "pending" && !file)) { console.error("usage: owner-feedback.mjs pending | file <verdicts.json> [--repo <dir>] | write <guidelines.json> [--repo <dir>]"); process.exit(2); }
try { run(); } catch (e) { console.error(`owner-feedback: ${e.message}`); process.exit(1); }
