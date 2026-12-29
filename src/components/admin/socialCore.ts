/**
 * The Social tab's rules without React or network: New York times (the players are in the US; owner, 2026-12-29)
 * and the text as it is copied.
 * Pure on purpose, so `npm run test:social-core` can check the clock changes.
 */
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

/** A typed count: "12,345" and "12.345" are 12345, "" is 0, anything else is null. */
export function parseCount(raw: string): number | null {
  const plain = raw.trim().replace(/[.,\s](?=\d{3}(\D|$))/g, "");
  if (!plain) return 0;
  return /^\d{1,10}$/.test(plain) ? Number(plain) : null;
}
