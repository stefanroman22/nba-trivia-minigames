// The owner's answers as guideline rules (scripts/team/owner-feedback.mjs, `owner-direction` skill step 0). Pure, no
// I/O: which answers are unread, whether a worded rule may be written, and the text of a doc with the rule in it.
import { STATUS } from "../../lib/team-config.mjs";
import { allItems, allTickets, readLog, str, wasDropped } from "../../lib/board-model.mjs";

/** The cursor, the last rules filed and the rules he dropped:
 *  { cursor: ISO, rules: [{ at, rule, file, ticket, ref }], drops: [{ ref, rule, file, at, note, ticket }] }.
 *  `ref` is the answer's ref; a drop's `ticket` is the rules ticket that removes it, "none" when the rule was in no
 *  doc, null while pending. */
export const FEEDBACK_PATH = "inbox/feedback.json";
/** Where reading starts. Earlier answers are not read: six rules from 2026-12-22 were put in OWNER_PROFILE.md by hand. */
const FIRST_CURSOR = "2026-12-23T00:00:00.000Z";
export const SOURCE = "owner feedback";

const PROFILE = "docs/team/OWNER_PROFILE.md";
const GAME_DOC = "docs/GAME_DESIGN_CONSTRAINTS.md";
const GAME_SECTION = 11; // of GAME_DOC: numbered headings, so brief.mjs can quote them
const GAME_TITLE = `## ${GAME_SECTION}. Rules from the owner's answers`;
const GAME_RULE_RX = new RegExp(`^### RULE ${GAME_SECTION}\\.(\\d+)`);
const TARGETS = [
  /^docs\/team\/(OWNER_PROFILE|PROMPT_STANDARD)\.md$/, /^docs\/GAME_DESIGN_CONSTRAINTS\.md$/, /^docs\/(security|testers)\/README\.md$/,
  /^\.claude\/skills\/(marketing|seo|seo-indexing|seo-onpage|seo-research)\/SKILL\.md$/,
  /^\.claude\/agents\/(marketing-[a-z-]+|seo|browser-qa|ui-check-[a-z-]+|logic-check-triage)\.md$/,
];
export const CONFIDENCE = ["high", "medium", "low"];
/** The marker insertRule ends a rule's line with: `(owner, <date>, <id>)`. */
export const RULE_MARK_RX = /\(owner, \d{4}-\d{2}-\d{2}, [a-z0-9][a-z0-9-]*\)\s*$/;
const EMAIL_RX = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const MONEY_RX = /[$€£]\s?\d|\b(?:eur|usd|gbp)\s?\d|\b\d[\d.,]*\s?k?\s?(?:[$€£]|(?:eur|euros?|usd|dollars?|gbp|pounds?)\b)/i;

export function readFeedback(files) {
  const f = files[FEEDBACK_PATH] === undefined ? {} : JSON.parse(str(files[FEEDBACK_PATH]));
  return { cursor: f.cursor || FIRST_CURSOR, rules: f.rules || [], drops: f.drops || [] };
}

/** Every answer he gave, oldest first. Only `note` is his words; `title` and `why` are context. A line that drops a
 *  rule (`decide --drop-rule`) is not an answer to read rules from. */
export function allAnswers(files) {
  const items = allItems(files);
  const out = [];
  for (const { meta } of allTickets(files, { archived: true })) {
    for (const l of readLog(files, meta.id)) {
      if (l.kind !== "decision" || l.by !== "owner" || l.dropRule) continue;
      const why = items.find((i) => i.ticket === meta.id && i.answer?.at === l.at)?.why || "";
      out.push({ ref: `${meta.id}@${l.at}`, at: l.at, title: meta.title, why, decision: l.decision, note: str(l.note).trim() });
    }
  }
  for (const i of items) {
    if (!i.ticket && i.answer?.by === "owner") out.push({ ref: i.id, at: i.answer.at, title: i.title, why: i.why || "", decision: i.answer.decision, note: str(i.answer.note).trim() });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.ref.localeCompare(b.ref));
}

/** His answers with words, later than the cursor, oldest first. */
export function unreadAnswers(files) {
  const { cursor } = readFeedback(files);
  return allAnswers(files).filter((a) => a.note && a.at > cursor);
}

/** The id of a feedback ticket that has not shipped yet, or null. One an agent parked in Backlog still waits (its
 *  rules are in no doc yet); only the owner dropping it ends the wait. */
