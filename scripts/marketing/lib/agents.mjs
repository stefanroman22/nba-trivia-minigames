// The four marketing agents through `claude -p`, as the SEO run starts its agent (scripts/seo/run.mjs runClaude): the
// prompt on stdin, the process tree killed after the role's timeout, an env without any secret. The agent's own file
// (.claude/agents/<name>.md) carries the role; the prompt names only this run's files. Claude Code builds that know
// `--agent` / `--effort` get them; an older build (the workflow pins one) gets `--model` and a prompt that points at the
// agent file instead.
import { spawn, spawnSync } from 'node:child_process';
import { agentEnv as seoAgentEnv } from '../../seo/run.mjs';

const WIN = process.platform === 'win32';
const MODEL_RE = /^[\w.[\]-]+$/;
/** Secrets the marketing run holds that the SEO run does not: the database URLs and Django's key. */
export const EXTRA_SECRET_ENV = ['DATABASE_URL', 'MARKETING_DATABASE_URL', 'DJANGO_SECRET_KEY', 'GITHUB_TOKEN', 'GH_TOKEN'];

/** The agents' env: no secret at all (the SEO list, every GOOGLE_SEO_*, the database and Django keys). */
export function agentEnv(env) {
  const out = seoAgentEnv(env);
  for (const k of Object.keys(out)) if (EXTRA_SECRET_ENV.includes(k.toUpperCase())) delete out[k];
  return out;
}

/** `claude --help` text → { agent, effort } support. */
export const claudeFeatures = (help) => ({ agent: /--agent\b/.test(help ?? ''), effort: /--effort\b/.test(help ?? '') });

/** The argv of one agent run. */
export function claudeArgs({ agent, model, effort, features }) {
  if (!MODEL_RE.test(model)) throw new Error(`bad model name: ${model}`);
  const args = ['--dangerously-skip-permissions', '--model', model];
  if (features.agent) args.push('--agent', agent);
  if (features.effort && effort) args.push('--effort', effort);
  args.push('-p');
  return args;
}

/** What each role is asked, given this run's files. Short: the agent file holds the job and its limits. */
export function rolePrompt(role, { agent, runDir, features, runId, measureIds = [], verifyIds = [], reasons = [] }) {
  const pre = features.agent ? '' : `You are the ${agent} agent: read .claude/agents/${agent}.md first and follow it.\n`;
  const why = reasons.length ? `Why you run this week: ${reasons.join('; ')}.` : '';
  const common = `Run ${runId}. Run dir: ${runDir}. The private digest: ${runDir}/digest.md.`;
  const body = {
    analyst: `${common} ${why}${verifyIds.length ? ` Verify the tracking of: ${verifyIds.join(', ')}.` : ''} Write ${runDir}/analysis.md${verifyIds.length ? ` and ${runDir}/verify.json` : ''}.`,
    lead: `${common} ${why}${measureIds.length ? ` Measure: ${measureIds.join(', ')}.` : ''} Write ${runDir}/plan.json (and any ticket or evidence file it needs). Validate with \`node scripts/marketing/file-tickets.mjs --validate-only --run-dir ${runDir}\`.`,
    ads: `${common} ${why} Update docs/marketing/ads-readiness.md.`,
    strategist: `${common} ${why} Rewrite docs/marketing/strategy.md and write ${runDir}/strategy-proposals.json if you propose owner decisions.`,
  }[role];
  return `${pre}${body}\nReply with at most 10 lines.`;
}

/** claude -p for one role → { status: 'done'|'timeout'|'missing', code? }. */
export function runClaude({ args, prompt, timeoutSec, env, cwd, log, toLog }) {
  return new Promise((resolveP) => {
    log(`> claude ${args.filter((a) => a !== '--dangerously-skip-permissions').join(' ')}, watchdog ${timeoutSec} s`);
    const child = WIN
      ? spawn(`claude ${args.join(' ')}`, { cwd, env, shell: true, windowsHide: true })
      : spawn('claude', args, { cwd, env, detached: true });
    child.stdout.on('data', (b) => toLog(String(b)));
    child.stderr.on('data', (b) => toLog(String(b)));
    child.stdin.end(prompt);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        else process.kill(-child.pid, 'SIGKILL');
      } catch { /* already gone */ }
    }, timeoutSec * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) { log(`  timed out (process tree killed after ${timeoutSec} s)`); resolveP({ status: 'timeout' }); }
      else { log(`  claude exit ${code}`); resolveP({ status: 'done', code }); }
    });
    child.on('error', (e) => { clearTimeout(timer); log(`  claude failed to start: ${e.message}`); resolveP({ status: 'missing' }); });
  });
}

/** Is claude installed, and what does it support? → null | { agent, effort } */
export function detectClaude() {
  const r = spawnSync('claude', ['--help'], { shell: WIN, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  if (r.status !== 0) return null;
  return claudeFeatures(`${r.stdout}${r.stderr}`);
}

/** A run's outcome as the report shows it. */
export const outcome = (r, timeoutSec) => (r?.status === 'done' && r.code === 0 ? 'ran' : r?.status === 'timeout' ? `timed out after ${timeoutSec} s` : r?.status === 'missing' ? 'claude not available' : `failed (exit ${r?.code})`);
