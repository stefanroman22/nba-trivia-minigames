#!/usr/bin/env node
// The owner's answers become guideline rules (`owner-direction` skill, step 0). The owner agent judges and words them;
// this script picks the unread answers, keeps the cursor and writes the entries.
//   pending                                  { waiting, upTo, answers[] }: his answers since the cursor. `waiting` is a
//                                            feedback ticket that has not shipped: nothing new is read until it has
//   file <verdicts.json> [--repo <dir>]      { upTo, verdicts: [{ ref, rule|null, file, confidence, replaces? }] } → moves the
//                                            cursor and files one ticket with the rules (no doc is edited here)
//   write <guidelines.json> [--repo <dir>]   puts that ticket's rules in the docs of --repo (default: this checkout)
// Exit 1 when something is refused (nothing is written then), 2 on a usage error.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, STATUS } from "../lib/team-config.mjs";
import { openStore } from "../lib/board-store.mjs";
import { editor, json, newTicketId } from "../lib/board-model.mjs";
import { FEEDBACK_PATH, SOURCE, insertRule, readFeedback, replacedText, ruleProblem, unreadAnswers, waitingTicket } from "./lib/guidelines.mjs";

const RULES_KEPT = 100;
const [cmd, file, ...rest] = process.argv.slice(2);
const repo = path.resolve(rest[0] === "--repo" && rest[1] ? rest[1] : ROOT);
const out = (v) => console.log(JSON.stringify(v, null, 2));
const readJson = (f) => JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

/**
 * The changed docs { file: new text }, and the rules with the text each one removes (`removes`). Throws when a rule may
 * not be written, or when `replaces` is not one plain entry or no longer the entry that was filed.
 */
function applied(rules) {
  const before = {}, after = {}, checked = [];
  for (const r of rules) {
    const problem = ruleProblem(r);
    if (problem) throw new Error(`${r.id}: ${problem}`);
    before[r.file] ??= readFileSync(path.join(repo, r.file), "utf8");
    const text = after[r.file] ?? before[r.file];
    const removes = replacedText(text, r);
    if (removes !== null && r.removes !== undefined && removes !== r.removes) throw new Error(`${r.id}: the entry to replace in ${r.file} has changed since the rule was filed`);
    after[r.file] = insertRule(text, r);
    checked.push(removes === null ? r : { ...r, removes });
  }
  return { docs: Object.fromEntries(Object.entries(after).filter(([f, text]) => text !== before[f])), rules: checked };
}

function pending() {
  const files = openStore().read();
  const waiting = waitingTicket(files);
  const answers = waiting ? [] : unreadAnswers(files);
  out({ waiting, upTo: answers.at(-1)?.at ?? null, answers });
}

const ticketBody = (rules) => `## Goal
What the owner answered holds beyond the tickets he answered it on, so the agents read it as a rule from now on.

## Context
The night run read his new answers and worded these rules (\`owner-direction\` skill, step 0). They are attached as \`guidelines.json\`.

${rules.map((r) => `- ${r.file}: ${r.rule} (from ${r.ref})${r.removes ? `\n  It removes this entry:\n~~~~text\n${r.removes}\n~~~~` : ""}`).join("\n")}

## Scope
In: run \`node scripts/team/owner-feedback.mjs write <path of the attached guidelines.json>\` in the worktree. If \`docs/team/OWNER_PROFILE.md\` passes 300 lines, merge duplicate entries in it. Out: every other change.

## Constraints
- The repository is public: no names, contact data, money figures or details of an open security hole.

## Done when
- \`grep -F\` finds the text of each rule above in its file.
- \`npm run check:ids\` passes.
`;

function fileVerdicts() {
  const { upTo, verdicts } = readJson(file);
  if (!Array.isArray(verdicts)) throw new Error("verdicts must be a list");
  out(openStore().update((files) => {
    const feedback = readFeedback(files);
    if (!upTo || upTo <= feedback.cursor) return { result: { ticket: null, rules: 0, cursor: feedback.cursor } }; // read before
    const waiting = waitingTicket(files);
    if (waiting) throw new Error(`${waiting} has not shipped yet`);
    const answers = unreadAnswers(files).filter((a) => a.at <= upTo);
    if (answers.at(-1)?.at !== upTo) throw new Error("upTo must be the value `pending` printed");
    const byRef = new Map(verdicts.map((v) => [v.ref, v]));
    const missing = answers.filter((a) => byRef.get(a.ref)?.rule === undefined).map((a) => a.ref);
    if (missing.length) throw new Error(`no verdict for: ${missing.join(", ")}`);
    if (byRef.size !== answers.length || verdicts.length !== answers.length) throw new Error("one verdict per pending answer, and no others");
    const worded = answers.filter((a) => byRef.get(a.ref).rule !== null).map((a) => {
      const v = byRef.get(a.ref);
      return { rule: v.rule, file: v.file, confidence: v.confidence, date: a.at.slice(0, 10), id: a.ref.split("@")[0], ref: a.ref, ...(v.replaces ? { replaces: v.replaces } : {}) };
    });
    const { rules } = applied(worded); // a rule that `write` would refuse is refused here, where the agent can still reword it

    const ed = editor(files, new Date().toISOString());
    let ticket = null;
    if (rules.length) {
      const day = ed.now.slice(0, 10);
      const title = `Add ${rules.length === 1 ? "a rule" : `${rules.length} rules`} from the owner's answers to the guidelines`;
      ticket = newTicketId(ed.files, title, ed.now);
      ed.put(ticket, { title, status: STATUS.TODO, priority: "P1", category: "docs", source: `${SOURCE} ${day}`, createdAt: ed.now }, ticketBody(rules));
      ed.addFile(ticket, "guidelines.json", Buffer.from(json(rules)));
    }
    const filed = rules.map((r) => ({ at: ed.now, rule: r.rule, file: r.file, ticket }));
    ed.files[FEEDBACK_PATH] = json({ cursor: upTo, rules: [...feedback.rules, ...filed].slice(-RULES_KEPT) });
    return { files: ed.done(), message: `board: owner feedback read (${rules.length} rules)`, result: { ticket, rules: rules.length, cursor: upTo } };
  }));
}

function write() {
  const { docs } = applied(readJson(file));
  for (const [f, text] of Object.entries(docs)) writeFileSync(path.join(repo, f), text);
  out({ changed: Object.keys(docs) });
}

const run = { pending, file: fileVerdicts, write }[cmd];
if (!run || (cmd !== "pending" && !file)) { console.error("usage: owner-feedback.mjs pending | file <verdicts.json> [--repo <dir>] | write <guidelines.json> [--repo <dir>]"); process.exit(2); }
try { run(); } catch (e) { console.error(`owner-feedback: ${e.message}`); process.exit(1); }
