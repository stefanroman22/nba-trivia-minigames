import { test } from "node:test";
import assert from "node:assert/strict";
import { zonedToUtc, reportWindow } from "./report-window.mjs";

const TZ = "Europe/Amsterdam";

test("17:30 in Amsterdam is 16:30 UTC in winter and 15:30 UTC in summer", () => {
  assert.equal(zonedToUtc(2026, 12, 7, 17, 30, TZ).toISOString(), "2026-12-07T16:30:00.000Z");
  assert.equal(zonedToUtc(2026, 7, 7, 17, 30, TZ).toISOString(), "2026-07-07T15:30:00.000Z");
});

test("a run at report time, or hours late, reports today", () => {
  for (const now of ["2026-12-07T16:30:05Z", "2026-12-07T22:10:00Z", "2026-12-08T09:00:00Z"]) {
    const w = reportWindow(new Date(now), { timeZone: TZ, at: "17:30" });
    assert.equal(w.day, "2026-12-07", now);
    assert.equal(w.start.toISOString(), "2026-12-06T16:30:00.000Z");
    assert.equal(w.end.toISOString(), "2026-12-07T16:30:00.000Z");
    assert.equal(w.label, "Mon 7 Dec");
  }
});

test("a run before report time belongs to yesterday's report", () => {
  const w = reportWindow(new Date("2026-12-07T15:30:00Z"), { timeZone: TZ, at: "17:30" });
  assert.equal(w.day, "2026-12-06");
});

test("the window is 23 or 25 hours across a clock change, never a wrong day", () => {
  const spring = reportWindow(new Date("2027-03-28T16:00:00Z"), { timeZone: TZ, at: "17:30" }); // clocks went forward that morning
  assert.equal(spring.day, "2027-03-28");
  assert.equal((spring.end - spring.start) / 3600_000, 23);
  const autumn = reportWindow(new Date("2026-10-25T17:00:00Z"), { timeZone: TZ, at: "17:30" });
  assert.equal(autumn.day, "2026-10-25");
  assert.equal((autumn.end - autumn.start) / 3600_000, 25);
});
