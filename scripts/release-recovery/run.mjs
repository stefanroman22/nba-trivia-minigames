#!/usr/bin/env node
// A check failed after a release: confirm it, put the last good release back when players are stopped, file the ticket and
// name (or start) its pipeline run, and after the fix check again (docs/testers/README.md, "After a release fails a check").
// Nothing starts this by itself yet. Without an --apply flag it only prints what it would do. Lists: config.mjs.
//   node scripts/release-recovery/run.mjs run --failed <id[,id]> --base <sha> --head <sha> --stack live|local [--repo <dir>]
//        [--before <file>] [--last-good <sha>] [--evidence <file>] [--gate status|none] [--apply-board] [--apply-restore] [--start]
//        --base..--head   the release: main before it and main after it
//        --repo           the checkout a local stack runs (needed with --stack local)
//        --before         { "failing": [ids] }: what already failed before the release. Without it: nothing did.
//        --last-good      the release to go back to (default --base)
//        --evidence       a text file with the failure; it goes into the ticket as data
//        --gate none      only for a remote on this machine, which has no security gate
//        --apply-board    write the emergency record, the ticket and the owner's messages
//        --apply-restore  push the restore's merge to dev, then the restore to main (needs --apply-board)
//        --start          run `npm run team` for that ticket only (needs --apply-board)
//   … run.mjs reapply --emergency <id> --cwd <the fix worktree, cut from main>   put the release back, the fix goes on top
//   … run.mjs recheck --emergency <id> --fix-base <sha> --fix-head <sha> --stack live|local [--repo <dir>] [--before <file>]
//        [--last-full <file>] [--neighbours <id,id>] [--apply-board] [--apply-restore] [--start]
//        the failed checks and the ones scripts/release-select picks for the fix (--neighbours names them instead)
//   … run.mjs guard --run-dir <.team/run/<slug>> --repo <fix worktree>
//        before any push to main (ship skill): exit 0 = push, anything else = do not push main. Prints { push, recovery, why }
//        and reads only. A recovery fix on an owner-only surface, or one the owner review did not clear, is never pushed.
//   … run.mjs end --emergency <id> --outcome fixed|stopped|held [--apply-board]
//        ends an emergency by hand: records the outcome, no inbox item; a second time does nothing
//   … run.mjs status [--json]               exit 0: no emergency, 3: one is running
// Common: --cwd <git dir> --remote origin --main main --dev dev --state-branch checks-state --now <ISO> --json
// Exit: 0 handled or nothing to do · 1 the owner was told at once, or something broke (its line is on stderr) ·
//       2 bad arguments · 3 an emergency is running ·
//       4 a check could not be run again, so nothing was decided or written
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../check-core/lib/home.mjs';
import { readJson, runPath } from '../check-core/lib/findings.mjs';
import { DEFAULT_BRANCH, storeGit } from '../check-core/lib/state-store.mjs';
import { SUITES } from '../logic-check/lib/suites.mjs';
import { checkOutcomes } from '../smoke/lib/smoke-state.mjs';
import { ownerOnlyHits } from '../team/lib/owner-rules.mjs';
import { commitPatchId } from '../team/lib/patch-id.mjs';
import { GATE_TIMEOUT_MIN, MAX_ATTEMPTS, SOURCES } from './config.mjs';
import { classify, confirm, kind, mayPushMain, recoveryOf, restorePlan } from './lib/decide.mjs';
import * as G from './lib/git.mjs';
import * as S from './lib/state.mjs';
import { boardSide, ownerMessage, ticketMeta } from './lib/report.mjs';

