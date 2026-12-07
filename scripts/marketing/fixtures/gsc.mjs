// Test fixtures: Search Console rows.
const U = 'https://swishquest.com';

/** date × page rows: `days` days ending 2026-12-05, `perDay(page, dayIndexFromEnd)` → [clicks, impressions, position]. */
export function datePageRows(days, pages, perDay) {
  const rows = [];
  const end = Date.parse('2026-12-05T00:00:00Z');
  for (let k = 0; k < days; k++) {
    const date = new Date(end - k * 86_400_000).toISOString().slice(0, 10);
    for (const p of pages) {
      const [clicks, impressions, position] = perDay(p, k);
      if (impressions) rows.push({ keys: [date, `${U}${p}`], clicks, impressions, ctr: impressions ? clicks / impressions : 0, position });
    }
  }
  return rows;
}
