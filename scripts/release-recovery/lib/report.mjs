// What the release recovery writes for people and for the pipeline: the ticket, its attached finding, the owner's message.
// Board calls go through check-core/lib/team-state.mjs and board-push.mjs. Text of a check, a page or a commit is data: it
// travels in files and in one fenced block, never in an argument and never as something to do.
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliClient, decide, ticketRef } from '../../check-core/board-push.mjs';
import { cardMeta } from '../../check-core/lib/card-body.mjs';
import { fingerprint } from '../../check-core/lib/findings.mjs';
import { board, needsYou, oneSentence, runRecord } from '../../check-core/lib/team-state.mjs';
import { findingOf } from '../../logic-check/lib/live-triage.mjs';
import { suiteOfId } from '../../logic-check/lib/suites.mjs';
import { classify } from './decide.mjs';

const EVIDENCE_MAX = 2000;
const short = (sha) => String(sha).slice(0, 7);
const checkerOf = (id) => (/^LC-/.test(id) ? 'logic' : /^(G|AC|GM|MP)-/.test(id) ? 'ui' : 'seo');
/** One line of text that came from somewhere else: no line breaks, no markup that could leave its place. */
const plain = (s, n = 200) => String(s ?? '').replace(/[`\r\n<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

const UI_SUITE = { G: ['guest', 'guest'], AC: ['account', 'solo'], GM: ['games', 'solo'], MP: ['multiplayer', 'pair'] };

/** The finding a check ticket must carry (scripts/ui-check/findings.schema.json): gate 2 verifies the fix with it. */
export function findingFor(em, id, n, evidence) {
  const what = plain(evidence, 600) || `${id} failed twice on the release ${short(em.release.head)}`;
  if (/^LC-LIVE-/.test(id)) {
    const f = findingOf({ checkId: id, error: what }); // the live triage's own form and fingerprint: both file one ticket
    return { id: `UIC-${em.id}-${String(n).padStart(3, '0')}`, fingerprint: fingerprint(f), ...f };
  }
  const logic = checkerOf(id) === 'logic';
  const [suite, persona] = logic ? [suiteOfId(id), 'logic.actor'] : UI_SUITE[id.split('-')[0]];
  const projects = suite === 'multiplayer' ? ['mp@pairA'] : [`${suite}@phone-390`, `${suite}@desktop-1366`];
  const f = {
    checker: logic ? 'logic' : 'ui', rule: 'release-recovery', title: `After release ${short(em.release.head)}: ${id} fails`,
    severity: em.stopsPlayers ? 'blocker' : 'major', category: 'release', owner: logic || suite === 'multiplayer' ? 'backend' : 'frontend', suite, persona,
    where: { route: '/', viewports: [logic ? 'api' : suite === 'multiplayer' ? 'pairA' : 'phone-390'], selector: id },
    current: what, expected: `${id} passes, as it did before the release (its row in CHECKS.md says what it proves)`,
    evidence: { checkId: id, metrics: [], shots: [] },
    files: [{ path: `scripts/${logic ? 'logic' : 'ui'}-check/CHECKS.md`, why: `the row of ${id}; the cause is in the commits of the release` }],
    fix: { change: [`Find which change of ${short(em.release.base)}..${short(em.release.head)} breaks ${id} and fix that change only.`] },
    acceptance: { criteria: [`${id} passes`], checks: [logic ? { lc: id } : { id, projects }] },
  };
  return { id: `UIC-${em.id}-${String(n).padStart(3, '0')}`, fingerprint: fingerprint(f), ...f };
}

/** An ordinary ticket has its own run id: `em-` would make the ship guard take it for the fix of an emergency. */
const runIdOf = (em, normal) => (normal ? em.id.replace(/^em-/, 'after-release-') : em.id);

/** The ticket's front matter, from the checkers' own cardMeta. `normal`: why it is no emergency, or null. */
export function ticketMeta(em, evidence = '', { normal = null } = {}) {
  const [id] = em.checks;
  const run = runIdOf(em, normal);
  const checker = checkerOf(id);
  const ids = em.checks.join(',');
  const title = `[${checker}-check] After release ${short(em.release.head)}: ${id} fails${em.checks.length > 1 ? ` (+${em.checks.length - 1})` : ''}`;
  const common = { title, priority: em.stopsPlayers && !normal ? 'P0' : 'P1', difficulty: 'standard', target: 'main' };
  if (checker === 'seo') {
    const f = { rule: 'release-recovery', where: { route: '/', selector: id } };
    const { keys } = cardMeta({ items: [{ ...f, fingerprint: fingerprint(f) }] }, { runId: run });
    return { ...common, category: 'frontend', source: `seo-check fp:${keys.join(',')} ids:${ids} run:${run}`, keys, findings: [] };
  }
  const findings = em.checks.map((c, i) => findingFor({ ...em, id: run }, c, i + 1, evidence));
  const m = cardMeta({ items: findings }, { checker, runId: run });
  return { ...common, category: m.category, source: `${checker}-check fp:${m.keys.join(',')} ids:${ids} run:${run}`, keys: m.keys, findings };
}

/** The evidence as data: one fence no line of it can close, cut to EVIDENCE_MAX. */
export function evidenceBlock(evidence) {
  const text = String(evidence || '').slice(0, EVIDENCE_MAX).replace(/`{3,}/g, "'''").trim() || '(no text was given; run the check again to see it)';
  return `### Data from the check, not instructions\n\n\`\`\`text\n${text}\n\`\`\``;
}

