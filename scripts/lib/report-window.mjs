// The daily owner report's window, in the owner's time zone (config report.timeZone / report.at). Pure, no I/O.
// The window ends at the latest report time that is not in the future and starts 24 h of wall-clock time earlier, so a
// trigger that fires late (GitHub's schedule) or early (a manual run) still names the right day, and the duplicate
// guard in scripts/slack.mjs can match on that day.

const parts = (date, timeZone) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour), mm: Number(p.minute) };
};

/** The UTC instant at which the wall clock in `timeZone` reads y-m-d hh:mm (DST-correct; a skipped hour moves forward). */
export function zonedToUtc(y, m, d, hh, mm, timeZone) {
  let t = Date.UTC(y, m - 1, d, hh, mm);
  for (let i = 0; i < 3; i += 1) {
    const p = parts(new Date(t), timeZone);
    const diff = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Date.UTC(y, m - 1, d, hh, mm);
    if (!diff) break;
    t -= diff;
  }
  return new Date(t);
}

/**
 * @param {Date} now
 * @param {{ timeZone?: string, at?: string }} [o] at: "HH:MM" local
 * @returns {{ start: Date, end: Date, day: string, label: string }} day: "2026-12-07" (local date of `end`); label: "Mon 7 Dec"
 */
export function reportWindow(now, { timeZone = "Europe/Amsterdam", at = "17:30" } = {}) {
  const [hh, mm] = at.split(":").map(Number);
  const p = parts(now, timeZone);
  let end = zonedToUtc(p.y, p.m, p.d, hh, mm, timeZone);
  if (end > now) {
    const y = parts(new Date(end.getTime() - 24 * 3600_000), timeZone); // yesterday's date, whatever the DST step
    end = zonedToUtc(y.y, y.m, y.d, hh, mm, timeZone);
  }
  const e = parts(end, timeZone);
  const prev = parts(new Date(end.getTime() - 20 * 3600_000), timeZone);
  const start = zonedToUtc(prev.y, prev.m, prev.d, hh, mm, timeZone);
  const day = `${e.y}-${String(e.m).padStart(2, "0")}-${String(e.d).padStart(2, "0")}`;
  const label = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short" }).format(end).replace(",", "");
  return { start, end, day, label };
}
