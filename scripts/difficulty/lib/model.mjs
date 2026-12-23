// The maths behind the assign-difficulty skill, pure (no files, no network):
//   firstSet   which questions to ask the owner first, and how many are the minimum
//   nextSet    which ones to ask after that: where the labels so far leave the most doubt
//   doubt      how settled the labels are (leave-one-out agreement, share of questions still in doubt)
//   audit      wrong patterns in levels that already exist
// An item is { id, features: { name: number | string | boolean }, level? }; picks are { id: "easy"|"medium"|"hard" }.
// `axes` are the feature names that may decide the level, most important first. The forest here only finds doubt
// and disagreement: the rule players get is written by the agent, in words and code a person can read.

export const LEVELS = ["easy", "medium", "hard"];
const BINS = 5;
const PER_VALUE = 3; // picks wanted on every value (or range) of every axis
const PAIR_SHARE = 0.02; // a combination of the two main axes needs a pick when it holds this share of the questions
const RARE = 0.02; // a category below this share is not asked for on its own
const TREES = 150;
const DOUBTFUL = 0.75; // a question is in doubt when no level gets this share of the forest

/** Seeded random numbers: the same questions give the same set. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isNumeric = (items, axis) => items.every((i) => typeof i.features[axis] === "number");

export function checkAxes(items, axes) {
  if (!axes.length) throw new Error("name at least one axis");
  for (const a of axes) {
    const missing = items.filter((i) => i.features[a] == null).length;
    if (missing) throw new Error(`axis "${a}" is missing on ${missing} of ${items.length} questions`);
  }
}

/** Per axis: item -> the label of its range or category. */
function binner(items, axes) {
  const of = {};
  for (const a of axes) {
    const values = items.map((i) => i.features[a]);
    const distinct = [...new Set(values)];
    if (isNumeric(items, a) && distinct.length > BINS) {
      const sorted = [...values].sort((x, y) => x - y);
      const cuts = [...new Set(Array.from({ length: BINS - 1 }, (_, k) => sorted[Math.floor(((k + 1) * sorted.length) / BINS)]))];
      const top = sorted[sorted.length - 1];
      const edges = [sorted[0], ...cuts.filter((c) => c > sorted[0])];
      of[a] = (i) => {
        let k = edges.length - 1;
        while (k > 0 && i.features[a] < edges[k]) k--;
        return `${edges[k]} to ${k + 1 < edges.length ? `under ${edges[k + 1]}` : top}`;
      };
    } else {
      const count = new Map();
      for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
      of[a] = (i) => (count.get(i.features[a]) >= RARE * items.length ? String(i.features[a]) : "other (rare)");
    }
  }
  return of;
}

/**
 * The first set. `minimum`: how many it takes for every value of every axis to be seen PER_VALUE times and every
 * common combination of the two main axes once. `ids` goes on past the minimum (up to `max`), each next question
 * the one that adds the most, so labeling more keeps helping and stopping early loses the least.
 */
