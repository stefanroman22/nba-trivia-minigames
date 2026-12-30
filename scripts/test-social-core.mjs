// The Social tab's times and texts (src/components/admin/socialCore.ts). npm run test:social-core
import assert from "node:assert/strict";
import * as c from "../src/components/admin/socialCore.ts";

// New York time. Winter and summer, there and back.
assert.equal(c.fromWall({ day: "2026-12-31", time: "19:00" }), "2026-12-31T19:00:00-05:00");
assert.equal(c.fromWall({ day: "2027-07-01", time: "19:00" }), "2027-07-01T19:00:00-04:00");
assert.deepEqual(c.toWall("2027-01-01T04:30:00Z"), { day: "2026-12-31", time: "23:30" });
// 14 March 2027: 02:00 to 03:00 does not exist. 7 November 2027: 01:30 comes twice, the first is meant.
assert.equal(c.fromWall({ day: "2027-03-14", time: "02:30" }), null);
assert.equal(c.fromWall({ day: "2027-03-14", time: "03:00" }), "2027-03-14T03:00:00-04:00");
assert.equal(c.fromWall({ day: "2027-11-07", time: "01:30" }), "2027-11-07T01:30:00-04:00");
// The same moment in Amsterdam: 6 hours later, 5 between the two clock changes, and maybe the next day.
const seen = Date.parse("2026-12-29T17:30:00Z");
assert.equal(c.fmtHome("2026-12-30T18:00:00-05:00", seen), "Thu 31 Dec, 00:00 in Amsterdam");
assert.equal(c.fmtHome("2027-03-16T16:00:00-04:00", seen), "Tue 16 Mar, 21:00 in Amsterdam");
assert.equal(c.fromWall({ day: "", time: "10:00" }), null);

// The grid starts on a Monday, covers the month and survives the clock change.
const march = c.monthGrid("2027-03");
assert.equal(march[0], "2027-03-01");
assert.equal(march.length, 35);
assert.equal(new Set(march).size, 35);
assert.equal(c.monthGrid("2027-05")[0], "2027-04-26");
assert.equal(c.addMonths("2026-12", 1), "2027-01");
assert.equal(c.fmtDay("2026-12-30", "2026-12-29"), "Wed 30 Dec");
assert.equal(c.fmtDay("2028-01-05", "2026-12-29"), "Wed 5 Jan 2028");

// Tuesday 29 December 2026, 18:30 in New York: today's 18:00 is over, 21:00 is not.
const now = Date.parse("2026-12-29T23:30:00Z");
const times = [{ days: [1, 2, 3], time: "18:00" }, { days: [1, 2, 3], time: "21:00" }];
assert.deepEqual(c.suggestTimes(times, now), [
  { day: "2026-12-29", time: "21:00" }, { day: "2026-12-30", time: "18:00" }, { day: "2026-12-30", time: "21:00" },
]);

assert.deepEqual(c.parseTags("#NBA, trivia  ##hoops"), ["#NBA", "#trivia", "#hoops"]);
assert.equal(c.composeText("tiktok", "One line. ", ["#a", "#b"]), "One line. #a #b");
assert.equal(c.composeText("instagram", "One\ntwo", ["#a"]), "One\ntwo\n\n#a");
assert.equal(c.composeText("x", "One\ntwo", ["#a"]), "One\ntwo\n#a");
assert.deepEqual(["12,345", "12.345", "1 234 567", "", "7", "1.2K", "1.2", "-4"].map(c.parseCount), [12345, 12345, 1234567, 0, 7, null, null, null]);

// Both clocks: the day is repeated only when it is another day there.
assert.equal(c.fmtBoth("2026-12-30T16:00:00-05:00", now), "Wed 30 Dec, 16:00 (22:00 in Amsterdam)");
assert.equal(c.fmtBoth("2026-12-30T19:00:00-05:00", now), "Wed 30 Dec, 19:00 (Thu 31 Dec, 01:00 in Amsterdam)");

// What waits for the owner, and what a card says.
const LATER = "2026-12-30T21:00:00Z";
const EARLIER = "2026-12-29T21:00:00Z";
const accounts = [{ platform: "tiktok", name: "sq", ok: true }, { platform: "instagram", name: "sq", ok: true }];
let nextId = 1;
const post = (states, kind = "video") => ({
  id: nextId++, title: "Launch", kind,
  variants: Object.entries(states).map(([platform, v]) => ({ id: nextId++, platform, text: "Text", planned_at: null, in_buffer: false, error: "", ...v })),
});
const needs = (p, connected = accounts) => c.needsOf([p].flat(), connected, now).map((n) => `${n.variant.platform} ${n.kind}`);
const card = (p) => c.stateLines(p, accounts, now).map((l) => (l.platforms.length ? `${l.text}: ${l.platforms.join(", ")}` : l.text));
const scheduled = { status: "scheduled", planned_at: LATER, in_buffer: true };
const posted = { status: "posted", in_buffer: true };
const draft = { status: "draft" };
const skipped = { status: "skipped", text: "" };

const inBuffer = post({ tiktok: { ...draft, in_buffer: true }, facebook: draft, linkedin: skipped });
assert.deepEqual(needs(inBuffer), ["tiktok buffer"]); // Facebook waits until the others have a time
assert.deepEqual(card(inBuffer), ["Draft in Buffer: tiktok", "You post: facebook"]);

const coming = post({ tiktok: scheduled, instagram: scheduled, facebook: draft, x: { ...draft, text: " " }, linkedin: skipped });
assert.deepEqual(needs(coming), ["facebook soon"]);
assert.equal(c.needsOf([coming], accounts, now)[0].at, LATER);
assert.deepEqual(card(coming), ["Scheduled Wed 30 Dec, 16:00 (22:00 in Amsterdam): tiktok, instagram", "You post: facebook", "Not planned: x"]);
// Buffer lost the account: that comes first.
assert.deepEqual(needs(coming, [accounts[0], { ...accounts[1], ok: false }]), ["instagram reconnect", "facebook soon"]);

const online = post({ tiktok: posted, instagram: { status: "failed", planned_at: EARLIER, in_buffer: true }, facebook: draft, x: { status: "posted" } });
assert.deepEqual(needs(online), ["instagram failed", "facebook now"]);
assert.deepEqual(c.needsOf([online], accounts, now)[1].online, ["tiktok", "x"]);
assert.deepEqual(card(online), ["Failed: instagram", "Posted: tiktok, x", "You post: facebook"]);

// A platform Buffer can post to is scheduled, not posted by hand; a text can't go to Instagram at all.
assert.deepEqual(needs(post({ tiktok: posted, instagram: draft })), ["instagram unplanned"]);
assert.deepEqual(needs(post({ facebook: { status: "planned", planned_at: EARLIER }, x: { status: "planned", planned_at: LATER } }, "text")), ["facebook late"]);
// Nothing planned anywhere asks nothing, and neither does a post that is done.
assert.deepEqual(needs([post({ tiktok: draft, facebook: draft }), post({ tiktok: posted, facebook: { status: "posted" }, linkedin: skipped })]), []);
assert.deepEqual(card(post({ tiktok: { ...draft, text: "" }, facebook: { ...draft, text: "" } })), ["Not planned"]);
// The most pressing first, over all posts.
assert.deepEqual(needs([coming, inBuffer, online]), ["instagram failed", "facebook now", "tiktok buffer", "facebook soon"]);
console.log("social core ok");
