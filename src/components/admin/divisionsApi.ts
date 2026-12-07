/**
 * Types + fetcher + sanitising for the admin Divisions tab. The payload is what
 * `GET /api/admin/divisions/` returns (docs/team/BOARD.md, "How the admin page reads it"): the
 * pipelines' own files, read from the `team-state` branch of this (public) repository.
 *
 * Everything in it is untrusted text. `normalizeDivisions` turns it into the clean view model the tab
 * renders: strings coerced and clamped, enums checked, URLs kept only when they start with
 * https://github.com/. The tab then renders them as plain React text, never as HTML.
 */
import { apiFetch } from "../../utils/Api";
import { BACKEND_URL } from "../../configurations/backend";

/* ------------------------------------------------------------------ */
/*  The three payloads, as BOARD.md describes them                     */
/* ------------------------------------------------------------------ */
export type DivisionKey = "team" | "marketing" | "testers" | "checks" | "seo" | "security" | "data";

export type RunStatus = "ok" | "partial" | "failed" | "skipped";
export type RunItemResult = "shipped" | "held" | "failed" | "filed" | "passed" | "skipped";

export type RunItemRecord = { title: string; result: RunItemResult; ref?: string | null };

/** `runs/<division>/<id>.json` */
export type RunRecord = {
  id: string;
  division: DivisionKey;
  name: string;
  startedAt: string;
  finishedAt: string;
  status: RunStatus;
  summary: string;
  counts?: Record<string, number>;
  items?: RunItemRecord[];
  needsOwner?: number;
  url?: string | null;
};

/** `runs/index.json` */
export type RunsIndex = { updatedAt: string; divisions: Partial<Record<DivisionKey, RunRecord[]>> };

/** One ticket's front matter (`tickets/index.json`). */
export type TicketRecord = {
  id: string;
  title: string;
  status: "Backlog" | "To Do" | "In progress" | "QA" | "Done";
  priority?: "P0" | "P1" | "P2";
  category?: string;
  difficulty?: string;
  target?: "dev" | "main";
  source?: string;
  needsOwner?: boolean;
  paused?: boolean;
  attempts?: number;
  branch?: string;
  commit?: string;
  model?: string;
  createdAt?: string;
  updatedAt?: string;
};
// BOARD.md says "every ticket's front matter" but not the file's outer shape, so both a bare list and
// `{ tickets: [...] }` are accepted.
export type TicketsIndex = TicketRecord[] | { updatedAt?: string; tickets: TicketRecord[] };

/** `inbox/<id>.json` */
export type InboxRecord = {
  id: string;
  kind: "held" | "failed" | "question" | "decision";
  ticket: string | null;
  division: DivisionKey;
  title: string;
  why: string;
  look: string | null;
  askedAt: string;
  state: "open" | "answered";
  answer: { decision: "approved" | "changes" | "answer"; note: string; at: string } | null;
};
// Same here: BOARD.md says "open items, plus the last 30 answered", not how they are laid out.
export type InboxIndex =
  | InboxRecord[]
  | { updatedAt?: string; items?: InboxRecord[]; open?: InboxRecord[]; answered?: InboxRecord[] };

export type DivisionsResponse = {
  fetchedAt: string;
  stale: boolean;
  runs: RunsIndex | null;
  tickets: TicketsIndex | null;
  inbox: InboxIndex | null;
};

/* ------------------------------------------------------------------ */
/*  What the page knows about each division                            */
/* ------------------------------------------------------------------ */
export type DivisionDef = {
  key: DivisionKey;
  /** Reader-facing name. */
  name: string;
  /** How often it is meant to run, in words. */
  cadence: string;
  /** Longer than this since its last run and it "has not run". Period plus slack for a late scheduler. */
  maxAgeHours: number;
  /** How many of its latest runs the detail shows. */
  runsShown: number;
};

