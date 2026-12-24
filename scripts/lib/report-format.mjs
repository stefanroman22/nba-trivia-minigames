// What the owner reads (docs/team/BOARD.md "How the owner is reached"), as plain Markdown. Pure, no I/O.
//   reportText({ window, open, rules, inProduction, onDev, waiting, promote, otherMain, runs, queue }) → { headline, text }
//   waitingOnDev(commits, ticketCommits, timeZone) → { other, since }: what waits on dev for the next release
//   inboxText(open) → Markdown lines, one numbered entry per open inbox item with how to answer it
//   answerHint(item) → one line: how he answers this item in his own words
//   muted(line, rules) → the config notify.mute rule that makes `line` routine (a note), or null

const MAX_LISTED = 8;
const sha7 = (s) => String(s || "").slice(0, 7);
const listed = (items, line) => {
  const out = items.slice(0, MAX_LISTED).map(line);
  if (items.length > MAX_LISTED) out.push(`- … and ${items.length - MAX_LISTED} more`);
  return out;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What waits on dev for his next release beyond the board's tickets, and since when.
 * @param {Array<{ sha: string, at: string }>} commits origin/main..origin/dev without merges; at: ISO commit time
 * @param {string[]} ticketCommits the commits the board's tickets shipped
 * @param {string} [timeZone]
 * @returns {{ other: number, since: string|null }} other: commits no ticket shipped; since: day of the oldest, "Mon 7 Dec"
 */
export function waitingOnDev(commits, ticketCommits, timeZone = "Europe/Amsterdam") {
  const list = commits || [];
  const known = (ticketCommits || []).filter(Boolean).map((c) => c.toLowerCase().slice(0, 12));
  const other = list.filter((c) => !known.some((k) => c.sha.toLowerCase().startsWith(k))).length;
  const oldest = Math.min(...list.map((c) => Date.parse(c.at)).filter(Number.isFinite));
  const since = Number.isFinite(oldest)
    ? new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short" }).format(oldest).replace(",", "")
    : null;
  return { other, since };
}

/** How he answers an item, in his words. The session that shows it turns his answer into `board.mjs decide`. */
export function answerHint(item) {
  if (item.kind === "held") return `Answer: "ship it", or say what to change${item.ticket ? ' ("drop it" parks it in Backlog)' : ""}.`;
  if (item.kind === "question" && item.ticket) return 'Answer: your decision in your own words ("go ahead" accepts what is proposed).';
  if (item.kind === "failed") return item.ticket
    ? 'Answer: what it needs or what to change ("retry" tries again, "drop it" parks it in Backlog).'
    : "Answer: what to do about it, or \"seen\" if nothing.";
  if (item.kind === "decision") return "Answer: yes or no, with any condition.";
  return "Answer: in your own words.";
}

/** Item text is written by agents that read tickets, pages and tool output: it is shown as one plain line of data
 *  (no line breaks, no Markdown structure, capped), so it can never pass for a heading, a command or a second item. */
export const itemText = (s, max = 240) => {
  const one = String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/[`*#>|]/g, "").replace(/\s{2,}/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

export function inboxText(open) {
  const lines = [];
  (open || []).forEach((it, n) => {
    lines.push(`${n + 1}. **${itemText(it.title, 120) || "untitled"}** (${itemText(it.division, 30) || "team"}, ${itemText(it.kind, 20)}) — ${itemText(it.why) || "needs you"}`);
    if (it.look) lines.push(`   Look: ${itemText(it.look, 200)}`);
    lines.push(`   ${answerHint(it)} Ref: \`${it.id}\``);
  });
  return lines;
}

/**
 * @param {object} r
 * @param {{ label: string, startLabel?: string }} r.window
 * @param {object[]} r.open open inbox items (and synthesised ones for tickets that need him without an item)
 * @param {object[]} [r.rules] [{ rule, file, state, ticket }] guideline rules filed from his answers in the window
 * @param {object[]} r.inProduction [{ title, id?, commit? }] reached main in the window
 * @param {object[]} r.onDev [{ title, id }] shipped to dev, not on main yet
 * @param {{ other: number, since: string|null }|null} [r.waiting] waitingOnDev(); null when git was not read
 * @param {{ eligible?: boolean, why?: string }|null} r.promote the promote gate's answer
 * @param {number} r.otherMain commits on main in the window that belong to no ticket (session work)
 * @param {object[]} r.runs run records of the window, newest first
 * @param {{ todo: number, inProgress: number, held: number, backlog: number }} r.queue
 * @param {string[]} [r.warnings] what could not be read
 */
