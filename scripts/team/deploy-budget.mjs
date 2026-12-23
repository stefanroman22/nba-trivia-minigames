#!/usr/bin/env node
// Before a release: are there Vercel deployments left? A release needs one in each project (nba-minigames, backend);
// once the day's deployments are used up Vercel refuses them, and main would move without going live, or go half live.
// dev-ci.yml (before the promotion PR, and again before the push) and auto-promote.yml run this. It exits 1 with one
// ::error:: line, also in the job summary, when lib/deploy-budget.mjs says stop or GitHub could not be read.
// DEPLOY_BUDGET_OVERRIDE=true turns a stop into a warning (dev-ci.yml's input ignore_deploy_limit, manual runs only).
//   GH_TOKEN=… GITHUB_REPOSITORY=owner/repo node scripts/team/deploy-budget.mjs --sha <commit or branch> [--sha …]
import { appendFileSync } from 'node:fs';
import { verdict } from './lib/deploy-budget.mjs';

// these switch deployments off in every commit they get (scripts/check-core/lib/state-store.mjs), hundreds a day
const STATE_BRANCH = /^refs\/heads\/(team|checks|security)-state$/;
const MAX_UNREADABLE = 3; // pushed commits whose statuses may stay unread: each counts as two deployments (lib verdict)
const REPO = `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}`;

/** GET with two retries on a network error or a 5xx. */
async function get(url, tries = 3) {
  let error;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 2000 * i));
    try {
      const res = await fetch(url, { headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
      if (res.ok) return { body: await res.json(), next: /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '')?.[1] };
      error = new Error(`GitHub answered ${res.status} for ${new URL(url).pathname}`);
      if (res.status < 500) break;
    } catch (e) { error = e; }
  }
  throw error;
}
const statuses = async (ref) => (await get(`${REPO}/commits/${encodeURIComponent(ref)}/statuses?per_page=100`)).body;

async function check(refs) {
  try {
    const shas = new Set();
    for (let url = `${REPO}/activity?time_period=day&per_page=100`; url;) {
      const { body, next } = await get(url);
      for (const a of body) if (a.activity_type !== 'branch_deletion' && !STATE_BRANCH.test(a.ref)) shas.add(a.after);
      url = next;
    }
    const pushed = [];
    let unreadable = 0;
    for (const sha of shas) {
      try { pushed.push(...await statuses(sha)); } catch (e) {
        if (++unreadable > MAX_UNREADABLE) throw e;
        console.log(`::warning::deploy-budget: ${sha.slice(0, 7)} counted as 2 deployments (${e.message})`);
      }
    }
    const release = {};
    for (const ref of refs) release[ref] = await statuses(ref);
    return verdict({ pushed, release, unreadable });
  } catch (e) {
    return { ok: false, message: `Release stopped: could not check how many Vercel deployments are left (${e.message}). Nothing was pushed to main; run it again.` };
  }
}

const argv = process.argv.slice(2);
const refs = argv.filter((_, i) => i % 2);
if (!refs.length || argv.length % 2 || argv.some((a, i) => i % 2 === 0 && a !== '--sha')) {
  console.error('usage: deploy-budget.mjs --sha <commit or branch> [--sha …]');
  process.exitCode = 2;
} else {
  const v = await check(refs);
  const override = !v.ok && process.env.DEPLOY_BUDGET_OVERRIDE === 'true';
  const text = override ? `Overridden by hand, the release goes on. The check said: ${v.message}` : v.message;
  console.log(`${v.ok ? 'deploy-budget: ' : override ? '::warning::' : '::error::'}${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Vercel deployments\n${text}\n`);
  process.exitCode = v.ok || override ? 0 : 1;
}
