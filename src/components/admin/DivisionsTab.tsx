/**
 * Admin panel → Divisions tab.
 *
 * What the automated teams did, for the owner who runs the product alone: first what needs him (open
 * inbox items), then one row per division (did it run, when, how it went, in one sentence) that opens
 * into the detail — the build queue and what shipped for the team, every item and ticket for marketing,
 * which checks passed or failed for testers and checks, and the latest runs for all of them.
 *
 * Data: GET /admin/divisions/ (docs/team/BOARD.md, "How the admin page reads it"), cleaned by
 * `normalizeDivisions` in divisionsApi.ts. Every string is untrusted and is rendered as plain text; the
 * only links are to https://github.com/ addresses. The page only reads: answering an item happens in a
 * chat with the agent.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Chip, CourtLoader } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import { fadeIn, reducedFade } from "../../motion/variants";
import { useReducedMotionSafe } from "../../hooks/useReducedMotionSafe";
import {
  DIVISIONS,
  MARKETING_DOCS_URL,
  commitUrl,
  divisionName,
  fetchDivisions,
  fmtAgo,
  fmtLocal,
  hasNotRun,
  type DivisionDef,
  type DivisionsView,
  type InboxView,
  type RunView,
  type TicketView,
} from "./divisionsApi";
import "../../styles/AdminDivisions.css";

/* ------------------------------------------------------------------ */
/*  Labels                                                             */
/* ------------------------------------------------------------------ */
type ChipVariant = "default" | "brand" | "good" | "bad";
type StatusKey = "ok" | "partial" | "failed" | "skipped" | "unknown" | "notrun" | "never";

// A glyph before the word so a state never rests on colour alone.
const STATUS: Record<StatusKey, { label: string; variant: ChipVariant }> = {
  ok: { label: "✓ OK", variant: "good" },
  partial: { label: "◐ Partial", variant: "brand" },
  failed: { label: "✕ Failed", variant: "bad" },
  skipped: { label: "– Skipped", variant: "default" },
  unknown: { label: "? Unknown", variant: "default" },
  notrun: { label: "! Has not run", variant: "bad" },
  never: { label: "· No runs yet", variant: "default" },
};
const STATUS_LABELS = Object.values(STATUS).map((s) => s.label);

const RESULT: Record<string, { label: string; variant: ChipVariant }> = {
  shipped: { label: "Shipped", variant: "good" },
  passed: { label: "Passed", variant: "good" },
  filed: { label: "Filed", variant: "good" },
  held: { label: "Held", variant: "brand" },
  failed: { label: "Failed", variant: "bad" },
  skipped: { label: "Skipped", variant: "default" },
};
// Worst first, for the runs that list checks.
const RESULT_ORDER = ["failed", "held", "skipped", "passed", "shipped", "filed"];

const KIND_LABEL: Record<string, string> = {
  held: "Held for you",
  failed: "Failed",
  question: "Question",
  decision: "Decision",
};

const resultOf = (result: string) => RESULT[result] ?? { label: result || "Unknown", variant: "default" as ChipVariant };

/* ------------------------------------------------------------------ */
/*  Small pieces                                                       */
/* ------------------------------------------------------------------ */
function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(t);
  }, [everyMs]);
  return now;
}