export function waitingTicket(files) {
  const t = allTickets(files).find(({ meta: m }) => m.source.startsWith(SOURCE)
    && ([STATUS.TODO, STATUS.IN_PROGRESS].includes(m.status) || (m.status === STATUS.QA && m.needsOwner)
      || (m.status === STATUS.BACKLOG && !wasDropped(readLog(files, m.id)))));
  return t ? t.meta.id : null;
}

/** Is this a file a rule may be written to? */
export const isTarget = (file) => TARGETS.some((re) => re.test(String(file)));

/** Why a rule may not be written, or null. r: { rule, file, confidence, replaces? } */
export function ruleProblem(r) {
  if (typeof r.rule !== "string" || !r.rule.trim()) return "the rule must be text, or null for an answer that is not a rule";
  if (/[\r\n]/.test(r.rule)) return "the rule must be one line";
  if (EMAIL_RX.test(r.rule)) return "the rule holds an email address (the repository is public)";
  if (MONEY_RX.test(r.rule)) return "the rule holds a money figure (the repository is public)";
  if (!isTarget(r.file)) return `${r.file} is not a file this step may write`;
  if (!CONFIDENCE.includes(r.confidence)) return `confidence must be one of: ${CONFIDENCE.join(", ")}`;
  if (r.replaces !== undefined && r.replaces !== null && !norm(r.replaces)) return "replaces must be text from the entry it replaces";
  return null;
}

const norm = (s) => String(s).replace(/\s+/g, " ").trim();
/** The same rule in the same file, whatever its spacing: how a dropped rule is known when it comes back. */
export const sameRule = (a, b) => a.file === b.file && norm(a.rule) === norm(b.rule);
const indentOf = (line) => /^\s*/.exec(line)[0].length;

/** Line ranges [start, end) of every list item, continuation lines and nested items included. */
function bullets(lines) {
  const out = [];
  lines.forEach((line, start) => {
    if (!/^\s*(?:[-*]|\d+\.)\s/.test(line)) return;
    let end = start + 1;
    for (let i = end; i < lines.length; i += 1) {
      if (!lines[i].trim()) continue;
      if (indentOf(lines[i]) <= indentOf(line)) break;
      end = i + 1;
    }
    out.push([start, end]);
  });
  return out;
}

/** The one innermost range that holds `text`. */
function holding(lines, ranges, text, file) {
  const hits = ranges.filter(([a, b]) => norm(lines.slice(a, b).join(" ")).includes(norm(text)));
  const inner = hits.filter(([a, b]) => !hits.some(([c, d]) => c >= a && d <= b && d - c < b - a));
  if (inner.length !== 1) throw new Error(`replaces matches ${inner.length} entries of ${file}, not one: "${norm(text)}"`);
  return inner[0];
}

/** Line ranges of the numbered rules in the game doc's own section for them. */
function gameRules(lines) {
  const section = lines.indexOf(GAME_TITLE);
  const end = section < 0 ? lines.length : sectionEnd(lines, section);
  const heads = lines.flatMap((l, i) => (i > section && i < end && GAME_RULE_RX.test(l) ? [i] : []));
  return heads.map((h, n) => [h, heads[n + 1] ?? end]);
}

/**
 * The lines `replaces` would remove. Only a plain one-paragraph entry: one that holds nested items (or anything else
 * whose removal would take more than the one rule) is refused.
 */
