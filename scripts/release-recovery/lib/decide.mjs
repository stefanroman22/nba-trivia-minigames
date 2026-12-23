// The decisions of the release recovery, pure: no git, no process, no clock. Lists and numbers: ../config.mjs.
import { DOES_NOT_STOP, SAFE_MIGRATION_OPS, STOPS_PLAYERS } from '../config.mjs';
import { ownFixRelease } from './state.mjs';

/** One retry per failed check. `rerun(id)` → 'pass' | 'fail' | 'error'. Only a second failure is confirmed. */
export function confirm({ ids, rerun }) {
  const out = { confirmed: [], flaky: [], errors: [] };
  for (const id of [...new Set(ids)]) {
    const r = rerun(id);
    (r === 'fail' ? out.confirmed : r === 'pass' ? out.flaky : out.errors).push(id);
  }
  return out;
}

/** → { stops: true | false | null, family, why }; null: no list names this id. */
export function classify(id) {
  const stop = STOPS_PLAYERS.find((r) => r.match.test(id));
  if (stop) return { stops: true, family: stop.family, why: stop.why };
  const go = DOES_NOT_STOP.find((r) => r.match.test(id));
  if (go) return { stops: false, family: go.family, why: go.why };
  return { stops: null, family: 'unknown', why: 'no list in scripts/release-recovery/config.mjs names this check' };
}

/**
 * What one confirmed failure is. before: { failing: [ids] } | null; state: the store document; range: the release's shas.
 * → 'normal-ticket' (it failed before the release, or no list knows it) | 'fix-release-failed' (this release is a fix of
 *   an emergency for this very check) | 'busy' (another emergency runs) | 'emergency'
 */
export function kind({ id, before, state, range }) {
  if (before?.failing?.includes(id) || classify(id).stops === null) return 'normal-ticket';
  if (ownFixRelease(state, id, range)) return 'fix-release-failed';
  return state.open ? 'busy' : 'emergency';
}

const MIGRATION_RE = /^backend\/[^/]+\/migrations\/(?!__init__\.py$).+\.py$/;

