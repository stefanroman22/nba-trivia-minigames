/** Letters in the name's longest unbreakable part (it may wrap at spaces and after hyphens), for .ng-cell-name's font size (NbaGrid.css). */
export const longestPart = (name: string) => Math.max(...(name.match(/[^\s-]+-?/g) ?? [name]).map((w) => w.length));

// How wide a name is once it wraps to at most two lines, so CSS can size it to its box (Rule 4.11: never cut,
// never broken inside a word): `font-size: min(13px, 100cqi / var(--em))`.

/** A letter's width in em, Chakra Petch bold (measured). */
const letterEm = (c: string) =>
  /[mMW]/.test(c) ? 0.87 : c === "w" ? 0.74 : /[ilIj.,'’í]/.test(c) ? 0.29 : /[rtf\s-]/.test(c) ? 0.42 : c !== c.toLowerCase() ? 0.68 : 0.59;
const widthEm = (s: string) => [...s].reduce((sum, c) => sum + letterEm(c), 0);

/** The name's widest unbreakable part: its width in em (at least 1) and its number of letters. */
export function widestPart(name: string): { em: number; letters: number } {
  const parts = (name.match(/[^\s-]+-?/g) ?? [name]).map((w) => ({ em: Math.max(1, Math.ceil(widthEm(w) * 100) / 100), letters: w.length }));
  return parts.reduce((a, b) => (b.em > a.em ? b : a));
}

/** The widest line, in em, of the best break into at most two lines (at a space or after a hyphen). */
export function twoLineEm(name: string): number {
  let best = widthEm(name);
  for (let i = 1; i < name.length; i++) {
    if (name[i] !== " " && name[i - 1] !== "-") continue;
    best = Math.min(best, Math.max(widthEm(name.slice(0, i)), widthEm(name.slice(i).trim())));
  }
  return Math.ceil(best * 10) / 10;
}