function replacedRange(lines, r) {
  const game = r.file === GAME_DOC;
  const [a, b] = holding(lines, game ? gameRules(lines) : bullets(lines), r.replaces, r.file);
  const rest = lines.slice(a + 1, b);
  const plain = game
    ? rest.filter((l) => l.trim()).length <= 1
    : !rest.some((l) => !l.trim() || /^\s*(?:[-*+]\s|\d+[.)]\s|[|>#]|```|~~~)/.test(l))
      && !(lines[b]?.trim() && !/^\s*(?:[-*]|\d+\.)\s/.test(lines[b]) && !/^#/.test(lines[b])) // text that runs on below the item
      && lines.slice(0, a).filter((l) => /^\s*(?:```|~~~)/.test(l)).length % 2 === 0; // inside a code block
  if (!plain) throw new Error(`replaces matches an entry of ${r.file} that holds more than one rule; name one of its sub-items, or leave replaces out: "${norm(r.replaces)}"`);
  return [a, b];
}

const splitLines = (text) => text.replace(/\s+$/, "").split(/\r?\n/);
const wording = (r) => (r.confidence === "low" && !/\binferred\b/i.test(r.rule) ? `Inferred: ${r.rule.trim()}` : r.rule.trim());
const isPresent = (lines, r) => (r.file === GAME_DOC
  ? lines.some((l) => /^### RULE /.test(l) && l.endsWith(` — ${wording(r)}`))
  : lines.some((l) => l.includes(`] ${wording(r)} (owner, `)));

/** The text that insertRule would remove for `replaces`, or null when it removes nothing. */
export function replacedText(text, r) {
  const lines = splitLines(text);
  return r.replaces && !isPresent(lines, r) ? lines.slice(...replacedRange(lines, r)).join("\n").trimEnd() : null;
}

const sectionEnd = (lines, from) => { const i = lines.findIndex((l, n) => n > from && /^## /.test(l)); return i < 0 ? lines.length : i; };

/** Put `block` after the last text line before `at`; `gap`: with a blank line between them. */
function insertBefore(lines, at, block, gap) {
  let i = at;
  while (i > 0 && !lines[i - 1].trim()) i -= 1;
  return [...lines.slice(0, i), ...(gap ? [""] : []), ...block, "", ...lines.slice(at)];
}

/**
 * A doc's text with the rule in it. An identical rule changes nothing; `replaces` swaps the entry that holds it.
 * @param {string} text  @param {{ rule: string, file: string, confidence: string, date: string, id: string, replaces?: string }} r
 */
export function insertRule(text, r) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let lines = splitLines(text);
  if (isPresent(lines, r)) return text;
  const rule = wording(r);
  const from = `(owner, ${r.date}, ${r.id})`;
  const game = r.file === GAME_DOC;
  const title = game ? GAME_TITLE : "## Rules from his answers";
  const section = lines.indexOf(title);
  if (game) {
    const numberOf = (i) => Number(GAME_RULE_RX.exec(lines[i])[1]);
    const block = (n) => [`### RULE ${GAME_SECTION}.${n} — ${rule}`, "", `- **${r.date}** [${r.confidence}] ${from}`];
    if (r.replaces) {
      const [a, b] = replacedRange(lines, r);
      lines = [...lines.slice(0, a), ...block(numberOf(a)), "", ...lines.slice(b)];
    } else {
      const next = block(Math.max(0, ...gameRules(lines).map(([i]) => numberOf(i))) + 1);
      lines = insertBefore(lines, section < 0 ? lines.length : sectionEnd(lines, section), section < 0 ? [title, "", ...next] : next, true);
    }
  } else {
    const entry = `**${r.date}** [${r.confidence}] ${rule} ${from}`;
    if (r.replaces) {
      const [a, b] = replacedRange(lines, r);
      const marker = /^\s*(?:[-*]|\d+\.)\s+/.exec(lines[a])[0];
      lines = [...lines.slice(0, a), marker + entry, ...lines.slice(b)];
    } else if (section >= 0) lines = insertBefore(lines, sectionEnd(lines, section), [`- ${entry}`], false);
    else {
      const open = r.file === PROFILE ? lines.indexOf("## Open questions") : -1;
      lines = insertBefore(lines, open < 0 ? lines.length : open, [title, "", `- ${entry}`], true);
    }
  }
  return lines.join(eol).replace(/\s+$/, "") + eol;
}

/** Every entry of a doc as one line each: its list items, or in the game doc the headings of its numbered rules. */
export function entriesOf(text, file) {
  const lines = splitLines(text);
  if (file === GAME_DOC) return lines.filter((l) => /^### RULE \d/.test(l)).map((l) => norm(l.replace(/^###\s+/, "")));
  return bullets(lines).map(([a, b]) => norm(lines.slice(a, b).join(" ")));
}

/**
 * A doc's text without the entry insertRule wrote for `r` (a rule he dropped). No such entry, or more than one: the
 * text unchanged. The game doc's later rules keep their numbers.
 * @param {string} text  @param {{ rule: string, file: string, confidence: string, date: string, id: string }} r
 */
export function removeRule(text, r) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = splitLines(text);
  const rule = wording(r);
  const from = `(owner, ${r.date}, ${r.id})`;
  const hits = lines.flatMap((line, i) => {
    if (r.file !== GAME_DOC) return line.trimEnd().endsWith(`] ${rule} ${from}`) ? [[i, i + 1]] : [];
    // the heading, the blank line, its dated bullet and one blank line after it
    const head = GAME_RULE_RX.test(line) && line.endsWith(` — ${rule}`)
      && lines[i + 1] === "" && lines[i + 2] === `- **${r.date}** [${r.confidence}] ${from}`;
    return head ? [[i, lines[i + 3] === "" ? i + 4 : i + 3]] : [];
  });
  if (hits.length !== 1) return text;
  const [a, b] = hits[0];
  return [...lines.slice(0, a), ...lines.slice(b)].join(eol).replace(/\s+$/, "") + eol;
}