export function reportText(r) {
  const open = r.open || [], prod = r.inProduction || [], dev = r.onDev || [], runs = r.runs || [];
  const other = r.waiting?.other || 0, waiting = dev.length + other;
  const facts = [`${prod.length} in production`, `${waiting} on dev${r.waiting?.since ? ` (oldest ${r.waiting.since})` : ""}`, plural(runs.length, "run")].join(", ");
  const headline = open.length
    ? `**${plural(open.length, "thing needs", "things need")} you.** ${facts} since ${r.window.startLabel || "the last report"}.`
    : `**Nothing needs you.** ${facts} since ${r.window.startLabel || "the last report"}.`;
  const lines = [headline, ""];
  if (open.length) lines.push(`## Needs you (${open.length})`, ...inboxText(open), "");
  if (r.rules?.length) lines.push("## Rules added from your answers", ...r.rules.map((x) => `- ${itemText(x.rule, 400)} → ${itemText(x.file)} (${itemText(x.state)} · ${itemText(x.ticket)})`), "");
  lines.push(`## Shipped (${r.window.startLabel ? `${r.window.startLabel} to ` : ""}${r.window.label})`);
  lines.push(prod.length ? `In production (${prod.length}):` : "Nothing reached production.");
  lines.push(...listed(prod, (p) => `- ${p.title}${p.commit ? ` (${sha7(p.commit)})` : ""}`));
  if (r.otherMain) lines.push(`Also on main: ${plural(r.otherMain, "commit")} from sessions or promotions.`);
  if (waiting) {
    const p = r.promote || {};
    const count = `${waiting}${r.waiting?.since ? `, the oldest since ${r.waiting.since}` : ""}`;
    lines.push(`On dev, not in production yet (${count})${p.eligible ? ": cleared, the promotion is running or queued" : p.mode === "off" ? ": waiting for your release" : p.why ? `: waiting, ${p.why}` : ""}:`);
    lines.push(...listed(dev, (d) => `- ${d.title}`));
    if (other) lines.push(`- ${plural(other, "commit")} without a ticket`);
  }
  lines.push("");
  lines.push("## Runs");
  if (!runs.length) lines.push("No division ran.");
  const byDiv = new Map();
  for (const x of runs) byDiv.set(x.division, [...(byDiv.get(x.division) || []), x]);
  for (const [d, list] of byDiv) {
    const statuses = [...new Set(list.map((x) => x.status))].join(", ");
    const counts = {};
    for (const x of list) for (const [k, v] of Object.entries(x.counts || {})) counts[k] = (counts[k] || 0) + (Number(v) || 0);
    const c = Object.entries(counts).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(", ");
    lines.push(`- **${d}**: ${plural(list.length, "run")}, ${statuses}${c ? ` · ${c}` : ""} — ${list[0].summary || "no summary"}`);
  }
  if (r.queue) lines.push("", `Queue: ${r.queue.todo} to do · ${r.queue.inProgress} in progress · ${r.queue.held} held · ${r.queue.backlog} in backlog`);
  for (const w of r.warnings || []) lines.push(`_Not read: ${w}_`);
  return { headline, text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() };
}

/** @param {Array<{ match: string, unless?: string }>} rules config notify.mute → the first rule that makes `line` routine, or null */
export function muted(line, rules) {
  const first = String(line || "").split("\n")[0];
  for (const r of rules || []) {
    let m, u;
    try { m = new RegExp(r.match, "u"); u = r.unless ? new RegExp(r.unless, "u") : null; } catch { continue; } // a broken pattern mutes nothing
    if (m.test(first) && !(u && u.test(String(line)))) return r;
  }
  return null;
}
