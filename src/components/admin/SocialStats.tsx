/** Social tab, Statistics: totals, one measure per day and per platform, and the numbers of every post. */
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, CourtLoader, Field, Select } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import { fadeIn, reducedFade } from "../../motion/variants";
import { Dialog, ErrorLine, PlatformIcon } from "./SocialBits";
import { ListBars, TimeBars } from "./UsersCharts";
import {
  METRICS, METRIC_LABEL, PLATFORM_LABEL, fetchSocialStats, messageOf, saveNumbers,
  type Account, type Counts, type Metric, type Numbers, type Platform, type SocialPost, type SocialStats, type StatsPeriod, type StatsRow,
} from "./socialApi";
import { fmtDay, fmtMoment, parseCount, toWall } from "./socialCore";

export type StatsFilters = { period: StatsPeriod; platform: string; metric: Metric };

const PERIODS = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "90d", label: "90 days" },
  { key: "all", label: "All time" },
] as const;
const METRIC_OPTIONS = METRICS.map((m) => ({ value: m, label: METRIC_LABEL[m] }));
/** Module-level: a new formatter would rebuild the charts. */
const fmt = (n: number) => n.toLocaleString("en-US");

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/** A number that is not there: a dash to see, the reason to hear. */
const NoNumber = ({ why }: { why: string }) => <><span aria-hidden="true">–</span><span className="sr-only">{why}</span></>;
const Count = ({ n, platform }: { n: number | null; platform: Platform }) =>
  n === null ? <NoNumber why={`not given by ${PLATFORM_LABEL[platform]}`} /> : <>{fmt(n)}</>;

/* ------------------------------------------------------------------ */
/*  Add numbers                                                        */
/* ------------------------------------------------------------------ */
function NumbersForm({ row, known, today, onSaved, onClose }: {
  row: StatsRow;
  known: Counts | null;
  today: string;
  onSaved: (p: SocialPost) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [day, setDay] = useState(today);
  const [values, setValues] = useState<Record<Metric, string>>(
    () => Object.fromEntries(METRICS.map((m) => [m, String(known?.[m] ?? "")])) as Record<Metric, string>);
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
    if (!METRICS.some((m) => values[m].trim())) return setError("Type at least one number.");
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveNumbers(row.variant_id, { day, ...numbers }));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <form className="so-dialog" onSubmit={submit} noValidate>
      <p>{row.title} on {PLATFORM_LABEL[row.platform]}. Type the totals the app shows now, not what was added that day.</p>
      <div className="so-numbers">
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
      </div>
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
                      <button type="button" className="so-cell-title" onClick={() => onOpen(r.post_id, r.platform)}>{r.title}</button>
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
                    {!r.in_buffer && <button type="button" className="so-quiet is-strong" onClick={() => setAdding(r)}>Add numbers</button>}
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