export function firstSet(items, axes, { max = 150, seed = 1 } = {}) {
  checkAxes(items, axes);
  const rand = rng(seed);
  const bins = binner(items, axes);
  const share = new Map();
  const cellsOf = new Map();
  for (const i of items) {
    const cells = axes.map((a) => `${a}=${bins[a](i)}`);
    if (axes.length > 1) cells.push(`${cells[0]} & ${cells[1]}`);
    cellsOf.set(i.id, cells);
    for (const c of cells) share.set(c, (share.get(c) ?? 0) + 1 / items.length);
  }
  const have = new Map([...share.keys()].map((c) => [c, 0]));
  const isPair = (c) => c.includes(" & ");
  const count = (c) => Math.round(share.get(c) * items.length);
  const need = (c) => (isPair(c) ? (share.get(c) >= PAIR_SHARE ? 1 : 0) : Math.min(PER_VALUE, count(c)));
  const left = items.map((i) => ({ id: i.id, tie: rand() }));
  const ids = [];
  let minimum = 0;
  while (ids.length < Math.min(max, items.length)) {
    const met = [...need_(have, need)].length === 0;
    if (met && !minimum) minimum = ids.length;
    let best = -1;
    let bestScore = -1;
    for (let k = 0; k < left.length; k++) {
      let score = left[k].tie * 1e-3;
      for (const c of cellsOf.get(left[k].id)) {
        const n = have.get(c);
        if (n < need(c)) score += 10 / (1 + n);
        else score += share.get(c) / (1 + n) ** 2;
      }
      if (score > bestScore) [best, bestScore] = [k, score];
    }
    const [taken] = left.splice(best, 1);
    ids.push(taken.id);
    for (const c of cellsOf.get(taken.id)) have.set(c, have.get(c) + 1);
  }
  return { minimum: minimum || ids.length, ids };
}
function* need_(have, need) {
  for (const [c, n] of have) if (n < need(c)) yield c;
}

/* ---- the forest: random trees over the labeled questions ---- */
function grow(rows, axes, numeric, rand, depth = 0) {
  const p = LEVELS.map((_, l) => rows.filter((r) => r.y === l).length / rows.length);
  if (depth > 7 || p.some((x) => x === 1)) return { p };
  const spread = (rs) => {
    const m = rs.reduce((s, r) => s + r.y, 0) / rs.length;
    return rs.reduce((s, r) => s + (r.y - m) ** 2, 0);
  };
  const tried = axes.filter(() => rand() < 0.75);
  let best = null;
  for (const a of tried.length ? tried : axes) {
    const values = [...new Set(rows.map((r) => r.f[a]))];
    if (values.length < 2) continue;
    if (numeric[a]) values.sort((x, y) => x - y);
    for (let k = numeric[a] ? 1 : 0; k < values.length; k++) {
      // The cut falls anywhere between the two labeled values: where nobody labeled, the trees disagree.
      const cut = numeric[a] ? values[k - 1] + (values[k] - values[k - 1]) * (0.02 + 0.96 * rand()) : values[k];
      const goes = numeric[a] ? (f) => f[a] < cut : (f) => f[a] === cut;
      const yes = rows.filter((r) => goes(r.f));
      const no = rows.filter((r) => !goes(r.f));
      if (!yes.length || !no.length) continue;
      const cost = spread(yes) + spread(no) + 1e-6 * rand();
      if (!best || cost < best.cost) best = { cost, goes, yes, no };
    }
  }
  if (!best) return { p };
  return { goes: best.goes, yes: grow(best.yes, axes, numeric, rand, depth + 1), no: grow(best.no, axes, numeric, rand, depth + 1) };
}

/** features -> [p(easy), p(medium), p(hard)], learned from the picks. */
export function fit(items, picks, axes, { trees = TREES, seed = 1 } = {}) {
  const rand = rng(seed);
  const numeric = Object.fromEntries(axes.map((a) => [a, isNumeric(items, a)]));
  const rows = items.filter((i) => picks[i.id]).map((i) => ({ f: i.features, y: LEVELS.indexOf(picks[i.id]) }));
  if (!rows.length) throw new Error("none of the picks is a question of this game");
  // Every tree sees every pick: the trees differ only in where they cut between two picks, and that is the doubt.
  const forest = Array.from({ length: trees }, () => grow(rows, axes, numeric, rand));
  const leaf = (tree, features) => {
    let node = tree;
    while (node.goes) node = node.goes(features) ? node.yes : node.no;
    return node.p;
  };
  const predict = (features) => {
    const p = [0, 0, 0];
    for (const tree of forest) leaf(tree, features).forEach((x, l) => (p[l] += x / forest.length));
    return p;
  };
  /** Each tree's own answer (0, 1, 2) for these features. */
  predict.votes = (features) => forest.map((tree) => leaf(tree, features).reduce((b, x, l, p) => (x > p[b] ? l : b), 0));
  return predict;
}
const top = (p) => LEVELS[p.indexOf(Math.max(...p))];