/** Content that opens and closes with the shared fade; its box resizes smoothly (UI-23). */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const reduce = useReducedMotionSafe();
  return (
    <AutoHeight>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="content" variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible" exit="exit">
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`admin-chevron${open ? " is-open" : ""}`}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function StatusChip({ status }: { status: StatusKey }) {
  const s = STATUS[status];
  return (
    <Chip variant={s.variant} className="dv-chip">
      <SwapText reserveWidth={STATUS_LABELS}>{s.label}</SwapText>
    </Chip>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="dv-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** A commit shown short, linked to GitHub when it looks like a commit id, otherwise as plain text. */
function Commit({ sha }: { sha: string }) {
  if (!sha) return null;
  const url = commitUrl(sha);
  const short = /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : sha;
  return url ? <ExternalLink href={url}>{short}</ExternalLink> : <span>{short}</span>;
}

function Note({ children }: { children: ReactNode }) {
  return <p className="dv-note">{children}</p>;
}

/* ------------------------------------------------------------------ */
/*  Runs and their items                                               */
/* ------------------------------------------------------------------ */
function ItemRow({ item }: { item: RunView["items"][number] }) {
  const r = resultOf(item.result);
  return (
    <li className="dv-item">
      <Chip variant={r.variant} className="dv-chip">
        {r.label}
      </Chip>
      <span className="dv-item-title">{item.title}</span>
      {item.ref && (
        <span className="dv-item-ref">{item.result === "shipped" && commitUrl(item.ref) ? <Commit sha={item.ref} /> : item.ref}</span>
      )}
    </li>
  );
}

function ItemsList({ items, grouped }: { items: RunView["items"]; grouped: boolean }) {
  if (!grouped) {
    return (
      <ul className="dv-items">
        {items.map((it, i) => (
          <ItemRow key={i} item={it} />
        ))}
      </ul>
    );
  }
  const rank = (r: string) => (RESULT_ORDER.includes(r) ? RESULT_ORDER.indexOf(r) : RESULT_ORDER.length);
  const results = [...new Set(items.map((i) => i.result))].sort((a, b) => rank(a) - rank(b));
  return (
    <>
      {results.map((result) => {
        const group = items.filter((i) => i.result === result);
        return (
          <div key={result || "unknown"} className="dv-group">
            <div className="dv-group-label">
              {resultOf(result).label} ({group.length})
            </div>
            <ul className="dv-items">
              {group.map((it, i) => (
                <ItemRow key={i} item={it} />
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

function RunCard({ run, now, defaultOpen, grouped }: { run: RunView; now: number; defaultOpen: boolean; grouped: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const count = (result: string) => run.items.filter((i) => i.result === result).length;
  const meta: string[] = grouped
    ? [`${count("passed")} passed`, `${count("failed")} failed`]
    : run.counts.map((c) => `${c.value} ${c.label}`);
  if (run.needsOwner > 0) meta.push(`${run.needsOwner} waiting for you`);

  return (
    <div className="dv-run">
      <div className="dv-run-head">
        <StatusChip status={run.status} />
        <span className="dv-run-when tnum">
          {fmtLocal(run.at)} · {fmtAgo(run.at, now)}
        </span>
      </div>
      <p className="dv-run-summary">{run.summary || "No summary recorded."}</p>
      {(meta.length > 0 || run.url) && (
        <p className="dv-run-meta">
          {meta.join(" · ")}
          {meta.length > 0 && run.url ? " · " : ""}
          {run.url && <ExternalLink href={run.url}>Open this run on GitHub</ExternalLink>}
        </p>
      )}
      {run.items.length > 0 && (
        <>
          <button type="button" className="admin-browse dv-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <SwapText reserveWidth={[`Show items (${run.items.length})`, "Hide items"]}>
              {open ? "Hide items" : `Show items (${run.items.length})`}
            </SwapText>
          </button>
          <Collapse open={open}>
            <ItemsList items={run.items} grouped={grouped} />
          </Collapse>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Division-specific detail                                           */
/* ------------------------------------------------------------------ */
const DAY = 24 * 3600 * 1000;

function TicketRow({ ticket, now, extra }: { ticket: TicketView; now: number; extra?: ReactNode }) {
  return (
    <li className="dv-ticket">
      <span className="dv-ticket-title">{ticket.title}</span>
      <span className="dv-ticket-meta">{extra}</span>
      <span className="dv-ticket-when">{fmtAgo(ticket.updatedAt, now)}</span>
    </li>
  );
}

function TeamExtras({ tickets, inbox, now }: { tickets: TicketView[] | null; inbox: InboxView[] | null; now: number }) {
  if (!tickets) {
    return <Note>The ticket list could not be loaded, so the queue and what shipped are not shown.</Note>;
  }
  const held = tickets.filter((t) => t.status === "QA" && t.needsOwner);
  const done = tickets
    .filter((t) => t.status === "Done")
    .sort((a, b) => Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? "") || 0);
  const doneRecently = done.filter((t) => t.updatedAt && now - Date.parse(t.updatedAt) <= 7 * DAY).length;
  const tiles: [string, number][] = [
    ["To do", tickets.filter((t) => t.status === "To Do").length],
    ["In progress", tickets.filter((t) => t.status === "In progress").length],
    ["Held for you", held.length],
    ["Done, last 7 days", doneRecently],
  ];
  const whyOf = (t: TicketView) => {
    if (!inbox) return "The reason could not be loaded.";
    return inbox.find((i) => i.ticket === t.id)?.why || "No reason was recorded.";
  };

  return (
    <>
      <h3 className="admin-section-label">Queue</h3>
      <div className="dv-tiles">
        {tiles.map(([label, n]) => (
          <div key={label} className="dv-tile">
            <span className="dv-tile-label">{label}</span>
            <span className="dv-tile-value font-display tnum">
              <SwapText>{String(n)}</SwapText>
            </span>
          </div>
        ))}
      </div>

      <h3 className="admin-section-label">Held for you</h3>
      {held.length === 0 ? (
        <Note>Nothing is held for you.</Note>
      ) : (
        <ul className="dv-list">
          {held.map((t) => (
            <li key={t.id} className="dv-held">
              <span className="dv-ticket-title">{t.title}</span>
              <span className="dv-held-why">{whyOf(t)}</span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="admin-section-label">Shipped</h3>
      {done.length === 0 ? (
        <Note>Nothing has shipped yet.</Note>
      ) : (
        <ul className="dv-list">
          {done.slice(0, 10).map((t) => (
            <TicketRow key={t.id} ticket={t} now={now} extra={t.commit ? <>Commit <Commit sha={t.commit} /></> : "No commit recorded"} />
          ))}
        </ul>
      )}
    </>
  );
}

function ticketStatus(t: TicketView): { label: string; variant: ChipVariant } {
  if (t.status === "QA" && t.needsOwner) return { label: "Held for you", variant: "brand" };
  if (t.status === "QA") return { label: "In review", variant: "default" };
  if (t.status === "Done") return { label: "Done", variant: "good" };
  if (t.status === "To Do") return { label: "To do", variant: "default" };
  return { label: t.status || "Unknown", variant: "default" };
}

function MarketingExtras({ tickets }: { tickets: TicketView[] | null }) {
  const filed = tickets
    ?.filter((t) => t.source.toLowerCase().startsWith("marketing"))
    .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") || 0);
  return (
    <>
      <p className="dv-docs">
        <ExternalLink href={MARKETING_DOCS_URL}>Read the full marketing report on GitHub</ExternalLink>
      </p>
      <h3 className="admin-section-label">Tickets filed by marketing</h3>
      {!filed ? (
        <Note>The ticket list could not be loaded, so filed tickets are not shown.</Note>
      ) : filed.length === 0 ? (
        <Note>Marketing has not filed any tickets yet.</Note>
      ) : (
        <ul className="dv-list">
          {filed.slice(0, 15).map((t) => {
            const s = ticketStatus(t);
            return (
              <li key={t.id} className="dv-ticket">
                <span className="dv-ticket-title">{t.title}</span>
                <span className="dv-ticket-meta">
                  <Chip variant={s.variant} className="dv-chip">
                    {s.label}
                  </Chip>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  One division: overview row + detail                                */
/* ------------------------------------------------------------------ */
function DivisionCard({
  def,
  runs,
  tickets,
  inbox,
  now,
}: {
  def: DivisionDef;
  runs: RunView[] | null;
  tickets: TicketView[] | null;
  inbox: InboxView[] | null;
  now: number;
}) {
  const [open, setOpen] = useState(false);
  const latest = runs?.[0] ?? null;
  const overdue = hasNotRun(def, latest, now);
  const status: StatusKey = runs === null ? "unknown" : !latest ? "never" : overdue ? "notrun" : latest.status;

  let summary: string;
  if (runs === null) summary = "The run history could not be loaded.";
  else if (!latest) summary = `Nothing recorded yet. This division is expected to run ${def.cadence.toLowerCase()}.`;
  else if (overdue) summary = `Last result: ${latest.summary || "no summary recorded."}`;
  else summary = latest.summary || "No summary recorded.";

  const grouped = def.key === "testers" || def.key === "checks";
  const shown = runs?.slice(0, def.runsShown) ?? [];

  return (
    <div className={`admin-card surface dv-card${open ? " is-open" : ""}`}>
      <button type="button" className="dv-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="dv-name">
          <span className="dv-name-main">{def.name}</span>
          <span className="dv-cadence">{def.cadence}</span>
        </span>
        <span className="dv-status">
          <StatusChip status={status} />
        </span>
        <span className="dv-when">
          <span className="dv-label">Last run</span>
          <span className="tnum">{latest ? `${fmtLocal(latest.at)} · ${fmtAgo(latest.at, now)}` : "—"}</span>
        </span>
        <span className="dv-summary">{summary}</span>
        <span className="dv-chev">
          <Chevron open={open} />
        </span>
      </button>

      <Collapse open={open}>
        <div className="dv-body">
          {runs === null && <Note>The run history could not be loaded, so there is nothing to show for this division.</Note>}
          {runs !== null && !latest && <Note>This division has not run yet. Its first run will appear here.</Note>}
          {overdue && latest && (
            <Note>
              This division has not run in the last {def.cadence === "Daily" ? "day" : def.cadence === "Weekly" ? "week" : "month"}.
              It last ran {fmtAgo(latest.at, now)}.
            </Note>
          )}

          {def.key === "team" && <TeamExtras tickets={tickets} inbox={inbox} now={now} />}
          {def.key === "marketing" && <MarketingExtras tickets={tickets} />}

          {shown.length > 0 && (
            <>
              <h3 className="admin-section-label">{shown.length === 1 ? "Last run" : `Last ${shown.length} runs`}</h3>
              <div className="dv-runs">
                {shown.map((run, i) => (
                  <RunCard
                    key={`${run.id}-${i}`}
                    run={run}
                    now={now}
                    grouped={grouped}
                    // Marketing shows every item of every run; testers and checks open their latest run; the rest stay folded.
                    defaultOpen={def.key === "marketing" || (grouped && i === 0)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </Collapse>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Needs you                                                          */
/* ------------------------------------------------------------------ */
function NeedsYou({ inbox, now }: { inbox: InboxView[] | null; now: number }) {
  const items = inbox ? [...inbox].sort((a, b) => Date.parse(a.askedAt ?? "") - Date.parse(b.askedAt ?? "") || 0) : [];
  return (
    <section>
      <h2 className="admin-section-label dv-section">Needs you{inbox && inbox.length > 0 ? ` (${inbox.length})` : ""}</h2>
      {inbox === null ? (
        <div className="dv-notice" role="status">
          The list of things waiting for you could not be loaded. Ask the agent in your chat what is open.
        </div>
      ) : items.length === 0 ? (
        <div className="admin-empty">Nothing is waiting for you.</div>
      ) : (
        <div className="admin-list">
          {items.map((item) => (
            <div key={item.id} className="surface dv-need">
              <div className="dv-need-head">
                <Chip variant="brand" className="dv-chip">
                  {KIND_LABEL[item.kind] ?? "Open"}
                </Chip>
                <span className="dv-need-title">{item.title}</span>
              </div>
              {item.why && <p className="dv-need-why">{item.why}</p>}
              <p className="dv-need-meta">
                From {divisionName(item.division)} · asked {fmtAgo(item.askedAt, now)}
                {item.look && (
                  <>
                    {" · "}Where to look: {item.lookUrl ? <ExternalLink href={item.lookUrl}>{item.look}</ExternalLink> : item.look}
                  </>
                )}
              </p>
              <p className="dv-need-how">To answer, tell the agent in your chat session. This page cannot record answers.</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  The tab                                                            */
/* ------------------------------------------------------------------ */
export default function DivisionsTab() {
  const reduce = useReducedMotionSafe();
  const now = useNow();
  const [data, setData] = useState<DivisionsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchDivisions(controller.signal)
      .then((d) => setData(d))
      .catch((e) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Could not load the divisions");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);

  const empty = useMemo(() => {
    if (!data || !data.runs) return false;
    const noRuns = DIVISIONS.every((d) => data.runs![d.key].length === 0);
    return noRuns && !data.tickets?.length && !data.inbox?.length;
  }, [data]);

  if (error) {
    return (
      <div className="dv-error">
        <div className="admin-error" role="alert">
          {error}
        </div>
        <Button variant="secondary" size="sm" onClick={reload}>
          <SwapText reserveWidth={["Try again", "Trying…"]}>{loading ? "Trying…" : "Try again"}</SwapText>
        </Button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="admin-loading">
        <CourtLoader label="Loading divisions…" scale={0.7} />
      </div>
    );
  }

  return (
    <motion.div className="dv-tab" variants={reduce ? reducedFade : fadeIn} initial="hidden" animate="visible">
      <div className="dv-toolbar">
        <span className="admin-muted">
          Updated <SwapText>{fmtAgo(data.fetchedAt, now)}</SwapText>
        </span>
        <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
          <SwapText reserveWidth={["Refresh", "Refreshing…"]}>{loading ? "Refreshing…" : "Refresh"}</SwapText>
        </Button>
      </div>

      {data.stale && (
        <div className="dv-notice" role="status">
          Some of this data could not be refreshed, so it may be out of date. What is shown is the latest that could be read.
        </div>
      )}

      {empty ? (
        <div className="admin-empty">
          No division has run yet. When the automated teams start running, what they did will appear here.
        </div>
      ) : (
        <>
          <NeedsYou inbox={data.inbox} now={now} />
          <section>
            <h2 className="admin-section-label dv-section">Divisions</h2>
            <div className="admin-list">
              {DIVISIONS.map((def) => (
                <DivisionCard
                  key={def.key}
                  def={def}
                  runs={data.runs ? data.runs[def.key] : null}
                  tickets={data.tickets}
                  inbox={data.inbox}
                  now={now}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </motion.div>
  );
}