/** The calls directly inside `operations = [ … ]` → [{ name, text }], or null when the list cannot be read for sure. */
export function operationsOf(source) {
  const src = String(source);
  const starts = [...src.matchAll(/^\s*operations\s*(?::[^=\n]+)?=\s*\[/gm)];
  if (starts.length !== 1 || /\boperations\s*(\+=|\.)/.test(src)) return null;
  const ops = [];
  let depth = 1, text = '';
  for (let i = starts[0].index + starts[0][0].length; i < src.length; i++) {
    const c = src[i];
    if (c === '#') { while (i + 1 < src.length && src[i + 1] !== '\n') i++; continue; }
    if (c === '"' || c === "'") {
      const q = src.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      for (i += q.length; i < src.length && !src.startsWith(q, i); i++) if (src[i] === '\\') i++;
      i += q.length - 1;
      text += `${c}${c}`; // the string itself is dropped: "null=True" in a help text proves nothing
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if ((c === ',' && depth === 1) || depth === 0) {
      if (text.trim()) ops.push({ name: /^([\w.]+)\s*\(/.exec(text.trim())?.[1] ?? null, text });
      if (depth === 0) return ops;
      text = '';
    } else text += c;
  }
  return null;
}

/** Can the old code run on the schema these migrations leave behind? → { safe, why, migrations }. They are never reversed. */
export function migrationVerdict(files, readFile) {
  const found = files.filter((f) => MIGRATION_RE.test(f.path));
  const migrations = found.map((f) => f.path);
  const no = (why) => ({ safe: false, why, migrations });
  for (const f of found) {
    if (f.status !== 'A') return no(`${f.path} existed before this release and was changed or deleted`);
    const ops = operationsOf(readFile(f.path));
    if (!ops) return no(`the operations of ${f.path} could not be read`);
    const bad = ops.find((o) => {
      const op = /^migrations\.(\w+)$/.exec(o.name || '')?.[1];
      return !(SAFE_MIGRATION_OPS.includes(op) || (op === 'AddField' && /\bnull\s*=\s*True\b/.test(o.text)));
    });
    if (bad) return no(`${f.path} has ${bad.name || 'an operation that is not a plain call'}, which the old code may not run on`);
  }
  return { safe: true, why: migrations.length ? 'every migration only adds to the database; it stays as it is' : 'no migration', migrations };
}

const RELAY_RE = /^multiplayer_server\/(?!test\/|scripts\/|README)/;

/**
 * May the last good release go back? files: what changed between lastGood and head.
 * → { action: 'restore' | 'refuse' | 'skip', why, relayChanged, migrations }
 */
export function restorePlan({ stops, mainHead, head, lastGood, isAncestor, files, readFile }) {
  const relayChanged = files.some((f) => RELAY_RE.test(f.path));
  const m = migrationVerdict(files, readFile);
  const plan = (action, why) => ({ action, why, relayChanged, migrations: m.migrations });
  if (!stops) return plan('skip', 'the failure does not stop players');
  if (mainHead !== head) return plan('refuse', `main is at ${String(mainHead).slice(0, 7)}, no longer at the release ${head.slice(0, 7)}: something was released since`);
  if (lastGood === head || !isAncestor(lastGood, head)) return plan('refuse', `${lastGood.slice(0, 7)} is not an earlier release of ${head.slice(0, 7)}`);
  const wf = files.find((f) => f.path.startsWith('.github/'));
  if (wf) return plan('refuse', `the release changed ${wf.path}, and a push that edits workflows needs rights this path does not have`);
  if (!m.safe) return plan('refuse', m.why);
  return plan('restore', `back to ${lastGood.slice(0, 7)}; ${m.why}`);
}

/**
 * Is this ticket's fix part of an emergency? → { recovery: true | false | null (cannot tell), em }
 * The emergency record on checks-state names the ticket, the ticket's own source names the emergency, and so does the
 * reapply commit in the worktree. One of the three is enough, so editing or commenting on the ticket cannot undo it.
 */
export function recoveryOf({ card, state, subjects }) {
  const em = [state.open, ...state.history].find((e) => e && card?.id && e.ticket === card.id) ?? null;
  if (em || /\brun:em-/.test(card?.source ?? '') || subjects.some((s) => /\(emergency em-\d{12}-/.test(s))) return { recovery: true, em };
  // an emergency that has no ticket on record could be this one
  if (!card?.id || !card.source || (state.open && !state.open.ticket)) return { recovery: null, em };
  return { recovery: false, em };
}

/**
 * May this fix be pushed to main? onMain: it sits on main as it is now; reapplied: the recorded reapply commit is behind it
 * (or there was no restore); hits: ownerOnlyHits of what the push would bring; review: state.json's ownerGate;
 * patchId: the id of the commit that ships. → { push, why }. Only a proven "yes" is a yes.
 */
export function mayPushMain({ recovery, em, onMain, reapplied, hits, review, patchId }) {
  if (recovery === false) return { push: true, why: 'not a recovery ticket: the usual hotfix flow' };
  const no = (why) => ({ push: false, why });
  if (recovery === null) return no('it cannot be told whether this is a recovery ticket');
  if (hits.length) return no(`it changes ${hits.map((h) => `${h.why} (${h.files.join(', ')})`).join(' and ')}: held for the owner`);
  if (!em) return no('the record of its emergency was not found');
  if (em.release.ownerOnly.length) return no(`the release it fixes touched an owner-only surface (${em.release.ownerOnly.join(', ')}): held for the owner`);
  if (!onMain) return no('main moved on, and a recovery fix is never rebased');
  if (!reapplied) return no('the reapply commit dev has is not behind this fix (a rebase or a squash replaced it, or `reapply` was not run)');
  if (review?.action !== 'ship') return no(`the owner review did not clear it${review?.why ? `: ${review.why}` : ''}`);
  if (!patchId || patchId !== review.patchId) return no('the commit is not the diff the owner review cleared');
  return { push: true, why: 'a recovery fix the owner review cleared, on no owner-only surface' };
}