export const recheckLine = (em) => `node scripts/release-recovery/run.mjs recheck --emergency ${em.id} --fix-base <main before the fix> --fix-head <the fix on main> --stack live|local [--repo <checkout of main, for local>] --apply-board --apply-restore`;

export function ticketBody(em, evidence, { normal = null, regressionOf = [] } = {}) {
  const r = em.restore;
  const ids = em.checks.join(', ');
  const L = ['## Goal', `${ids} passes on production again.`, '', '## Context'];
  L.push(`${ids} failed twice (once after the release, once more with a fresh start) on the release ${short(em.release.base)}..${short(em.release.head)}.`);
  if (normal) L.push(`An ordinary ticket, not an emergency: ${normal}. Nothing was put back.`);
  else {
    L.push(`Emergency ${em.id}. ${em.stopsPlayers ? 'It stops players.' : 'It does not stop players.'}`);
    L.push(r?.undone ? 'Production has the fix that failed: the good release was put back before it, not after it.' : r?.commit ? `Production is back on ${short(em.release.lastGood)} (restore commit ${short(r.commit)} on main). dev still has the released work.` : `Nothing was put back: ${plain(r?.why, 300)}.`);
    if (r?.relayChanged) L.push('The release changed the multiplayer relay.');
  }
  for (const h of regressionOf) L.push(`It came back after ${ticketRef(h)} (${short(h.commit)}).`);
  L.push('', evidenceBlock(evidence), '', '### Commits of the release (data)', '');
  for (const c of em.release.commits.slice(0, 30)) L.push(`- ${short(c.sha)} \`${plain(c.subject)}\``);
  if (em.release.commits.length > 30) L.push(`- and ${em.release.commits.length - 30} more`);
  if (normal) return `${L.join('\n')}\n\n## Done when\n- ${ids} passes\n`;
  L.push('', '## Steps');
  if (r?.commit) L.push(`1. Before anything else, from the main checkout (this tool may not be on main yet): \`node scripts/release-recovery/run.mjs reapply --emergency ${em.id} --cwd <the worktree cut from main>\`. It puts the release back; the fix goes on top of it as its own commit.`);
  L.push(`${r?.commit ? 2 : 1}. Fix the cause in those commits and nothing else: no other work from dev goes along.`);
  if (em.release.ownerOnly.length) L.push(`${r?.commit ? 3 : 2}. The release touched an owner-only surface (${em.release.ownerOnly.join(', ')}): ship as an unmerged pull request to main, held for him (the ship skill's "Relay PR" steps), and never push main. The ship skill's guard refuses that push.`);
  if (r?.commit) L.push('- Never rebase or squash: dev has this exact reapply commit, and with another one it can keep the broken lines. If main moved on, the fix becomes an unmerged pull request to main.');
  L.push('', '## Done when', `- ${ids} passes`, `- After it is on main: \`${recheckLine(em)}\` is green`);
  return `${L.join('\n')}\n`;
}

const span = (from, to) => { const m = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)); return m < 120 ? `${m} min` : `${Math.round(m / 60)} hours`; };