export const DIVISIONS: readonly DivisionDef[] = [
  { key: "team", name: "Team", cadence: "Daily", maxAgeHours: 30, runsShown: 10 },
  { key: "marketing", name: "Marketing", cadence: "Weekly", maxAgeHours: 8 * 24, runsShown: 5 },
  { key: "testers", name: "Testers", cadence: "Daily", maxAgeHours: 30, runsShown: 5 },
  { key: "checks", name: "Checks", cadence: "Weekly", maxAgeHours: 8 * 24, runsShown: 5 },
  { key: "seo", name: "SEO", cadence: "Weekly", maxAgeHours: 8 * 24, runsShown: 5 },
  { key: "security", name: "Security", cadence: "Weekly", maxAgeHours: 8 * 24, runsShown: 5 },
  { key: "data", name: "Data", cadence: "Monthly", maxAgeHours: 33 * 24, runsShown: 5 },
];

export const divisionName = (key: string): string => DIVISIONS.find((d) => d.key === key)?.name ?? key;

/* ------------------------------------------------------------------ */
/*  Clean view model                                                   */
/* ------------------------------------------------------------------ */
export type RunView = {
  id: string;
  division: DivisionKey;
  status: RunStatus | "unknown";
  /** ISO string, or null when the record has no usable time. */
  at: string | null;
  summary: string;
  counts: { label: string; value: number }[];
  items: { title: string; result: string; ref: string }[];
  needsOwner: number;
  url: string | null;
};

export type TicketView = {
  id: string;
  title: string;
  status: string;
  priority: string;
  source: string;
  needsOwner: boolean;
  commit: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type InboxView = {
  id: string;
  kind: string;
  ticket: string | null;
  division: string;
  title: string;
  why: string;
  look: string;
  lookUrl: string | null;
  askedAt: string | null;
};

export type DivisionsView = {
  fetchedAt: string | null;
  /** The server said `stale`, or a part came back null. */
  stale: boolean;
  runs: Record<DivisionKey, RunView[]> | null;
  tickets: TicketView[] | null;
  /** Open items only. */
  inbox: InboxView[] | null;
};

/* ------------------------------------------------------------------ */
/*  Sanitising                                                         */
/* ------------------------------------------------------------------ */
// Control characters and the bidi overrides that can make text read differently from what it is.
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g;

function text(v: unknown, max = 400): string {
  const s = typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  const clean = s.replace(UNSAFE_CHARS, "").trim();
  return clean.length > max ? clean.slice(0, max - 1) + "…" : clean;
}

function isoOrNull(v: unknown): string | null {
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
}

const GITHUB_PREFIX = "https://github.com/";

/** A link is only ever followed when it starts with https://github.com/ and parses as a URL. */
export function githubUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s.startsWith(GITHUB_PREFIX) || s.length > 500) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname === "github.com" ? u.href : null;
  } catch {
    return null;
  }
}

/** The repository the pipelines work on (public). Used for the marketing docs link and commit links. */
export const REPO_URL = "https://github.com/stefanroman22/nba-trivia-minigames";
/** `HEAD` resolves to the repository's default branch on GitHub. */
export const MARKETING_DOCS_URL = `${REPO_URL}/blob/HEAD/docs/marketing/README.md`;

export function commitUrl(sha: string): string | null {
  return /^[0-9a-f]{7,40}$/i.test(sha) ? `${REPO_URL}/commit/${sha}` : null;
}

const RUN_STATUSES: readonly string[] = ["ok", "partial", "failed", "skipped"];
const COUNT_LABELS: Record<string, string> = { shipped: "shipped", held: "held", failed: "failed" };

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asObject = (v: unknown): Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function normalizeRun(raw: unknown, division: DivisionKey): RunView {
  const r = asObject(raw);
  const status = text(r.status, 20);
  const counts = Object.entries(asObject(r.counts))
    .filter(([, n]) => typeof n === "number" && Number.isFinite(n))
    .slice(0, 8)
    .map(([k, n]) => ({ label: COUNT_LABELS[k] ?? text(k, 30), value: n as number }));
  const items = asArray(r.items)
    .slice(0, 40)
    .map((it) => {
      const o = asObject(it);
      return { title: text(o.title, 200), result: text(o.result, 20).toLowerCase(), ref: text(o.ref, 120) };
    })
    .filter((it) => it.title);
  return {
    id: text(r.id, 120),
    division,
    status: RUN_STATUSES.includes(status) ? (status as RunStatus) : "unknown",
    at: isoOrNull(r.finishedAt) ?? isoOrNull(r.startedAt),
    summary: text(r.summary, 400),
    counts,
    items,
    needsOwner: typeof r.needsOwner === "number" && r.needsOwner > 0 ? Math.floor(r.needsOwner) : 0,
    url: githubUrl(r.url),
  };
}

