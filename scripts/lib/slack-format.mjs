// Pure Slack message builders for the team pipeline. No I/O.
//
// qaCardText   ({title, category, priority, model, effort, planModel, fixCycles, did, check, devUrl, commit, half?})
// failCardText ({title, category, attempts, maxAttempts, model, effort, planModel, stage, reason, fixCycles, replanned, lastError, cardUrl, needsHuman, half?})
// runSummaryText ({start, end, shipped:[{title,category}], failed:[{title,category,stage,attempts,maxAttempts,channel}], leftTodo})
// sessionReportText ({label, start, end, shipped:[{title,category,sha}], qaWaiting, doneCount}) → {head, text}
// needsYouCardText ({title, category, priority, why, did, open[], look, cardUrl})
// dailyReportText ({label, needsYou:[{title,url,held}], shipped:[{title}], onDev, promote:{eligible,why,mode}, todo, inProgress}) → {head, text}
// muted (line, rules) → the config rule that mutes a routine line, or null
import { CATEGORIES } from "./team-config.mjs";

export const sha7 = (sha) => String(sha || "").slice(0, 7);

const designRound = (planModel) => (planModel ? `yes (${planModel})` : "no");
const halfSuffix = (half) => (half ? ` (${half} half)` : "");

export function qaCardText(t) {
  return [
    `✅ ${t.title}${halfSuffix(t.half)}   ·   ${t.category} · ${t.priority || "P2"}`,
    `Model: ${t.model} · effort ${t.effort}  ·  design round: ${designRound(t.planModel)}  ·  fix cycles: ${t.fixCycles ?? 0}`,
    `Did: ${t.did || "see commit"}`,
    `Check: ${t.check || "verify the change"}`,
    `Dev: ${t.devUrl}   ·   commit ${sha7(t.commit)}`,
    `✅ approve   ·   🔄 needs work — reply to say what`,
  ].join("\n");
}

export function failCardText(t) {
  const cycles = `${t.fixCycles ?? 0} fix cycle${t.fixCycles === 1 ? "" : "s"}`;
  const tried = t.replanned ? `${cycles}, 1 replan` : cycles;
  const footer = t.needsHuman
    ? "Needs human ✔ — pipeline will skip it until you uncheck."
    : "Back in To Do — retries next run.";
  return [
    `❌ ${t.title}${halfSuffix(t.half)}   ·   ${t.category} · attempt ${t.attempts}/${t.maxAttempts}`,
    `Model: ${t.model} · effort ${t.effort} · design round: ${designRound(t.planModel)}`,
    `Failed at: ${t.stage} — ${t.reason}`,
    `Tried: ${tried}. Last error: ${t.lastError || "n/a"}`,
    `Post-mortem: ${t.cardUrl}`,
    ...(t.question ? [`Needs from you: ${t.question}`] : []),
    footer,
  ].join("\n");
}

export function countByCategory(items) {
  const n = {};
  for (const it of items) n[it.category] = (n[it.category] || 0) + 1;
  return CATEGORIES.filter((c) => n[c]).map((c) => `${c} ${n[c]}`).join(" · ");
}

export function runSummaryText(r) {
  const lines = [
    `🟢 Run done · ${r.start}–${r.end} · ${r.shipped.length} shipped to dev, ${r.failed.length} failed, ${r.leftTodo} left in To Do`,
  ];
  const counts = countByCategory(r.shipped);
  if (counts) lines.push(counts);
  for (const s of r.shipped) lines.push(`• ${s.title}`);
  for (const f of r.failed) lines.push(`Failed: ${f.title} (${f.stage}, attempt ${f.attempts}/${f.maxAttempts} → details in #agent-${f.channel})`);
  return lines.join("\n");
}

export function sessionReportText(s) {
  const head = `📋 *${s.label}* — dev ${s.start}–${s.end}`;
  const tail = `QA: ${s.qaWaiting} waiting · Done: ${s.doneCount} reached main this window`;
  if (!s.shipped.length) return { head, text: `${head}: no work this session.\n${tail}` };
  const lines = [`${head}: ${s.shipped.length} task(s) shipped`];
  const counts = countByCategory(s.shipped);
  if (counts) lines.push(counts);
  for (const t of s.shipped) lines.push(`• ${t.title} (${sha7(t.sha)})`);
  lines.push(tail);
  return { head, text: lines.join("\n") };
}

