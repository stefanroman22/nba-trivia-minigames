// What the SEO agent already knows, for the marketing digest: its ledger on checks-state (seo/ledger.json, read-only)
// and its owner-action list (docs/seo/owner-actions.md). Counts only; the SEO agent stays the owner of indexing and
// on-page work, the marketing team never files SEO cards of the kinds it files (Source `seo-check …`).
import { coverageCounts } from '../../seo/run.mjs';

/** ledger + owner-actions.md text → { urls, indexed, notIndexed, auditFailing, lastRunAt, lastRunStatus, ownerActionsDoNow } */
export function seoSummary(ledger, ownerActionsText = '') {
  if (!ledger) return null;
  const urls = Object.values(ledger.urls ?? {});
  const last = (ledger.history ?? []).at(-1) ?? null;
  return {
    urls: urls.filter((e) => e.audit && !e.expectNoindex).length,
    ...coverageCounts({ urls: ledger.urls ?? {} }),
    auditFailing: urls.filter((e) => (e.audit?.fail ?? []).length).length,
    lastRunAt: last?.at ?? null,
    lastRunStatus: last?.status ?? null,
    ownerActionsDoNow: doNowCount(ownerActionsText),
  };
}

/** The number of owner actions under "## Do now" in docs/seo/owner-actions.md (ids OA-<runId>-<n>; "- none" is 0). */
export function doNowCount(text) {
  const block = String(text ?? '').split(/^## /m).find((b) => /^Do now\b/.test(b));
  if (!block) return 0;
  const ids = new Set(block.match(/\bOA-[\w-]*-\d+\b/g) ?? []);
  return ids.size || block.split('\n').filter((l) => /^- \[ \]/.test(l)).length;
}