const ID_RE = /^[A-Z][A-Z0-9]*(-[A-Za-z0-9]+)+$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const EM_RE = /^em-\d{12}-[a-z0-9-]+$/;
const NAME_RE = /^[A-Za-z0-9][\w./-]*$/;
const COMMON = { cwd: 1, remote: 1, main: 1, dev: 1, 'state-branch': 1, now: 1, json: 0 };
const CHECKING = { stack: 1, repo: 1, before: 1, evidence: 1, gate: 1, 'apply-board': 0, 'apply-restore': 0, start: 0 };
const FLAGS = {
  run: { ...COMMON, ...CHECKING, failed: 1, base: 1, head: 1, 'last-good': 1 },
  recheck: { ...COMMON, ...CHECKING, emergency: 1, 'fix-base': 1, 'fix-head': 1, 'last-full': 1, neighbours: 1 },
  reapply: { ...COMMON, emergency: 1, repo: 1 },
  end: { ...COMMON, emergency: 1, outcome: 1, 'apply-board': 0 },
  guard: { ...COMMON, repo: 1, 'run-dir': 1 },
  status: COMMON,
};
const short = (sha) => sha.slice(0, 7);
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
class Usage extends Error {}

/** argv → checked options; throws Usage. Nothing is read, fetched or started before this passes. */
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const flags = FLAGS[cmd];
  if (!flags) throw new Usage(`the command is one of ${Object.keys(FLAGS).join(', ')}`);
  const o = { cmd, cwd: ROOT, remote: 'origin', main: 'main', dev: 'dev', 'state-branch': process.env.CHECKS_STATE_BRANCH || DEFAULT_BRANCH, gate: 'status', now: new Date().toISOString() };
  for (let i = 0; i < rest.length; i++) {
    const name = rest[i].replace(/^--/, '');
    if (!rest[i].startsWith('--') || !Object.hasOwn(flags, name)) throw new Usage(`unknown argument ${rest[i]}`);
    if (!flags[name]) { o[name] = true; continue; }
    const v = rest[++i];
    if (!v?.trim() || v.startsWith('--')) throw new Usage(`--${name} needs a value`);
    o[name] = v;
  }
  const need = (...names) => { for (const n of names) if (!o[n]) throw new Usage(`--${n} is required`); };
  const each = (n, re) => { for (const v of list(o[n])) if (!re.test(v)) throw new Usage(`--${n}: "${v.slice(0, 60)}" is not valid`); };
  for (const n of ['main', 'dev', 'state-branch']) each(n, NAME_RE);
  if (new Set([o.main, o.dev, o['state-branch']]).size !== 3) throw new Usage('--main, --dev and --state-branch must be three branches');
  if (o.remote.startsWith('-')) throw new Usage('--remote is not valid');
  if (Number.isNaN(Date.parse(o.now))) throw new Usage('--now must be an ISO time');
  o.now = new Date(o.now).toISOString();
  if (cmd === 'run') need('failed', 'base', 'head', 'stack');
  if (cmd === 'recheck') need('emergency', 'fix-base', 'fix-head', 'stack');
  if (cmd === 'reapply') {
    need('emergency');
    if (!o.repo && !rest.includes('--cwd')) throw new Usage('reapply needs --cwd or --repo, the fix worktree: it merges into the branch that is checked out there');
    o.cwd = o.repo || o.cwd;
  }
  if (cmd === 'end') { need('emergency', 'outcome'); if (!['fixed', 'stopped', 'held'].includes(o.outcome)) throw new Usage('--outcome is fixed, stopped or held'); }
  if (cmd === 'guard') { need('repo', 'run-dir'); o.cwd = o.repo; }
  for (const n of ['failed', 'neighbours']) each(n, ID_RE);
  for (const n of ['base', 'head', 'last-good', 'fix-base', 'fix-head']) if (o[n] && !SHA_RE.test(o[n])) throw new Usage(`--${n} must be a commit sha`);
  if (o.emergency && !EM_RE.test(o.emergency)) throw new Usage('--emergency is not an emergency id');
  if (o.stack && !['live', 'local'].includes(o.stack)) throw new Usage('--stack is live or local');
  if (o.stack === 'local' && !o.repo) throw new Usage('--stack local needs --repo, the checkout it runs');
  if (!['status', 'none'].includes(o.gate)) throw new Usage('--gate is status or none');
  for (const n of ['apply-restore', 'start']) if (o[n] && !o['apply-board']) throw new Usage(`--${n} needs --apply-board`);
  o.cwd = path.resolve(o.cwd);
  if (o.repo) o.repo = path.resolve(o.repo);
  return o;
}