/** Agreement: each pick predicted from the others. `odd` are the picks the others point away from. */
export function doubt(items, picks, axes) {
  checkAxes(items, axes);
  const labeled = items.filter((i) => picks[i.id]);
  const odd = [];
  for (const i of labeled) {
    if (labeled.length < 2) break;
    const rest = { ...picks };
    delete rest[i.id];
    const p = fit(items, rest, axes, { trees: 60 })(i.features);
    if (top(p) !== picks[i.id]) odd.push({ id: i.id, picked: picks[i.id], others: top(p), sure: Math.max(...p) });
  }
  const predict = fit(items, picks, axes);
  const all = items.map((i) => ({ item: i, p: predict(i.features) }));
  const inDoubt = all.filter((x) => Math.max(...x.p) < DOUBTFUL);
  return { labeled: labeled.length, agreement: labeled.length ? 1 - odd.length / labeled.length : 0, odd: odd.sort((a, b) => b.sure - a.sure), inDoubt: inDoubt.length / items.length, all };
}

/**
 * The set after some picks. Every tree is one rule that fits all picks so far; a question is worth asking when the
 * owner's answer rules out trees that disagree about many other questions. Each next question is the one that
 * leaves the least disagreement over the whole game, given the ones before it. `minimum` ends where one more
 * answer would settle less than `worth` of the questions (at most `cap`); `ids` goes on past it.
 * `before` and `after` are the shares still open without the set and after its minimum.
 */
export function nextSet(items, picks, axes, { cap = 20, max = 40, worth = 0.004, seed = 1 } = {}) {
  checkAxes(items, axes);
  const predict = fit(items, picks, axes, { trees: 90, seed });
  // Questions with the same values are one row, weighted by how many there are.
  const kinds = new Map();
  for (const i of items) {
    const key = JSON.stringify(axes.map((a) => i.features[a]));
    if (!kinds.has(key)) kinds.set(key, { votes: predict.votes(i.features), weight: 0, ids: [] });
    const k = kinds.get(key);
    k.weight += 1 / items.length;
    if (!picks[i.id]) k.ids.push(i.id);
  }
  // Only rows the trees disagree on can teach anything or need settling.
  const open = [...kinds.values()].filter((k) => k.votes.some((v) => v !== k.votes[0]));
  const T = open[0]?.votes.length ?? 1;
  const openShare = (groups) => {
    let sum = 0;
    for (const g of groups) {
      for (const k of open) {
        const n = [0, 0, 0];
        for (const t of g) n[k.votes[t]]++;
        sum += (k.weight * (g.length - Math.max(...n))) / T;
      }
    }
    return sum;
  };
  const split = (groups, k) => groups.flatMap((g) => [0, 1, 2].map((v) => g.filter((t) => k.votes[t] === v)).filter((x) => x.length));
  const rand = rng(seed);
  let groups = [Array.from({ length: T }, (_, t) => t)];
  const before = openShare(groups);
  let now = before;
  let after = before;
  let minimum = 0;
  let counting = true;
  const ids = [];
  let candidates = open.filter((k) => k.ids.length);
  while (ids.length < max && candidates.length && now > 1e-9) {
    let best = null;
    const tried = candidates.length > 120 ? candidates.map((k) => [rand(), k]).sort((x, y) => x[0] - y[0]).slice(0, 120).map((x) => x[1]) : candidates;
    for (const k of tried) {
      const left = openShare(split(groups, k));
      if (!best || left < best.left) best = { k, left };
    }
    if (now - best.left < 1e-9) break;
    if (counting && now - best.left >= worth && minimum < cap) {
      minimum++;
      after = best.left;
    } else counting = false;
    groups = split(groups, best.k);
    now = best.left;
    ids.push(best.k.ids[Math.floor(rand() * best.k.ids.length)]);
    candidates = candidates.filter((k) => k !== best.k);
  }
  return { minimum, ids, before, after };
}