// The only pipeline message Stefan gets between daily reports: a card he has to decide. ✅ ships it, 🔄 plus a reply
// sends it back with his words (scripts/team/intake.mjs reads both through poll-reactions).
export function needsYouCardText(t) {
  const lines = [
    `🟡 Needs you · ${t.title}   ·   ${t.category || "?"} · ${t.priority || "P2"}`,
    `Why: ${t.why || "the owner review could not clear it"}`,
  ];
  if (t.did) lines.push(`Done so far: ${t.did}`);
  if ((t.open || []).length) lines.push(`Open: ${t.open.slice(0, 3).join(" · ")}`);
  const where = [t.look ? `Look: ${t.look}` : "", t.cardUrl ? `Card: ${t.cardUrl}` : ""].filter(Boolean).join("   ·   ");
  if (where) lines.push(where);
  lines.push(t.kind === "direction"
    ? "Nothing is built yet.   ✅ go ahead as proposed   ·   🔄 reply here with your answer"
    : "✅ ship it   ·   🔄 reply here with what to change");
  return lines.join("\n");
}

const MAX_LISTED = 8;
const listed = (items, line) => {
  const out = items.slice(0, MAX_LISTED).map(line);
  if (items.length > MAX_LISTED) out.push(`• … and ${items.length - MAX_LISTED} more`);
  return out;
};

// One message a day. What needs Stefan comes first and in full; what shipped without him is titles only.
export function dailyReportText(r) {
  const head = `📋 *Daily report* · ${r.label}`;
  const lines = [head];
  const needs = r.needsYou || [];
  if (needs.length) {
    lines.push(`*Needs you (${needs.length})*`);
    lines.push(...listed(needs, (n) => `• ${n.title} — ${n.held ? "ready for your look" : "the pipeline could not finish it"}${n.url ? ` · ${n.url}` : ""}`));
  } else {
    lines.push("Nothing needs you.");
  }
  const shipped = r.shipped || [];
  lines.push(`*In production since the last report: ${shipped.length}*`);
  lines.push(...listed(shipped, (s) => `• ${s.title}`));
  if (r.onDev) {
    const p = r.promote || {};
    lines.push(`On dev, not in production yet: ${r.onDev}${p.eligible ? " (cleared; promotion is running or queued)" : p.why ? ` (waiting: ${p.why})` : ""}`);
  }
  lines.push(`Queue: ${r.todo ?? "?"} to do · ${r.inProgress ?? "?"} in progress`);
  for (const n of r.notes || []) lines.push(n);
  return { head, text: lines.join("\n") };
}

/** @param {Array<{ match: string, unless?: string }>} rules config slack.mute → the first rule that mutes `line`, or null */
export function muted(line, rules) {
  const first = String(line || "").split("\n")[0];
  for (const r of rules || []) {
    let m, u;
    try { m = new RegExp(r.match, "u"); u = r.unless ? new RegExp(r.unless, "u") : null; } catch { continue; } // a broken pattern mutes nothing
    if (m.test(first) && !(u && u.test(String(line)))) return r;
  }
  return null;
}

// Returns [{agent, did, assumed}] from a "## Agent notes" block (commit body or PR body), or [].
export function parseAgentNotes(body) {
  const out = [];
  const m = String(body || "").match(/## Agent notes([\s\S]*?)(?:\n## |\n*$)/);
  if (!m) return out;
  const re = /- agent:\s*(\S+)[\s\S]*?did:\s*(.*?)\s*(?:\n\s*assumed:\s*(.*?))?(?=\n\s*- agent:|\n*$)/g;
  let x;
  while ((x = re.exec(m[1]))) out.push({ agent: x[1].trim(), did: (x[2] || "").trim(), assumed: (x[3] || "none").trim() });
  return out;
}