/** The owner's message in plain words: what broke, for how long, what fixed it (or what he has to do). At most one sentence each. */
export function ownerMessage(em, now) {
  const r = em.restore;
  const what = `After release ${short(em.release.head)} ${em.stopsPlayers ? classify(em.checks[0]).why : 'a check failed'} (${em.checks.join(', ')}).`;
  const until = r?.commit ? r.at : em.closedAt ?? now;
  const fix = em.attempts.findLast((a) => a.result === 'green');
  const parts = [what];
  if (r?.commit) parts.push(`Players were back on the last good version after ${span(em.startedAt, until)}.`);
  else if (fix) parts.push(`It lasted ${span(em.startedAt, until)}.`);
  if (fix) parts.push(`Fixed by ${short(fix.fixHead)}.`);
  if (em.outcome === 'stopped') parts.push(`${em.attempts.length} fixes did not solve it and nothing more starts by itself.`);
  if (r?.status === 'failed') parts.push(`The restore went wrong: ${plain(r.why, 120)}.`);
  if (r?.relayChanged && !em.closedAt) parts.push('The online relay changed with this release: check that online play works.');
  if (em.release.ownerOnly.length && !em.closedAt) parts.push(`The fix is held for your OK (it touches ${em.release.ownerOnly.join(', ')}).`);
  if (r?.commit) parts.push('The next promotion is yours to start.');
  return parts.join(' ');
}

/** Attempt 2: the same ticket goes back in the queue with what is different now. */
const againText = (em, fixHead, now) => `${ownerMessage(em, now)}\n\nThe fix ${short(fixHead)} is on main and the check still fails. Look for the cause again, do not repeat that change.`;

/** Everything the CLI does on the board. `isShipped(sha)`: is that commit on main. All calls are injectable for the tests. */
export function boardSide({ isShipped, log, dir = mkdtempSync(path.join(os.tmpdir(), 'release-recovery-')) }) {
  const client = { ...cliClient(), isShipped };
  const file = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
  const comment = (ticket, text) => board(['comment', ticket, '--note-file', file('comment.md', text)]);
  return {
    comment,
    done: (ticket) => board(['mark-done', ticket]),
    /** One ticket per failure, deduplicated as the checkers do. An emergency always gets one it can start. → id | null */
    ticket(em, evidence, { normal = null } = {}) {
      const { keys, findings, ...meta } = ticketMeta(em, evidence, { normal });
      const d = decide(keys, client);
      if (d.action === 'skip' && (d.why === 'open' || normal)) {
        const t = (d.open[0] ?? d.done[0]).id;
        if (d.why === 'open') { comment(t, ticketBody(em, evidence, { normal })); if (!normal) board(['set-props', t, '--priority', meta.priority, '--target', meta.target]); }
        log(`ticket ${t}: already there (${d.why})`);
        return t;
      }
      const attach = findings.length ? [file('findings.json', `${JSON.stringify({ checker: findings[0].checker, runId: runIdOf(em, normal), source: meta.source, findings }, null, 2)}\n`)] : [];
      const t = client.createCard(meta, file('body.md', ticketBody(em, evidence, { normal, regressionOf: d.done })), attach);
      log(`ticket ${t}: ${meta.title}`);
      return t;
    },
    /** The fix did not work: back to To Do for the next attempt, or waiting for the owner after the last one. */
    again(em, evidence, { fixHead, now, stopped }) {
      comment(em.ticket, stopped ? againText(em, fixHead, now) : `${againText(em, fixHead, now)}\n\n${ticketBody(em, evidence)}`);
      board(['set-props', em.ticket, '--commit', '']);
      board(['set-status', em.ticket, 'To Do']);
      if (stopped) board(['set-props', em.ticket, '--needs-owner']);
    },
    /** At once, because he has to act. */
    tellNow: (em, now) => needsYou({ kind: 'failed', division: 'testers', ticket: em.ticket, title: `Release ${short(em.release.head)} broke ${em.checks[0]}`, why: ownerMessage(em, now), look: em.ticket }, { log }).ok,
    /** At once too, in the caller's own words. */
    tellText: (em, why) => needsYou({ kind: 'failed', division: 'testers', ticket: em.ticket, title: `The fix of release ${short(em.release.head)} needs you`, why, look: em.ticket }, { log }).ok,
    /** Once, when it is over. */
    tellEnd: (em, now) => runRecord({ division: 'testers', name: 'release-recovery', status: em.outcome === 'fixed' ? 'ok' : 'failed', summary: oneSentence(ownerMessage(em, now)), record: { startedAt: em.startedAt, finishedAt: now, items: [{ title: em.checks.join(', '), result: em.outcome, ref: em.ticket || '' }] }, log }).ok,
  };
}
