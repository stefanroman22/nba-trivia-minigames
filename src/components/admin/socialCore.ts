/**
 * The Social tab's rules without React or network: New York times (the players are in the US; owner, 2026-12-29)
 * the text as it is copied, and what stands where: posted, scheduled, or waiting for the owner.
 * Pure on purpose, so `npm run test:social-core` can check the clock changes.
 */
import type { Account, ByHand, CompareRow, Mark, Platform, Send, SocialPost, TestRow, Variant } from "./socialApi";

export const ZONE = "America/New_York";
/** Where the owner lives: shown beside a chosen time, never typed. */
const HOME_ZONE = "Europe/Amsterdam";

/* ------------------------------------------------------------------ */
/*  New York time, whatever the browser's own zone is                  */
/* ------------------------------------------------------------------ */
/** A day (YYYY-MM-DD) and a time (HH:MM) on the New York clock: what the date and time fields hold. */
export type Wall = { day: string; time: string };

const clock = (timeZone: string) => new Intl.DateTimeFormat("en-GB", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const WALL = clock(ZONE);
const HOME = clock(HOME_ZONE);

export function toWall(moment: string | number, zone = WALL): Wall {
  const p = Object.fromEntries(zone.formatToParts(new Date(moment)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The moment as ISO with its offset. Null for a time that does not exist (the hour skipped in March); an hour
 *  that comes twice (November) is the first of the two. */
export function fromWall({ day, time }: Wall): string | null {
  for (const offset of ["-04:00", "-05:00"]) {
    const iso = `${day}T${time}:00${offset}`;
    const at = Date.parse(iso);
    if (Number.isNaN(at)) return null;
    const back = toWall(at);
    if (back.day === day && back.time === time) return iso;
  }
  return null;
}

/* Calendar days as plain strings: arithmetic in UTC never meets a clock change. */
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(utc(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** Monday = 0, as in the API's rules. */
export const weekday = (day: string) => (utc(day).getUTCDay() + 6) % 7;
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
/** Every day a Monday-first month grid shows, in whole weeks. */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const start = addDays(first, -weekday(first));
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks = Math.ceil((weekday(first) + Number(last.slice(8))) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "Wed 31 Dec", with the year only when it is more than half a year from today. */
export function fmtDay(day: string, today?: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const far = today && Math.abs(utc(day).getTime() - utc(today).getTime()) > 183 * 86_400_000;
  return `${WEEKDAYS[weekday(day)]} ${d} ${MONTHS[m - 1].slice(0, 3)}${far ? ` ${y}` : ""}`;
}
export const fmtMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
export function fmtMoment(moment: string, now = Date.now()): string {
  const w = toWall(moment);
  return `${fmtDay(w.day, toWall(now).day)}, ${w.time}`;
}
/** The same moment on the owner's own clock: "Wed 30 Dec, 22:00 in Amsterdam". */
export function fmtHome(moment: string, now = Date.now()): string {
  const w = toWall(moment, HOME);
  return `${fmtDay(w.day, toWall(now, HOME).day)}, ${w.time} in Amsterdam`;
}

/** Both clocks in one: "Wed 30 Dec, 16:00 (22:00 in Amsterdam)", with the day there when it is another one. */
export function fmtBoth(moment: string, now = Date.now()): string {
  const home = toWall(moment, HOME);
  return `${fmtMoment(moment, now)} (${home.day === toWall(moment).day ? `${home.time} in Amsterdam` : fmtHome(moment, now)})`;
}

/** Buffer needs this much time before a post goes online. The same as LEAD in backend/social/scheduling.py. */
export const LEAD_MS = 5 * 60_000;
/** A typed day and time as a moment, or what is wrong with it. `from`: it can't be earlier than 5 minutes after this. */
export function readMoment(when: Wall, from?: number): { at: string; problem: null } | { at: null; problem: string } {
  const wrong = (problem: string) => ({ at: null, problem });
  if (!when.day || !when.time) return wrong("Choose a day and a time first.");
  const at = fromWall(when);
  if (!at) return wrong("This time does not exist on that day, because the clock goes forward. Choose another time.");
  if (from !== undefined && Date.parse(at) < from + LEAD_MS) return wrong("Choose a time at least 5 minutes from now.");
  return { at, problem: null };
}

/** The next moments a platform's rules suggest, soonest first. */
export function suggestTimes(times: { days: number[]; time: string }[], now: number, count = 3): Wall[] {
  const today = toWall(now).day;
  const out: Wall[] = [];
  for (let i = 0; i < 15 && out.length < count; i++) {
    const day = addDays(today, i);
    const ofDay = [...new Set(times.filter((t) => t.days.includes(weekday(day))).map((t) => t.time))].sort();
    for (const time of ofDay) {
      const iso = fromWall({ day, time });
      if (iso && Date.parse(iso) > now && out.length < count) out.push({ day, time });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Text                                                               */
/* ------------------------------------------------------------------ */
/** Characters as the server counts them: whole code points, without the space around the text. */
export const countChars = (text: string) => [...text.trim()].length;

/** "#nba, trivia" -> ["#nba", "#trivia"] */
export function parseTags(raw: string): string[] {
  return raw.split(/[\s,]+/).map((t) => t.replace(/^#+/, "")).filter(Boolean).map((t) => `#${t}`);
}

/** What "Copy text" puts on the clipboard: hashtags on the same line after one line of text, else under it. */
export function composeText(platform: string, text: string, tags: string[]): string {
  const body = text.trim();
  if (!body || !tags.length) return body || tags.join(" ");
  // X counts every character, so no empty line there.
  const gap = !body.includes("\n") ? " " : platform === "x" ? "\n" : "\n\n";
  return body + gap + tags.join(" ");
}

/** "TikTok, Instagram and Facebook" */
export const andList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The words of one platform as the server keeps them. */
export type Wording = { text: string; title: string; hashtags: string[] };
export const sameWords = (a: Wording, b: Wording) =>
  a.text.trim() === b.text.trim() && a.title.trim() === b.title.trim() && a.hashtags.join(" ") === b.hashtags.join(" ");

/** A typed count: "12,345" and "12.345" are 12345, "" is 0, anything else is null. */
export function parseCount(raw: string): number | null {
  const plain = raw.trim().replace(/[.,\s](?=\d{3}(\D|$))/g, "");
  if (!plain) return 0;
  return /^\d{1,10}$/.test(plain) ? Number(plain) : null;
}

/** A typed percentage: "31", "31.5", "31,5" and "31%". "" is null (taken off), anything else is NaN. */
export function parsePercent(raw: string, max = 100): number | null {
  const plain = raw.trim().replace(/\s*%$/, "").replace(",", ".");
  if (!raw.trim()) return null;
  return /^\d{1,4}(\.\d{1,2})?$/.test(plain) && Number(plain) <= max ? Number(plain) : NaN;
}

/* ------------------------------------------------------------------ */
/*  Statistics: a post against our own normal                          */
/* ------------------------------------------------------------------ */
/** The percentages only the platform's own app shows, and where. The same names as BY_HAND in backend/social/api.py. */
export const HAND: Partial<Record<Platform, { where: string; numbers: { name: string; label: string; max?: number }[] }>> = {
  instagram: { where: "In the app: the Reel, View insights.", numbers: [{ name: "skip", label: "Left in 3 s" }] },
  // A Short that plays again counts on: more than 100% viewed is possible.
  shorts: { where: "In YouTube Studio: the Short, Analytics.", numbers: [{ name: "stayed", label: "Stayed to watch" }, { name: "viewed", label: "Percent viewed", max: 1000 }] },
  tiktok: { where: "In the app: the video, Analytics.", numbers: [{ name: "full", label: "Watched in full" }] },
};
/** "Left in 3 s: 31%", for each one that was typed in. */
export const percentLines = (platform: Platform, typed: ByHand) =>
  (HAND[platform]?.numbers ?? []).flatMap(({ name, label }) => (typeof typed[name] === "number" ? [`${label}: ${typed[name]}%`] : []));

/** Why there are no views at `day` days after posting. The same days as EARLY and WEEK in backend/social/compare.py. */
export const whyNoViews = (day: 2 | 7, posted: string, today: string) =>
  (utc(today).getTime() - utc(posted).getTime()) / 86_400_000 < day ? "too early" : `no numbers of day ${day}`;
/** "2.0x normal", or why it can't be said. */
export function againstNormal(r: Pick<CompareRow, "week" | "normal" | "times">, posted: string, today: string): { text: string | null; why: string } {
  if (r.times !== null) return { text: `${r.times.toFixed(1)}x normal`, why: "" };
  return { text: null, why: r.week === null ? whyNoViews(7, posted, today) : r.normal === null ? "no normal yet" : "normal is 0" };
}
/** What the test says, in one sentence. */
export const testWords = ({ state, better }: Pick<TestRow, "state" | "better">, perSide: number) =>
  state === "running" ? `No answer before ${perSide} posts each.` : state === "same" ? "No difference seen." : state === "leaning" ? `Leaning to ${better}.` : `Probably ${better}.`;

/* ------------------------------------------------------------------ */
/*  Where a post stands                                                */
/* ------------------------------------------------------------------ */
/** A draft that lives in Buffer: only Buffer can change its text. */
export const isBufferDraft = (v: Variant) => v.status === "draft" && v.in_buffer;
/** Can its text be changed here? Not while Buffer has the post, and not once it is online. */
export const isWritable = (v: Variant) => (v.status === "draft" && !v.in_buffer) || v.status === "planned" || v.status === "failed";
/** Its time has come, so Buffer is putting it online. A minute early: "Post now" sets the server's time, and the clock
 *  of this computer can be behind it. No time that close can be chosen, so nothing else falls in that minute. */
export const isBeingPosted = (v: Variant, now: number) => v.status === "scheduled" && !!v.planned_at && Date.parse(v.planned_at) <= now + 60_000;
/** What the panel shows for a platform: a planned post whose time has passed is "late". */
export const markOf = (v: Variant, now: number): Mark =>
  v.status === "planned" && v.planned_at && Date.parse(v.planned_at) <= now ? "late"
    : isBeingPosted(v, now) ? "posting" : isBufferDraft(v) ? "buffer" : v.status;

/** Can Buffer post this kind of post on this platform? The same rules as backend/social/scheduling.py. */
export const suits = (post: SocialPost, platform: Platform) =>
  post.kind === "video" || (post.kind === "image" ? platform !== "shorts" : !["tiktok", "instagram", "shorts"].includes(platform));
const byBuffer = (post: SocialPost, platform: Platform, connected: Account[]) =>
  suits(post, platform) && connected.some((c) => c.platform === platform && c.ok);

/** A platform in the "Post or schedule" window. `why`: what stands in the way, when it can't go now. */
export type Offer = { variant: Variant; why: string | null };

/** What the window offers: the platforms Buffer can post to that are not online, not being posted and not skipped, and those
 *  the owner posts by hand. `unsaved`: its text is typed but not checked yet. `busy`: it is on its way to Buffer. */
export function offersOf(post: SocialPost, connected: Account[], now: number,
  { unsaved, busy, uploading = false }: { unsaved?: (v: Variant) => boolean; busy?: (v: Variant) => boolean; uploading?: boolean } = {},
): { offers: Offer[]; byHand: Platform[] } {
  const open = post.variants.filter((v) => v.status !== "posted" && v.status !== "skipped" && !isBeingPosted(v, now) && suits(post, v.platform));
  const account = (v: Variant) => connected.find((c) => c.platform === v.platform);
  const why = (v: Variant): string | null => {
    if (busy?.(v)) return "Being sent";
    if (!account(v)?.ok) return "Buffer lost this account";
    if (!isWritable(v)) return null; // Buffer checked its own post
    if (uploading) return `The ${post.kind} is still uploading`;
    if (post.kind !== "text" && !post.has_media) return `Add the ${post.kind} first`;
    if (unsaved?.(v) || !v.errors.length) return null;
    return v.text.trim() ? `Fix the text: ${v.errors[0]}` : "No text yet";
  };
  return {
    offers: open.filter(account).map((variant) => ({ variant, why: why(variant) })),
    byHand: open.filter((v) => !account(v)).map((v) => v.platform),
  };
}

/** What is ticked when the window opens: the one it was opened for, else everything that has no time yet. */
export function preselect(offers: Offer[], only?: Platform): Platform[] {
  const ready = offers.filter((o) => !o.why).map((o) => o.variant);
  const waiting = ready.filter((v) => v.status !== "scheduled");
  return (only ? ready.filter((v) => v.platform === only) : waiting.length ? waiting : ready).map((v) => v.platform);
}

/** What one platform's row says after the press. `failed`: it did not go out. `running`: this changes by itself. */
export function resultOf(v: Variant, sent: Send | undefined, kind: string, now: number): { mark: Mark; text: string; failed: boolean; running: boolean } {
  const say = (mark: Mark, text: string, more = {}) => ({ mark, text, failed: false, running: false, ...more });
  if (sent?.step === "sending") return say("posting", "Sending…", { running: true });
  if (sent?.step === "preparing") return say("posting", `Preparing ${kind}…`, { running: true });
  if (v.status === "posted") return say("posted", "Online");
  if (sent?.step === "refused" || v.status === "failed") return say("failed", `Failed: ${((sent?.step === "refused" && sent.error) || v.error || "no reason given").replace(/^Buffer refused: /, "")}`, { failed: true });
  if (isBeingPosted(v, now) || sent?.step === "posting")
    return sent?.step === "slow" ? say("posting", "Being posted. This can take a few minutes more.") : say("posting", "Being posted", { running: sent?.step === "posting" });
  if (v.status === "scheduled" && v.planned_at) return say("scheduled", `Scheduled for ${fmtBoth(v.planned_at, now)}`);
  return say(markOf(v, now), "Not sent", { failed: true });
}

/** Why a platform waits for the owner:
 *  failed: it did not go online. reconnect: scheduled, but Buffer lost the account. late: the owner's own plan has passed.
 *  now: elsewhere it is online and here the owner posts it. buffer: a draft in Buffer without a time.
 *  unplanned: Buffer can post it, but it has no time while the others do. soon: the owner posts it when the others go online. */
export type NeedKind = "failed" | "reconnect" | "late" | "now" | "buffer" | "unplanned" | "soon";
export type Need = {
  kind: NeedKind;
  post: SocialPost;
  variant: Variant;
  /** The moment it is about: its own time, or when the first of the others goes online. */
  at: string | null;
  /** Where the post is online already. */
  online: Platform[];
};
const NEED_ORDER: NeedKind[] = ["failed", "reconnect", "late", "now", "buffer", "unplanned", "soon"];

/** Everything that waits for the owner, the most pressing first. */
export function needsOf(posts: SocialPost[], connected: Account[], now: number): Need[] {
  const lost = new Set(connected.filter((c) => !c.ok).map((c) => c.platform));
  const needs = posts.flatMap((post) => {
    const online = post.variants.filter((v) => v.status === "posted").map((v) => v.platform);
    const coming = post.variants.filter((v) => v.status === "scheduled" && v.planned_at).map((v) => v.planned_at as string)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return post.variants.flatMap((variant): Need[] => {
      const need = (kind: NeedKind, at = variant.planned_at): Need[] => [{ kind, post, variant, at, online }];
      if (variant.status === "failed") return need("failed");
      if (variant.status === "scheduled") return lost.has(variant.platform) ? need("reconnect") : [];
      if (variant.status === "planned") return markOf(variant, now) === "late" ? need("late") : [];
      if (variant.status !== "draft") return [];
      if (variant.in_buffer) return need("buffer", null);
      if (!variant.text.trim() || !(online.length || coming.length)) return [];
      if (byBuffer(post, variant.platform, connected)) return need("unplanned", coming[0] ?? null);
      return online.length ? need("now", null) : need("soon", coming[0]);
    });
  });
  const time = (n: Need) => (n.at ? Date.parse(n.at) : 0);
  return needs.sort((a, b) => NEED_ORDER.indexOf(a.kind) - NEED_ORDER.indexOf(b.kind) || time(a) - time(b));
}

/** One line of a post's card: a state in words and the platforms it is true for. No platforms: true for all of them. */
export type StateLine = { mark: Mark; text: string; platforms: Platform[] };

export function stateLines(post: SocialPost, connected: Account[], now: number): StateLine[] {
  const lines = post.variants.filter((v) => v.status !== "skipped").map((v) => {
    const mark = markOf(v, now);
    const mine = !byBuffer(post, v.platform, connected);
    const when = v.planned_at ? ` ${fmtBoth(v.planned_at, now)}` : "";
    const [rank, text]: [number, string] = mark === "failed" ? [0, "Failed"]
      : mark === "late" ? [1, "Not posted yet"]
        : mark === "posting" ? [1.5, "Being posted"]
          : mark === "scheduled" ? [2, `Scheduled${when}`]
            : mark === "planned" ? [3, `${mine ? "You post" : "Planned"}${when}`]
              : mark === "buffer" ? [4, "Draft in Buffer"]
                : mark === "posted" ? [5, "Posted"]
                  : mine && v.text.trim() ? [6, "You post"] : [7, "Not planned"];
    return { mark, text, platform: v.platform, rank, at: rank === 2 || rank === 3 ? Date.parse(v.planned_at ?? "") || 0 : 0 };
  }).sort((a, b) => a.rank - b.rank || a.at - b.at);
  const out: StateLine[] = [];
  for (const { mark, text, platform } of lines) {
    const same = out.find((l) => l.text === text);
    if (same) same.platforms.push(platform);
    else out.push({ mark, text, platforms: [platform] });
  }
  if (out.length === 0) return [{ mark: "skipped", text: "Skipped", platforms: [] }];
  return out.length === 1 && out[0].text === "Not planned" ? [{ ...out[0], platforms: [] }] : out;
}
