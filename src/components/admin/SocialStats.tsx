/** Social tab, Statistics: totals, one measure per day and per platform, and the numbers of every post. */
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, CourtLoader, Field, Select } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { fadeIn, reducedFade } from "../../motion/variants";
import { Dialog, ErrorLine, PlatformIcon, VersionMark } from "./SocialBits";
import { ListBars, TimeBars } from "./UsersCharts";
import {
  METRICS, METRIC_LABEL, PLATFORM_LABEL, fetchSocialStats, messageOf, saveNumbers, updateVariant,
  type Account, type ByHand, type Counts, type Metric, type Numbers, type Platform, type SocialPost, type SocialStats, type StatsPeriod, type StatsRow, type TestRow, type Version,
} from "./socialApi";
import { HAND, againstNormal, fmtDay, fmtMoment, parseCount, parsePercent, percentLines, testWords, toWall, whyNoViews } from "./socialCore";

export type StatsFilters = { period: StatsPeriod; platform: string; metric: Metric };

const PERIODS = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "all", label: "All time" },
] as const;
const METRIC_OPTIONS = METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m] }));
/** Module-level: a new formatter would rebuild the charts. */
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** A number that is not there: a dash to see, the reason to hear. */
const NoNumber = ({ why }: { why: string }) => <><span aria-hidden="true">–</span><span className="sr-only">{why}</span></>;
const Count = ({ n, platform }: { n: number | null; platform: Platform }) =>
  n === null ? <NoNumber why={`not given by ${PLATFORM_LABEL[platform]}`} /> : <>{fmt(n)}</>;

