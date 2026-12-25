/** Letters in the name's longest unbreakable part (it may wrap at spaces and after hyphens), for .ng-cell-name's font size (NbaGrid.css). */
export const longestPart = (name: string) => Math.max(...(name.match(/[^\s-]+-?/g) ?? [name]).map((w) => w.length));