/**
 * Wrong patterns in levels that exist. Items carry `level`; `perGame` questions are dealt a game.
 * `verdict` is a hint for the agent, not a decision.
 */
export function audit(items, picks, axes, { perGame = 1 } = {}) {
  checkAxes(items, axes);
  const unlabeled = items.filter((i) => !LEVELS.includes(i.level)).length;
  const counts = Object.fromEntries(LEVELS.map((l) => [l, items.filter((i) => i.level === l).length]));
  const size = LEVELS.map((l) => ({ level: l, count: counts[l], share: counts[l] / items.length, games: Math.floor(counts[l] / perGame) }));
  const broken = items.filter((i) => picks[i.id] && picks[i.id] !== i.level).map((i) => ({ id: i.id, picked: picks[i.id], level: i.level ?? "none" }));
  const bins = binner(items, axes);
  const groups = axes.flatMap((a) => {
    const by = new Map();
    for (const i of items) by.set(bins[a](i), [...(by.get(bins[a](i)) ?? []), i]);
    return [...by].map(([value, its]) => ({
      axis: a, value, count: its.length, picks: its.filter((i) => picks[i.id]).length,
      levels: Object.fromEntries(LEVELS.map((l) => [l, its.filter((i) => i.level === l).length])),
    }));
  });
  const unproven = groups.filter((g) => g.picks === 0 && g.count >= RARE * items.length);
  const known = Object.keys(picks).some((id) => items.some((i) => i.id === id));
  const d = known ? doubt(items, picks, axes) : null;
  const against = d ? d.all.filter((x) => x.item.level && top(x.p) !== x.item.level && Math.max(...x.p) >= DOUBTFUL).map((x) => ({ id: x.item.id, level: x.item.level, picksSay: top(x.p), sure: Math.max(...x.p) })).sort((a, b) => b.sure - a.sure) : [];
  const flags = [];
  for (const s of size) {
    if (s.games < 20) flags.push(`${s.level} runs out after ${s.games} games`);
    if (s.share < 0.15) flags.push(`${s.level} holds only ${Math.round(s.share * 100)}% of the questions`);
    if (s.share > 0.6) flags.push(`${s.level} holds ${Math.round(s.share * 100)}% of the questions`);
  }
  if (unlabeled) flags.push(`${unlabeled} questions have no level`);
  if (broken.length) flags.push(`${broken.length} of the owner's picks have another level than he gave them`);
  if (!d) flags.push("no picks of the owner are stored for this game");
  else {
    if (against.length > 0.05 * items.length) flags.push(`${against.length} questions have a level his picks point away from`);
    if (d.odd.length > 0.15 * d.labeled) flags.push(`${d.odd.length} of his ${d.labeled} picks do not fit the others: these axes miss a reason he has`);
    if (d.inDoubt > 0.15) flags.push(`${Math.round(d.inDoubt * 100)}% of the questions are still in doubt`);
  }
  if (unproven.length) flags.push(`${unproven.length} groups of questions have no pick at all`);
  const needLabels = !d || d.inDoubt > 0.15 || unproven.length > 0 || d.odd.length > 0.15 * d.labeled;
  const needRule = broken.length > 0 || unlabeled > 0 || against.length > 0.05 * items.length || size.some((s) => s.games < 20 || s.share < 0.15 || s.share > 0.6);
  return { size, unlabeled, broken, groups, unproven, against, odd: d?.odd ?? [], agreement: d?.agreement ?? null, inDoubt: d?.inDoubt ?? null, flags, verdict: needLabels ? (needRule ? "labels, then guideline" : "labels") : needRule ? "guideline" : "nothing" };
}