const byTimeDesc = (a: { at: string | null }, b: { at: string | null }) =>
  (b.at ? Date.parse(b.at) : 0) - (a.at ? Date.parse(a.at) : 0);

function normalizeRuns(raw: unknown): Record<DivisionKey, RunView[]> {
  const divisions = asObject(asObject(raw).divisions);
  const out = {} as Record<DivisionKey, RunView[]>;
  for (const d of DIVISIONS) {
    out[d.key] = asArray(divisions[d.key])
      .map((r) => normalizeRun(r, d.key))
      .sort(byTimeDesc);
  }
  return out;
}

function normalizeTickets(raw: unknown): TicketView[] {
  const list = Array.isArray(raw) ? raw : asArray(asObject(raw).tickets);
  return list
    .map((t) => {
      const o = asObject(t);
      return {
        id: text(o.id, 120),
        title: text(o.title, 200),
        status: text(o.status, 20),
        priority: text(o.priority, 4),
        source: text(o.source, 120),
        needsOwner: o.needsOwner === true,
        commit: text(o.commit, 64),
        createdAt: isoOrNull(o.createdAt),
        updatedAt: isoOrNull(o.updatedAt),
      };
    })
    .filter((t) => t.id && t.title);
}

function normalizeInbox(raw: unknown): InboxView[] {
  const o = asObject(raw);
  // Open items only: whatever the file's layout, an item counts when its own `state` says open.
  const list = Array.isArray(raw) ? raw : [...asArray(o.items), ...asArray(o.open)];
  return list
    .map((i) => asObject(i))
    .filter((i) => i.state === "open")
    .map((i) => {
      const look = text(i.look, 300);
      return {
        id: text(i.id, 120),
        kind: text(i.kind, 20),
        ticket: text(i.ticket, 120) || null,
        division: text(i.division, 20),
        title: text(i.title, 200),
        why: text(i.why, 600),
        look,
        lookUrl: githubUrl(i.look),
        askedAt: isoOrNull(i.askedAt),
      };
    })
    .filter((i) => i.id && i.title);
}

export function normalizeDivisions(raw: unknown): DivisionsView {
  const r = asObject(raw);
  const runs = r.runs == null ? null : normalizeRuns(r.runs);
  const tickets = r.tickets == null ? null : normalizeTickets(r.tickets);
  const inbox = r.inbox == null ? null : normalizeInbox(r.inbox);
  return {
    fetchedAt: isoOrNull(r.fetchedAt),
    stale: r.stale === true || runs === null || tickets === null || inbox === null,
    runs,
    tickets,
    inbox,
  };
}

/* ------------------------------------------------------------------ */
/*  Fetcher                                                            */
/* ------------------------------------------------------------------ */
export async function fetchDivisions(signal?: AbortSignal): Promise<DivisionsView> {
  const res = await apiFetch(`${BACKEND_URL}/admin/divisions/`, signal ? { signal } : {});
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.error || data.detail)) || "Could not load the divisions");
  if (data == null || typeof data !== "object") throw new Error("Could not load the divisions");
  return normalizeDivisions(data);
}

/* ------------------------------------------------------------------ */
/*  Time + status helpers                                              */
/* ------------------------------------------------------------------ */
/** Local date and time, e.g. "Mon, 7 Dec, 02:00". */
export function fmtLocal(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function fmtAgo(iso: string | null | undefined, now: number): string {
  if (!iso) return "never";
  const s = (now - Date.parse(iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** True when the division's newest run is older than its expected period. A division that never ran is not "overdue", it has no last run. */
export function hasNotRun(def: DivisionDef, latest: RunView | null, now: number): boolean {
  if (!latest || !latest.at) return false;
  return now - Date.parse(latest.at) > def.maxAgeHours * 3600 * 1000;
}
