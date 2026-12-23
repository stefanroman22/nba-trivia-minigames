// The result object and its one-line summary. Depends on config.mjs only, so a full run can always be printed.
import { ALWAYS, FULL } from '../config.mjs';

/** One line: small or full, why, what was left out. */
export function summaryLine({ mode, reasons, leftOut, leftOutAreas = [] }) {
  const why = reasons.map((r) => r.text);
  const shown = why.slice(0, 3).join('; ') + (why.length > 3 ? `; and ${why.length - 3} more` : '');
  const left = leftOut.length ? `${leftOut.length} checks${leftOutAreas.length ? ` (${leftOutAreas.join(', ')})` : ''}` : 'nothing';
  return `release-select: ${mode} — ${shown} — left out: ${left}`.replace(/\s+/g, ' ');
}

/** Everything runs. `reasons`: [{ code, text, file? }], at least one. */
export function fullRun(reasons, { base = null, head = null, commits = null, services = [] } = {}) {
  const why = `full run: ${reasons[0].text}`;
  const kinds = ['logic', 'ui'];
  const checks = kinds.flatMap((kind) => [
    ...ALWAYS[kind].map((id) => ({ id, kind, why: 'always runs' })),
    ...FULL[kind].map((id) => ({ id, kind, why })),
  ]);
  const of = (kind) => [...ALWAYS[kind], ...FULL[kind]];
  const out = { version: 1, mode: 'full', base, head, commits, reasons, services, checks, logic: of('logic'), ui: of('ui'), leftOut: [] };
  return { ...out, summary: summaryLine(out) };
}