/* ------------------------------------------------------------------ */
/*  Add numbers                                                        */
/* ------------------------------------------------------------------ */
function NumbersForm({ row, known, typed, today, onSaved, onClose }: {
  row: StatsRow;
  known: Counts | null;
  /** The percentages that were typed in before. */
  typed: ByHand;
  today: string;
  onSaved: (p: SocialPost) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [day, setDay] = useState(today);
  const [start] = useState(() => Object.fromEntries(METRICS.map((m) => [m, String(known?.[m] ?? "")])) as Record<Metric, string>);
  const [values, setValues] = useState(start);
  const hand = HAND[row.platform];
  const [percents, setPercents] = useState<Record<string, string>>(
    () => Object.fromEntries((hand?.numbers ?? []).map(({ name }) => [name, String(typed[name] ?? "")])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const numbers = {} as Numbers;
    for (const m of METRICS) {
      const n = parseCount(values[m]);
      if (n === null) return setError(`${METRIC_LABEL[m]}: type the whole number, for example 12,345.`);
      numbers[m] = n;
    }
    const by_hand: Record<string, number | null> = {};
    for (const { name, label, max } of hand?.numbers ?? []) {
      const n = parsePercent(percents[name], max);
      if (Number.isNaN(n)) return setError(`${label}: type a percentage, for example 31 or 31.5.`);
      if (n !== (typed[name] ?? null)) by_hand[name] = n;
    }
    const changed = Object.keys(by_hand).length > 0;
    // Only a percentage was typed: the totals of an earlier day are not saved again as those of today.
    const counts = !row.in_buffer && METRICS.some((m) => values[m].trim()) && (!changed || day !== today || METRICS.some((m) => values[m] !== start[m]));
    if (!counts && !changed) return Object.values(percents).some((p) => p.trim()) ? onClose() : setError("Type at least one number.");
    setBusy(true);
    setError(null);
    try {
      const saved = counts ? await saveNumbers(row.variant_id, { day, ...numbers }) : null;
      onSaved(changed ? await updateVariant(row.variant_id, { by_hand }) : saved as SocialPost);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <form className="so-dialog" onSubmit={submit} noValidate>
      <p>{row.title} on {PLATFORM_LABEL[row.platform]}.{!row.in_buffer && " Type the totals the app shows now, not what was added that day."}</p>
      {!row.in_buffer && <div className="so-numbers">
        <div className="so-field">
          <label className="so-label" htmlFor={`${id}-day`}>Day</label>
          <Field id={`${id}-day`} name="day" type="date" min={toWall(row.posted_at).day} max={today} value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        {METRICS.map((m, i) => (
          <div key={m} className="so-field">
            <label className="so-label" htmlFor={`${id}-${m}`}>{METRIC_LABEL[m]}</label>
            <Field
              id={`${id}-${m}`}
              name={m}
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={values[m]}
              onChange={(e) => setValues((all) => ({ ...all, [m]: e.target.value }))}
              data-autofocus={i === 0 || undefined}
            />
          </div>
        ))}
      </div>}
      {hand && (
        <div className="so-field">
          <div className="so-numbers">
            {hand.numbers.map(({ name, label }, i) => (
              <div key={name} className="so-field">
                <label className="so-label" htmlFor={`${id}-${name}`}>{label} (%)</label>
                <Field
                  id={`${id}-${name}`}
                  name={name}
                  inputMode="decimal"
                  autoComplete="off"
                  value={percents[name]}
                  onChange={(e) => setPercents((all) => ({ ...all, [name]: e.target.value }))}
                  data-autofocus={(row.in_buffer && i === 0) || undefined}
                />
              </div>
            ))}
          </div>
          <span className="so-help">{hand.where}</span>
        </div>
      )}
      <ErrorLine text={error} />
      <div className="so-dialog-actions">
        <Button type="button" block variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" block softDisabled={busy}>
          <SwapText reserveWidth={["Save", "Saving…"]}>{busy ? "Saving…" : "Save"}</SwapText>
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/*  Against our normal, and the test                                   */
/* ------------------------------------------------------------------ */
function Side({ side, perSide }: { side: TestRow["A"]; perSide: number }) {
  return (
    <>
      <span>{side.posts < perSide ? `${side.posts} of ${perSide}` : side.posts} posts</span>
      <span className="so-help">{side.views === null ? <NoNumber why="no views of day 7 yet" /> : `${fmt(side.views)} views`}</span>
    </>
  );
}

function Test({ test, perSide }: { test: TestRow[]; perSide: number }) {
  return (
    <div className="surface so-table-box">
      <div className="so-table-head">
        <h3 className="fb-chart-title">Test: A or B</h3>
        <p className="so-help">A post counts once it has views at day 7. The views are those of the middle post.</p>
      </div>
      <table className="so-table so-test">
        <thead><tr><th scope="col">Platform</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Result</th></tr></thead>
        <tbody>
          {test.map((t) => (
            <tr key={t.platform}>
              <td className="so-cell-post"><PlatformIcon platform={t.platform} /><strong>{PLATFORM_LABEL[t.platform]}</strong></td>
              {(["A", "B"] as const).map((s) => <td key={s} className="so-cell-side tnum" data-label={s}><Side side={t[s]} perSide={perSide} /></td>)}
              <td className="so-cell-says">{testWords(t, perSide)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Comparison({ stats, today, onOpen }: { stats: SocialStats; today: string; onOpen: (postId: number, platform: Platform) => void }) {
  const rows = new Map(stats.rows.map((r) => [r.variant_id, r]));
  return (
    <div className="surface so-table-box">
      <div className="so-table-head">
        <h3 className="fb-chart-title">Each post against our normal</h3>
        <p className="so-help">Normal is the middle of our posts before it, at day 7. A normal needs {stats.compare.enough} posts on a platform.</p>
      </div>
      <table className="so-table">
        <thead>
          <tr>
            <th scope="col">Post</th>
            <th scope="col">Posted</th>
            <th scope="col" className="is-n">Views at day 2</th>
            <th scope="col" className="is-n">At day 7</th>
            <th scope="col" className="is-n">Our normal</th>
            <th scope="col">Day 7 is</th>
          </tr>
        </thead>
        <tbody>
          {stats.compare.rows.map((c) => {
            const r = rows.get(c.variant_id);
            if (!r) return null;
            const posted = toWall(r.posted_at).day;
            const vs = againstNormal(c, posted, today);
            return (
              <tr key={c.variant_id}>
                <td className="so-cell-post">
                  <PlatformIcon platform={r.platform} />
                  <span className="so-cell-names">
                    <PostName title={r.title} version={c.version} onClick={() => onOpen(r.post_id, r.platform)} />
                    <span className="so-help">{[PLATFORM_LABEL[r.platform], ...percentLines(r.platform, c.by_hand)].join(". ")}</span>
                  </span>
                </td>
                <td className="so-cell-date tnum">{fmtDay(posted, today)}</td>
                <td className="is-n tnum" data-label="Day 2">{c.early === null ? <NoNumber why={whyNoViews(2, posted, today)} /> : fmt(c.early)}</td>
                <td className="is-n tnum" data-label="Day 7">{c.week === null ? <NoNumber why={whyNoViews(7, posted, today)} /> : fmt(c.week)}</td>
                <td className="is-n tnum" data-label="Normal">{c.normal === null ? <NoNumber why="no normal yet" /> : fmt(c.normal)}</td>
                <td className={`so-cell-says tnum${vs.text ? "" : " is-none"}`}>{vs.text ?? <NoNumber why={vs.why} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const PostName = ({ title, version, onClick }: { title: string; version?: Version; onClick: () => void }) => (
  <button type="button" className="so-cell-title" onClick={onClick}><span>{title}<VersionMark version={version} /></span></button>
);

/* ------------------------------------------------------------------ */
/*  The view                                                           */
/* ------------------------------------------------------------------ */
export default function SocialStatsView({ posts, platforms, connected, synced, filters, onFilters, onPost, onOpen, now }: {
  posts: SocialPost[];
  platforms: Platform[];
  connected: Account[];
  /** Goes up when new numbers came in from Buffer. */
  synced: number;
  filters: StatsFilters;
  onFilters: (f: StatsFilters) => void;
  onPost: (p: SocialPost) => void;
  onOpen: (postId: number, platform: Platform) => void;
  now: number;
}) {
  const reduce = useReducedMotionSafe();
  const { period, platform, metric } = filters;
  const [stats, setStats] = useState<SocialStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [adding, setAdding] = useState<StatsRow | null>(null);
  const today = toWall(now).day;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchSocialStats(period, platform, controller.signal)
      .then(setStats)
      .catch((e) => { if (!controller.signal.aborted) setError(messageOf(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [period, platform, reloadKey, synced]);

  const labels = useMemo(() => stats?.days.map((d) => fmtDay(d.day).slice(4)) ?? [], [stats]);
  const values = useMemo(() => stats?.days.map((d) => d[metric]) ?? [], [stats, metric]);
  /** Does any post shown here have this number? */
  const gives = (m: Metric) => stats?.rows.some((r) => r.measured && r[m] !== null) ?? false;
  // A platform without this number is left out, never drawn as 0.
  const bars = useMemo(
    () => (stats?.platforms ?? []).filter((p) => stats?.rows.some((r) => r.platform === p.platform && r.measured && r[metric] !== null)).map((p) => ({ key: p.platform, label: PLATFORM_LABEL[p.platform], value: p[metric] })).sort((a, b) => b.value - a.value),
    [stats, metric]);

  const byBuffer = connected.some((c) => c.ok && (!platform || c.platform === platform));
  const unit = METRIC_LABEL[metric].toLowerCase();
  const where = platform ? PLATFORM_LABEL[platform as Platform] : "these platforms";
  const measured = stats?.rows.some((r) => r.measured) ?? false;
  const compared = useMemo(() => new Map(stats?.compare.rows.map((c) => [c.variant_id, c])), [stats]);
  const known = adding ? posts.find((p) => p.id === adding.post_id)?.variants.find((v) => v.id === adding.variant_id)?.metrics ?? null : null;

  let body;
  if (error) {
    body = (
      <div className="so-failed">
        <div className="admin-error" role="alert">{error}</div>
        <Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>
      </div>
    );
  } else if (!stats) {
    body = <div className="admin-loading"><CourtLoader label="Loading statistics…" scale={0.7} /></div>;
  } else if (stats.rows.length === 0) {
    body = (
      <div className="admin-empty">
        {platform ? `Nothing is posted on ${PLATFORM_LABEL[platform as Platform]} yet.` : "Nothing is posted yet."} {byBuffer ? "The numbers of a post stand here once it is online." : "Mark a post as posted and you can add its numbers here."}
      </div>
    );
  } else {
    body = (
      <div className={`so-stack so-results${loading ? " is-stale" : ""}`}>
        <dl className="so-tiles">
          {[...METRICS.map((m) => [METRIC_LABEL[m], gives(m) ? stats.totals[m] : null] as const), ["Posts", stats.posts] as const].map(([label, n]) => (
            <div key={label} className="surface so-tile">
              <dt>{label}</dt>
              <dd className="font-display"><SwapText swapKey={n ?? "none"}>{n === null ? <NoNumber why={measured ? `not given by ${where}` : "no numbers yet"} /> : fmt(n)}</SwapText></dd>
            </div>
          ))}
        </dl>
        {measured && !gives(metric) ? (
          <div className="admin-empty">{sentence(where)} {platform ? "does" : "do"} not give {unit}.</div>
        ) : measured ? (
          <div className={`so-charts${platform ? " is-one" : ""}`}>
            <TimeBars title={`${METRIC_LABEL[metric]} per day`} hint="Added since the numbers before it" labels={labels} values={values} format={fmt} unit={unit} />
            {!platform && <ListBars title={`${METRIC_LABEL[metric]} per platform`} items={bars} format={fmt} unit={unit} />}
          </div>
        ) : (
          <div className="admin-empty">No numbers yet. {byBuffer ? "Buffer adds them after a day for the posts it put online. For the others, press Add numbers next to a post." : "Press Add numbers next to a post."}</div>
        )}
        {stats.compare.test.length > 0 && <Test test={stats.compare.test} perSide={stats.compare.per_side} />}
        {(measured || stats.compare.rows.some((c) => c.by_hand.day)) && <Comparison stats={stats} today={today} onOpen={onOpen} />}
        <div className="surface so-table-box">
          <table className="so-table">
            <thead>
              <tr>
                <th scope="col">Post</th>
                <th scope="col">Posted</th>
                {METRICS.map((m) => <th key={m} scope="col" className="is-n">{METRIC_LABEL[m]}</th>)}
                <th scope="col"><span className="sr-only">Numbers</span></th>
              </tr>
            </thead>
            <tbody>
              {stats.rows.map((r) => (
                <tr key={r.variant_id}>
                  <td className="so-cell-post">
                    <PlatformIcon platform={r.platform} />
                    <span className="so-cell-names">
                      <PostName title={r.title} version={compared.get(r.variant_id)?.version} onClick={() => onOpen(r.post_id, r.platform)} />
                      <span className="so-help">
                        {r.url ? <a className="so-link" href={r.url} target="_blank" rel="noopener noreferrer">Open on {PLATFORM_LABEL[r.platform]}</a> : PLATFORM_LABEL[r.platform]}
                      </span>
                    </span>
                  </td>
                  <td className="so-cell-date tnum">{fmtDay(toWall(r.posted_at).day, today)}</td>
                  {r.measured
                    ? METRICS.map((m) => <td key={m} className="is-n tnum" data-label={METRIC_LABEL[m]}><Count n={r[m]} platform={r.platform} /></td>)
                    : <td className="so-cell-none" colSpan={METRICS.length}>No numbers yet</td>}
                  <td className="so-cell-act">
                    {(!r.in_buffer || HAND[r.platform]) && <button type="button" className="so-quiet is-strong" onClick={() => setAdding(r)}>Add numbers</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="so-help">
          {[
            stats.updated_at && `Numbers last added ${fmtMoment(stats.updated_at, now)}.`,
            stats.rows.some((r) => r.in_buffer) && "Buffer renews its numbers once a day.",
            stats.rows.some((r) => r.measured && METRICS.some((m) => r[m] === null)) && "A dash means the platform does not give that number.",
          ].filter(Boolean).join(" ")}
        </p>
      </div>
    );
  }

  const state = error ? "error" : !stats ? "loading" : stats.rows.length === 0 ? "empty" : "results";
  return (
    <div className="so-stack">
      <div className="so-filters">
        <SegmentedTabs
          kind="radio"
          options={PERIODS}
          value={period}
          onChange={(p) => onFilters({ ...filters, period: p })}
          className="so-views so-periods"
          itemClassName="so-view"
          thumbRadius={8}
          aria-label="Period"
        />
        <Select
          aria-label="Platform"
          value={platform || "all"}
          onChange={(p) => onFilters({ ...filters, platform: p === "all" ? "" : p })}
          options={[{ value: "all", label: "All platforms" }, ...platforms.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))]}
        />
        <Select aria-label="Number in the charts" value={metric} onChange={(m) => onFilters({ ...filters, metric: m as Metric })} options={METRIC_OPTIONS} />
      </div>
      <AutoHeight>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={state} variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
            {body}
          </motion.div>
        </AnimatePresence>
      </AutoHeight>
      <Dialog open={adding !== null} title="Add numbers" onClose={() => setAdding(null)}>
        {adding && (
          <NumbersForm
            row={adding}
            known={known}
            typed={compared.get(adding.variant_id)?.by_hand ?? {}}
            today={today}
            onClose={() => setAdding(null)}
            onSaved={(p) => {
              onPost(p);
              setAdding(null);
              setReloadKey((k) => k + 1);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