/** Rules that need the remote: no gate only without GitHub, and a rehearsal never writes the real board. */
function checkRemote(o, env) {
  const local = G.isLocalRemote(o.cwd, o.remote);
  if (o.gate === 'none' && !local) throw new Usage('--gate none is only for a remote on this machine: main needs security/pr-scan');
  if (local && o['apply-board'] && !env.BOARD_DIR && !env.TEAM_STATE_REMOTE) throw new Usage('the remote is on this machine but the board would be the real one: set TEAM_STATE_REMOTE or BOARD_DIR');
}

const readBefore = (o) => {
  if (!o.before) return null;
  const b = readJson(o.before);
  if (!Array.isArray(b?.failing)) throw new Usage('--before must be a JSON file { "failing": [ids] }');
  return b;
};
const readEvidence = (o) => { if (!o.evidence) return ''; try { return readFileSync(o.evidence, 'utf8'); } catch { throw new Usage('--evidence could not be read'); } };

/** The real processes. Tests pass their own `check`, `select`, `gate` and `start`. */
export function processes(o, log) {
  const node = (args, opts = {}) => spawnSync(process.execPath, [path.join(ROOT, args[0]), ...args.slice(1)], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'], ...opts });
  /** → { result: 'pass' | 'fail' | 'error', failing: [ids] }; every call starts and stops its own stack */
  const runner = (args) => {
    log(`  node ${args.join(' ')}`);
    const r = node(args);
    const id = /(?:logic|ui)-check: run (\S+)/.exec(r.stdout || '')?.[1];
    log(`  exit ${r.status}${id ? ` · run ${id}` : ''}`);
    return { result: r.status === 0 ? 'pass' : r.status === 1 ? 'fail' : 'error', failing: r.status === 1 && id ? checkOutcomes(readJson(path.join(runPath(id), 'results.json'), [])).failing : [] };
  };
  return {
    check(id) {
      const args = SOURCES.find((s) => s.match.test(id))?.[o.stack]?.(id, o.repo);
      if (!args) { log(`  ${id} cannot be run again on the ${o.stack} stack`); return 'error'; }
      return runner(args).result;
    },
    /** The neighbours in one run per checker. A live stack can only run the live suite; the rest is named, not hidden. */
    neighbours({ logic, ui }) {
      if (o.stack === 'live') {
        log('  the checks that need a local stack were not run: repeat with --stack local for them');
        return [runner(['scripts/logic-check/run.mjs', '--live'])];
      }
      const at = ['--mode', 'dev', '--repo', o.repo];
      const every = Object.keys(SUITES).filter((s) => s !== 'live').join(',');
      return [
        ...(logic.length ? [runner(['scripts/logic-check/run.mjs', ...(logic.includes('LC-*') ? ['--suite', every] : ['--only', logic.join(',')]), ...at])] : []),
        ...(ui.length ? [runner(['scripts/ui-check/run.mjs', '--only', ui.join(','), '--vp', 'all', ...at])] : []),
      ];
    },
    select(base, head) {
      const r = node(['scripts/release-select/select.mjs', '--base', base, '--head', head, '--json', ...(o['last-full'] ? ['--last-full', path.resolve(o['last-full'])] : [])],
        { env: { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: G.objectsOf(o.cwd) } });
      const s = JSON.parse(r.stdout);
      log(`  ${s.summary}`);
      return s;
    },
    gate(sha) {
      const r = node(['scripts/security/wait-status.mjs', sha, '--timeout-min', String(GATE_TIMEOUT_MIN), '--every-sec', '20']);
      return { ok: r.status === 0, why: String(r.stdout || '').trim().split('\n').pop() };
    },
    start(ticket) {
      const r = spawnSync('npm', ['run', 'team'], { cwd: ROOT, env: { ...process.env, TEAM_ONLY: ticket }, stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true });
      return r.status === 0;
    },
  };
}

/** dev ← its own files with the restore behind them, then main ← the last good files. → the emergency's restore record */
function restoreStep(c, em, head) {
  const { o, log } = c;
  const lastGood = em.release.lastGood;
  let plan = null;
  const record = (status, why, more = {}) => ({ status, why, commit: null, reapply: null, devMerge: null, relayChanged: plan?.relayChanged ?? false, at: c.clock(), ...more });
  // a throw here must become a failed restore: the emergency is open already, and the owner has to hear about it
  try {
    plan = restorePlan({ stops: em.stopsPlayers, mainHead: c.git.remoteSha(o.main), head, lastGood,
      isAncestor: c.git.isAncestor, files: c.git.range(lastGood, head).files, readFile: (f) => G.readAt(o.cwd, head, f) });
  } catch (e) { return record('failed', e.message.split('\n')[0]); }
  log(`restore: ${plan.action} (${plan.why})${plan.relayChanged ? '; the relay changed with this release' : ''}`);
  if (plan.migrations.length) log(`restore: the database is left as it is (${plan.migrations.join(', ')})`);
  if (plan.action !== 'restore') return record(plan.action === 'skip' ? 'skipped' : 'refused', plan.why);
  const branch = `security-gate/restore-${em.id}`;
  if (!o['apply-restore']) {
    if (o.gate === 'status') log(`would push ${branch} and wait at most ${GATE_TIMEOUT_MIN} min for security/pr-scan`);
    log(`would push a merge of the restore to ${o.remote}/${o.dev} that keeps dev's files`);
    log(`then would push the restore, one commit with the files of ${short(lastGood)} on ${short(head)}, to ${o.remote}/${o.main}`);
    return record('skipped', 'only printed: --apply-restore was not given');
  }
  // dev first, then main: once main is restored, a dev without these merges would lose the released work at the next
  // back-merge. The other way round costs nothing: dev's files stay the same and the restore on it holds auto-promotion.
  let devMerge = null;
  try {
    const commit = G.restoreCommit(o.cwd, { base: em.release.base, head, lastGood, id: em.id });
    if (o.gate === 'status') {
      const p = G.pushFf(o.cwd, o.remote, commit, branch);
      if (!p.ok) return record('failed', p.why);
      const g = c.proc.gate(commit);
      G.deleteBranch(o.cwd, o.remote, branch);
      if (!g.ok) return record('failed', `security/pr-scan: ${g.why}`);
    }
    const reapply = G.reapplyCommit(o.cwd, { restore: commit, base: em.release.base, id: em.id });
    let dev = null;
    for (let n = 0; n < 2 && !dev?.ok; n++) { // once more when dev moved in between
      const devHead = c.git.remoteSha(o.dev);
      const merge = G.keepMerge(o.cwd, { devHead, head, restore: commit, reapply, id: em.id });
      dev = G.pushFf(o.cwd, o.remote, merge, o.dev, devHead);
      if (dev.ok) devMerge = merge;
    }
    if (!dev.ok) return record('failed', `nothing was put back, because dev could not be updated first: ${dev.why}`);
    log(`restore: ${o.dev} is at ${short(devMerge)} and keeps the released work`);
    const p = G.pushFf(o.cwd, o.remote, commit, o.main, head);
    if (!p.ok) return record('failed', `main was not restored: ${p.why}`, { devMerge });
    log(`restore: ${o.main} is at ${short(commit)}, the files of ${short(lastGood)}`);
    return record('done', plan.why, { commit, reapply, devMerge });
  } catch (e) { return record('failed', e.message.split('\n')[0], { devMerge }); }
}

/** One step of the record: written to the store, or only worked out in a dry run. → the new document or { refused } */
const save = (c, mutate, message) => {
  const next = c.o['apply-board'] ? S.write(c.store, mutate, message) : mutate(c.doc);
  if (!next.refused) c.doc = next;
  return next;
};

/** The emergency's ticket. A board that does not answer must not lose the emergency: null, and the owner is told. */
function ticketStep(c, em, evidence) {
  let ticket = null;
  try { ticket = c.board.ticket(em, evidence); } catch (e) { c.log(`the ticket could not be filed: ${e.message.split('\n')[0]}`); }
  return save(c, (d) => S.setTicket(d, ticket), `ticket ${em.id}`).open;
}

/** Print or run the pipeline for this ticket only. */
function startStep(c, em) {
  if (!em.ticket) { c.log(c.o['apply-board'] ? 'no ticket, so no run can be started' : 'would start: TEAM_ONLY=<the new ticket> npm run team'); return; }
  if (!c.o.start) { c.log(`start the fix now: TEAM_ONLY=${em.ticket} npm run team`); return; }
  c.log(`starting the pipeline for ${em.ticket} only`);
  if (!c.proc.start(em.ticket)) c.log(`the run did not end well; start it by hand: TEAM_ONLY=${em.ticket} npm run team`);
}

/** A fix did not work: put the good release back again, then the next attempt, or stop and tell the owner. */
function failedAttempt(c, fixHead, evidence) {
  const { log } = c;
  const now = c.o.now;
  let em = c.doc.open;
  // main has the bad fix now, so the earlier restore is no longer what is live
  if (em.stopsPlayers) {
    const was = em.restore;
    const printedOrDone = restoreStep(c, em, fixHead);
    // only printed: the earlier restore stays on record (the reapply commit is checked from it), marked as undone
    const restore = was?.commit && !c.o['apply-restore'] ? { ...was, undone: true } : printedOrDone;
    em = save(c, (d) => S.setRestore(d, restore), `restore ${restore.status} ${em.id}`).open;
  }
  const next = save(c, (d) => S.nextAttempt(d, now), `next attempt ${em.id}`);
  const stopped = Boolean(next.refused);
  em = stopped ? save(c, (d) => S.close(d, 'stopped', now), `stopped ${em.id}`).history[0] : next.open;
  log(stopped ? `${MAX_ATTEMPTS} fixes failed: stopped, nothing more starts by itself` : `attempt ${em.attempts.length} of ${MAX_ATTEMPTS}`);
  const tell = stopped || em.restore?.status === 'failed';
  if (!c.o['apply-board']) log(`would ${tell ? 'tell the owner now and ' : ''}put ticket ${em.ticket} back in the queue${stopped ? ', waiting for him' : ''}`);
  else {
    if (tell) c.board.tellNow(em, now); // before `again`, so one inbox item carries this text
    if (em.ticket) c.board.again(em, evidence, { fixHead, now, stopped });
    else if (!stopped) em = ticketStep(c, em, evidence);
  }
  if (!stopped) startStep(c, em);
  return { code: tell ? 1 : 0, emergency: em };
}

function runCommand(c) {
  const { o, log } = c;
  const before = readBefore(o), evidence = readEvidence(o);
  const [base, head, lastGood] = [o.base, o.head, o['last-good'] || o.base].map(c.git.commitOf);
  if (!c.git.isAncestor(base, head) || base === head) throw new Usage(`${short(base)}..${short(head)} is not a release: the base must come before the head`);
  log(`release ${short(base)}..${short(head)} · ${o['apply-board'] ? 'writes on' : 'dry run, nothing is written'}`);
  log('confirm: each failed check once more, with a fresh start');
  const conf = confirm({ ids: list(o.failed), rerun: c.proc.check });
  for (const id of conf.flaky) log(`${id}: passed on the retry, so it does not count`);
  for (const id of conf.errors) log(`${id}: could not be run again, so nothing is decided about it`);
  for (const id of conf.confirmed) log(`${id}: failed again`);
  const base0 = { flaky: conf.flaky, errors: conf.errors, confirmed: conf.confirmed };
  let code = conf.errors.length ? 4 : 0;
  if (!conf.confirmed.length) return { code, ...base0 };

  const release = c.git.range(base, head);
  const shas = release.commits.map((x) => x.sha);
  const hits = ownerOnlyHits(release.files.map((f) => f.path)).map((h) => h.id);
  const record = (checks) => {
    const stop = checks.filter((id) => classify(id).stops);
    const order = [...stop, ...checks.filter((id) => !stop.includes(id))];
    return S.newEmergency({ checks: order, family: classify(order[0]).family, stopsPlayers: stop.length > 0,
      release: { base, head, lastGood, commits: release.commits, ownerOnly: hits }, now: o.now });
  };
  const kinds = conf.confirmed.map((id) => ({ id, kind: kind({ id, before, state: c.doc, range: shas }) }));
  const of = (k) => kinds.filter((x) => x.kind === k).map((x) => x.id);
  for (const x of kinds) log(`${x.id}: ${x.kind}`);
  const normal = (ids, why) => {
    for (const id of ids) {
      const em = record([id]);
      if (o['apply-board']) c.board.ticket(em, evidence, { normal: why(id) });
      else log(`would file or comment on an ordinary ticket: ${ticketMeta(em, evidence, { normal: 'no emergency' }).title}`);
    }
  };
  normal(of('normal-ticket'), (id) => (before?.failing.includes(id) ? 'it already failed before this release' : classify(id).why));

  const own = of('fix-release-failed');
  if (own.length) {
    const em = S.ownFixRelease(c.doc, own[0], shas);
    const fixHead = em.attempts.find((a) => a.fixHead && shas.includes(a.fixHead)).fixHead;
    log(`${own.join(', ')}: this release is the fix of ${em.id}, so no second emergency starts`);
    const doc = save(c, (d) => S.reopenFailed(d, em.id, fixHead), `fix failed ${em.id}`);
    if (!doc.refused) return { ...base0, ...failedAttempt(c, fixHead, evidence) };
    log(doc.refused);
    if (c.doc.open?.id !== em.id) normal(own, () => doc.refused);
    code = c.doc.open ? 3 : code;
  }

  const busy = (doc, ids) => {
    log(`emergency ${doc.open.id} is running: no second one starts`);
    normal(ids.filter((id) => !doc.open.checks.includes(id)), () => `emergency ${doc.open.id} is running`);
    return { code: 3, ...base0, emergency: doc.open };
  };
  if (of('busy').length) return busy(c.doc, of('busy'));
  const ids = of('emergency');
  if (!ids.length) return { code, ...base0 };

  let em = record(ids);
  const doc = save(c, (d) => S.open(d, em), `open ${em.id}`);
  if (doc.refused) return busy(S.read(c.store), ids); // another run opened one in between
  log(`emergency ${em.id}: ${em.stopsPlayers ? 'stops players' : 'does not stop players'} (${em.family})`);
  const restore = restoreStep(c, em, head);
  if (!o['apply-board']) {
    em = { ...em, restore };
    log(`would file or reuse the ticket "${ticketMeta(em, evidence).title}"`);
    const tell = restore.status === 'failed' || restore.relayChanged || hits.length;
    if (tell) log(`would tell the owner now: ${ownerMessage(em, o.now)}`);
    startStep(c, em);
    return { code, ...base0, emergency: em };
  }
  em = ticketStep(c, save(c, (d) => S.setRestore(d, restore), `restore ${restore.status} ${em.id}`).open, evidence);
  if (!em.ticket || restore.status === 'failed' || restore.relayChanged || hits.length) { c.board.tellNow(em, o.now); code = 1; }
  startStep(c, em);
  return { code, ...base0, emergency: em };
}

/** After a restore: is the reapply commit that dev already has behind this commit? Without it dev can miss the fix. */
const hasReapply = (c, em, sha) => !em?.restore?.commit
  || c.git.isAncestor(G.reapplyCommit(c.o.cwd, { restore: em.restore.commit, base: em.release.base, id: em.id }), sha);

function recheckCommand(c) {
  const { o, log } = c;
  const before = readBefore(o), evidence = readEvidence(o);
  const em = c.doc.open;
  if (em?.id !== o.emergency) throw new Usage(`${o.emergency} is not the running emergency (${em?.id ?? 'none'})`);
  const [fixBase, fixHead] = [o['fix-base'], o['fix-head']].map(c.git.commitOf);
  if (!c.git.isAncestor(fixBase, fixHead) || fixBase === fixHead) throw new Usage('--fix-base must come before --fix-head');
  log(`recheck ${em.id} on ${short(fixBase)}..${short(fixHead)}`);
  const wrong = !c.git.isAncestor(fixHead, c.git.remoteSha(o.main)) ? `The fix ${short(fixHead)} of ${em.id} is not on main, so it was not checked again.`
    : !hasReapply(c, em, fixHead) ? `The fix ${short(fixHead)} of ${em.id} was squashed or rebased on its way to main: dev may still have the broken lines. Compare main and dev, then end the emergency by hand.` : null;
  if (wrong) {
    log(`${o['apply-board'] ? '' : 'would tell the owner now: '}${wrong}`);
    if (o['apply-board']) c.board.tellText(em, wrong);
    return { code: 1, emergency: em };
  }
  const failed = [], errors = [];
  for (const id of em.checks) { const r = c.proc.check(id); log(`${id}: ${r}`); if (r !== 'pass') (r === 'fail' ? failed : errors).push(id); }
  if (!failed.length && !errors.length) {
    const near = o.neighbours ? list(o.neighbours) : null;
    if (near) log(`neighbours named by hand: ${near.join(', ')}`);
    const sel = near ? { logic: near.filter((id) => id.startsWith('LC-')), ui: near.filter((id) => !id.startsWith('LC-')) } : c.proc.select(fixBase, fixHead);
    for (const r of c.proc.neighbours(sel)) {
      const fresh = r.failing.filter((id) => !before?.failing.includes(id));
      if (r.failing.length > fresh.length) log(`failed before the release too, not counted: ${r.failing.filter((id) => !fresh.includes(id)).join(', ')}`);
      failed.push(...fresh);
      if (r.result === 'error' || (r.result === 'fail' && !r.failing.length)) errors.push('neighbours');
    }
  }
  if (!failed.length && errors.length) { log(`could not be run: ${errors.join(', ')}. Nothing was decided`); return { code: 4, emergency: em }; }
  if (failed.length) {
    log(`red: ${failed.join(', ')}`);
    const doc = save(c, (d) => S.attemptResult(d, { fixHead, result: 'failed' }), `attempt failed ${em.id}`);
    if (doc.refused) { log(doc.refused); return { code: 3, emergency: em }; }
    return failedAttempt(c, fixHead, evidence);
  }
  log('green: the failed check and its neighbours pass');
  const green = (d) => { const a = S.attemptResult(d, { fixHead, result: 'green' }); return a.refused ? a : S.close(a, 'fixed', o.now); };
  const doc = save(c, green, `fixed ${em.id}`);
  if (doc.refused) { log(doc.refused); return { code: 3, emergency: em }; }
  return { code: 0, emergency: finish(c, doc.history[0]) };
}

/** The emergency is over: the ticket and the one run record. */
function finish(c, em) {
  const { o, log } = c;
  const text = ownerMessage(em, o.now);
  if (o['apply-board']) {
    if (em.ticket) { c.board.comment(em.ticket, text); if (em.outcome === 'fixed') c.board.done(em.ticket); }
    c.board.tellEnd(em, o.now);
  } else log(`would ${em.outcome === 'fixed' ? 'close' : 'comment on'} ticket ${em.ticket} and record it`);
  log(text);
  return em;
}

/** Ends an emergency nobody can end with a recheck. It opens no inbox item, and a second time does nothing. */
function endCommand(c) {
  const { o, log } = c;
  const old = c.doc.history.find((e) => e.id === o.emergency);
  if (old) { log(`${old.id} already ended ${old.outcome}`); return { code: 0, emergency: old }; }
  if (c.doc.open?.id !== o.emergency) throw new Usage(`${o.emergency} is not the running emergency (${c.doc.open?.id ?? 'none'})`);
  const doc = save(c, (d) => (d.open?.id === o.emergency ? S.close(d, o.outcome, o.now) : { refused: `${o.emergency} is not running any more` }), `ended by hand ${o.emergency}`);
  if (doc.refused) { log(doc.refused); return { code: 0 }; }
  return { code: 0, emergency: finish(c, doc.history[0]) };
}

function reapplyCommand(c) {
  const em = c.doc.open;
  if (em?.id !== c.o.emergency) throw new Usage(`${c.o.emergency} is not the running emergency (${em?.id ?? 'none'})`);
  if (!em.restore?.commit) throw new Usage('nothing was put back in this emergency, so there is no release to reapply');
  const sha = G.applyReapply(c.o.cwd, { restore: em.restore.commit, base: em.release.base, id: em.id });
  c.log(`reapply: ${short(sha)} puts the release back; commit the fix on top of it and keep that commit (no rebase, no squash)`);
  return { code: 0, reapply: sha };
}

/** For the unmerged PR a refused fix becomes (ship skill). */
const PR_BODY = 'Merge this PR with a merge commit. Do not squash or rebase it: dev already holds this exact reapply commit, and with a rewritten one git can keep the broken lines on dev without a conflict.';

/** May ship push this worktree's HEAD to main? What counts is what the push would bring to the remote's main as it is now. */
function guardCommand(c) {
  const { o } = c;
  const file = (n) => readJson(path.join(path.resolve(o['run-dir']), n));
  const mainHead = c.git.remoteSha(o.main);
  const from = G.mergeBase(o.cwd, mainHead, 'HEAD');
  const { commits, files } = c.git.range(from, 'HEAD');
  const { recovery, em } = recoveryOf({ card: file('card.json'), state: c.doc, subjects: commits.map((x) => x.subject) });
  const r = mayPushMain({ recovery, em, onMain: from === mainHead, reapplied: recovery !== true || hasReapply(c, em, 'HEAD'), hits: ownerOnlyHits(files.map((f) => f.path)), review: file('state.json')?.ownerGate, patchId: commitPatchId(o.cwd, 'HEAD') });
  c.say(JSON.stringify({ push: r.push, recovery, why: r.why, ...(r.push || recovery === false ? {} : { prBody: PR_BODY }) }));
  return { code: r.push ? 0 : 1 };
}

/** The CLI. `deps`: { proc, board, log, err, env } for the tests. → the exit code */
export function main(argv, deps = {}) {
  const err = deps.err ?? console.error;
  let o;
  try { o = parseArgs(argv); } catch (e) { err(`release-recovery: ${e.message}`); return 2; }
  if (o.cmd === 'guard') o.json = false; // it prints one JSON line of its own
  const say = deps.log ?? (o.json ? console.error : console.log);
  const log = (m) => say(`release-recovery: ${m}`);
  try {
    checkRemote(o, deps.env ?? process.env);
    const { cwd, remote } = o;
    const git = { commitOf: (s) => { try { return G.commitOf(cwd, s); } catch { throw new Usage(`${s} is not a commit in ${cwd}`); } }, range: (a, b) => G.range(cwd, a, b), isAncestor: (a, b) => G.isAncestor(cwd, a, b), remoteSha: (b) => G.remoteSha(cwd, remote, b) };
    const store = storeGit({ cwd, remote, branch: o['state-branch'], token: process.env.CHECKS_STATE_TOKEN || null });
    if (o.cmd !== 'status') git.remoteSha(o.main); // the release and the fix are on it: fetch before their shas are read
    // Real time for how long players waited; --now (tests, a replay) fixes both.
    const clock = () => (argv.includes('--now') ? o.now : new Date().toISOString());
    const c = { o, log, say, git, store, clock, doc: S.read(store), proc: { ...processes(o, log), ...deps.proc } };
    if (o.cmd === 'status') {
      if (o.json) console.log(JSON.stringify(c.doc.open));
      else log(c.doc.open ? `emergency ${c.doc.open.id} is running since ${c.doc.open.startedAt} (${c.doc.open.checks.join(', ')}, attempt ${c.doc.open.attempts.length} of ${MAX_ATTEMPTS})` : 'no emergency is running');
      return c.doc.open ? 3 : 0;
    }
    const dir = o['apply-board'] ? mkdtempSync(path.join(os.tmpdir(), 'release-recovery-')) : null;
    try {
      if (dir) c.board = deps.board ?? boardSide({ dir, log, isShipped: (sha) => { try { return git.isAncestor(sha, git.remoteSha(o.main)); } catch { return false; } } });
      const r = { run: runCommand, recheck: recheckCommand, reapply: reapplyCommand, guard: guardCommand, end: endCommand }[o.cmd](c);
      if (o.json) console.log(JSON.stringify(r, null, 2));
      return r.code;
    } finally { if (dir) rmSync(dir, { recursive: true, force: true }); }
  } catch (e) {
    err(`release-recovery: ${o.cmd === 'guard' ? 'do not push main, this could not be checked: ' : ''}${String(e.message).split('\n')[0]}`);
    return e instanceof Usage ? 2 : 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
