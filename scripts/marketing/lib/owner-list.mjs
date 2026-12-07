// docs/marketing/owner-decisions.md: the one list of what the marketing team needs from the owner, rewritten by every
// run from docs/marketing/decisions.json, the tickets and the run's missing sources. Generated, so the owner answers in
// decisions.json (status approved / declined, answeredOn, note) or tells a session "approve D5"; this file follows.
// Public: no numbers, no queries.

const SETUP = {
  gsc: 'Search Console data: the `GOOGLE_SEO_CLIENT_ID`, `GOOGLE_SEO_CLIENT_SECRET`, `GOOGLE_SEO_REFRESH_TOKEN` secrets the SEO run already uses (docs/seo/README.md → Owner setup). Free.',
  product: 'Product data: a read-only database role and its URL as the GitHub secret `MARKETING_DATABASE_URL` (docs/marketing/README.md → Owner setup). Without it the run falls back to `DATABASE_URL` when that secret exists. Free.',
  board: 'Filing tickets: the board (the branch team-state) could not be read; the workflow needs `contents: write` (docs/team/BOARD.md). Free.',
  agents: 'The agents: the `CLAUDE_CODE_OAUTH_TOKEN` secret (already used by the SEO and check runs). Uses the Max subscription; no API key.',
};

/** → markdown. `tickets`: parsed tickets; `missing`: source keys that were missing this run (SETUP keys). */
export function ownerList({ decisions, tickets, missing = [], runId, date }) {
  const waiting = (id) => tickets.filter((t) => t.decisions.includes(id)).map((t) => t.id);
  const ds = decisions.decisions;
  const open = ds.filter((d) => d.status === 'open');
  const answered = ds.filter((d) => d.status !== 'open');
  const L = [
    '# Marketing: what the owner decides',
    '',
    `Rewritten by the marketing run (\`${runId}\`, ${date}); do not edit here. Answer in \`docs/marketing/decisions.json\``,
    '(`status`: `approved` or `declined`, `answeredOn`, an optional `note`) or tell a Claude session "approve D5" / "decline D5".',
    'A ticket that names an open decision is never filed; it is filed the first week after every decision it names is approved.',
    '',
    '## Open decisions',
    '',
  ];
  if (!open.length) L.push('- none', '');
  for (const d of open) {
    L.push(`### ${d.id}. ${d.question}`, '');
    if (d.why) L.push(`- Why it matters: ${d.why}`);
    L.push(`- Cost: ${d.cost || 'none'}`);
    const w = waiting(d.id);
    L.push(`- Waiting on it: ${w.length ? w.map((x) => `\`${x}\``).join(', ') : 'no ticket yet'}`);
    if (d.proposedOn) L.push(`- Proposed: ${d.proposedOn}${d.proposedBy ? ` by ${d.proposedBy}` : ''}`);
    L.push('');
  }
  const setup = missing.filter((k) => SETUP[k]);
  L.push('## Setup the run is missing', '');
  L.push(...(setup.length ? setup.map((k) => `- ${SETUP[k]}`) : ['- none: every source answered this run']), '');
  L.push('## Answered', '');
  L.push(...(answered.length ? answered.map((d) => `- ${d.id} ${d.status} ${d.answeredOn ?? ''}: ${d.question}${d.note ? ` (${d.note})` : ''}`) : ['- none yet']), '');
  return L.join('\n');
}
