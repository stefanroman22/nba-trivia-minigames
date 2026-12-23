// Which version of the relay runs, from its /health answer (multiplayer_server/src/deployedCommit.js), against the
// multiplayer_server/ of a checkout (the live probes: main).
import { spawnSync } from 'node:child_process';

/**
 * @param {unknown} health  /health's JSON (anything else: not reported)
 * @param {string} repo     the checkout to compare with
 * @returns {{ label: string, state: 'unreported'|'current'|'behind'|'unknown' }} label: the short commit. behind: its
 *   multiplayer_server/ differs from HEAD's; unknown: a commit the checkout does not have.
 */
export function relayVersion(health, repo) {
  const commit = health?.commit;
  // it comes from the network and goes to git: only a commit id gets through
  if (typeof commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(commit)) return { label: 'not reported', state: 'unreported' };
  const { status } = spawnSync('git', ['diff', '--quiet', commit, 'HEAD', '--', 'multiplayer_server'], { cwd: repo, windowsHide: true });
  return { label: commit.slice(0, 7), state: status === 0 ? 'current' : status === 1 ? 'behind' : 'unknown' };
}
