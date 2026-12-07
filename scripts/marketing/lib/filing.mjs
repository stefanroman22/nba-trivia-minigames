// From tickets to board tickets (docs/team/BOARD.md): which ticket is filed this week, deterministically. The growth lead (when it ran) only
// orders the candidates (plan.json `file`); this module applies the rules no prompt can bend:
//   - a ticket already on the board (any status, Done included) is never filed again (dedupe on Source fp:[<id>]);
//   - an owner-gated ticket is filed only once every decision it names is approved; a declined one never;
//   - `after: <id>@<status>` waits until that ticket's card has reached the status;
//   - at most `cardsPerWeek` new cards a week (Monday 00:00 Paris) and at most `openMax` marketing cards in To Do or
//     In progress at once (the pipeline's queue is shared with everything else the owner asked for);
//   - an invalid ticket (format, privacy) is reported and skipped.
// Every card is created as an ordinary To Do ticket, Target dev, through scripts/board.mjs (seo/board-push's cliClient).
// The board is public: a ticket carries the ticket file's text only; the run's private evidence (Search Console and
// product numbers) stays in <runDir>/evidence/ and never reaches it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gateOf } from './decisions.mjs';
import { STATUS_ORDER, SOURCE_KEY, cardBody, cardTitle, idFromSource, sourceOf, validateTicket } from './tickets.mjs';

const OPEN = ['To Do', 'In progress'];
const reached = (status, want) => STATUS_ORDER.indexOf(status) >= STATUS_ORDER.indexOf(want);

/** The cap tier for a weekly organic click count (null: no Search Console data → the first tier). */
export function capsFor(tiers, weeklyClicks) {
  const sorted = [...tiers].sort((a, b) => a.minWeeklyClicks - b.minWeeklyClicks);
  let t = sorted[0];
  for (const x of sorted) if ((weeklyClicks ?? 0) >= x.minWeeklyClicks) t = x;
  return { cardsPerWeek: t.cardsPerWeek, openMax: t.openMax, minWeeklyClicks: t.minWeeklyClicks };
}

/** The board's marketing cards ([{ id, status, source, created, title, url }]) → Map ticketId → newest card. */
export function cardsByTicket(cards) {
  const m = new Map();
  for (const c of cards) {
    const id = idFromSource(c.source);
    if (!id) continue;
    const prev = m.get(id);
    if (!prev || String(c.created ?? '') > String(prev.created ?? '')) m.set(id, c);
  }
  return m;
}

/**
 * The week's filing plan (pure). `order`: ticket ids in the lead's order, or null (rank order). Tickets the order does
 * not name come after it in rank order, so a lead that forgot one does not bury it.
 * → { entries: [{ id, title, action, why, card? }], capLeft, filedThisWeek, open }
 *   action: 'file' | 'on-board' | 'owner' | 'declined' | 'waiting' | 'cap' | 'invalid'
 */
export function planFiling({ tickets, decisions, cards, order = null, caps, weekStart, privateTerms = [] }) {
  const byTicket = cardsByTicket(cards);
  const mine = cards.filter((c) => idFromSource(c.source));
  const filedThisWeek = mine.filter((c) => Date.parse(c.created ?? 0) >= weekStart).length;
  const open = mine.filter((c) => OPEN.includes(c.status)).length;
  let capLeft = Math.max(0, Math.min(caps.cardsPerWeek - filedThisWeek, caps.openMax - open));

  const byId = new Map(tickets.map((t) => [t.id, t]));
  const ranked = tickets.map((t) => t.id);
  const ids = [...new Set([...(order ?? []).filter((id) => byId.has(id)), ...ranked])];
  const entries = [];
  for (const id of ids) {
    const t = byId.get(id);
    const e = { id, title: t.title, rank: t.rank, gate: t.gate, decisions: t.decisions };
    const card = byTicket.get(id);
    const errors = validateTicket(t, { privateTerms });
    if (card) Object.assign(e, { action: 'on-board', why: card.status ?? 'unknown status', card });
    else if (errors.length) Object.assign(e, { action: 'invalid', why: errors.join('; ') });
    else if (gateOf(t, decisions) === 'declined') Object.assign(e, { action: 'declined', why: `owner declined ${t.decisions.join(', ')}` });
    else if (gateOf(t, decisions) === 'open') Object.assign(e, { action: 'owner', why: `waits for ${t.decisions.join(', ')}` });
    else {
      const blocking = t.after.filter((a) => !byTicket.get(a.id) || !reached(byTicket.get(a.id).status, a.status));
      if (blocking.length) Object.assign(e, { action: 'waiting', why: `after ${blocking.map((a) => `${a.id}@${a.status}`).join(', ')}` });
      else if (capLeft > 0) { capLeft -= 1; Object.assign(e, { action: 'file', why: 'ready' }); }
      else Object.assign(e, { action: 'cap', why: `weekly cap (${caps.cardsPerWeek} new, ${caps.openMax} open) reached` });
    }
    entries.push(e);
  }
  return { entries, capLeft, filedThisWeek, open };
}

/**
 * Creates the tickets of the plan's `file` entries. `client`: { createCard(meta, bodyFile) → id } (seo/board-push
 * cliClient: --target dev, never an attachment). `evidenceDir`: <runDir>/evidence (private, stays there), optional: only
 * named in the log line. → [{ id, title, action: 'card'|'dry'|'error', cardId?, error? }].
 */
export function fileCards(plan, { tickets, client, runId, workDir, evidenceDir = null, dryRun = false, log = console.log }) {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const out = [];
  for (const e of plan.entries.filter((x) => x.action === 'file')) {
    const t = byId.get(e.id);
    const evFile = evidenceDir ? path.join(evidenceDir, `${t.id}.md`) : null;
    const evidence = Boolean(evFile && existsSync(evFile));
    const meta = { title: cardTitle(t), category: t.category, priority: t.priority, difficulty: t.difficulty, source: sourceOf(t.id, runId) };
    if (dryRun) {
      log(`card DRY ${meta.title} · ${meta.category} · ${meta.priority} · ${meta.difficulty} · Source ${meta.source}${evidence ? ' · private evidence kept in the run dir' : ''}`);
      out.push({ id: t.id, title: meta.title, action: 'dry' });
      continue;
    }
    try {
      const dir = path.join(workDir, t.id);
      mkdirSync(dir, { recursive: true });
      const bodyFile = path.join(dir, 'body.md');
      writeFileSync(bodyFile, cardBody(t, { runId }));
      const cardId = client.createCard(meta, bodyFile);
      log(`card ${cardId} ${meta.title}`);
      out.push({ id: t.id, title: meta.title, action: 'card', cardId });
    } catch (err) {
      log(`error ${t.id} ${String(err.message || err).split('\n')[0]}`);
      out.push({ id: t.id, action: 'error', error: String(err.message || err) });
    }
  }
  return out;
}

/** The board's marketing tickets through the client (one find-cards query). */
export const listMarketingCards = (client) => client.findCards([SOURCE_KEY]);
