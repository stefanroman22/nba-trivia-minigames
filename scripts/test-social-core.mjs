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

// A typed moment: complete, existing, and far enough ahead when Buffer has to post it.
assert.equal(c.readMoment({ day: "2026-12-30", time: "" }).problem, "Choose a day and a time first.");
assert.match(c.readMoment({ day: "2027-03-14", time: "02:30" }).problem, /does not exist/);
assert.match(c.readMoment({ day: "2026-12-29", time: "18:34" }, now).problem, /at least 5 minutes/);
assert.equal(c.readMoment({ day: "2026-12-29", time: "18:35" }, now).at, "2026-12-29T18:35:00-05:00");
assert.equal(c.readMoment({ day: "2026-12-29", time: "18:34" }).problem, null);

assert.equal(c.andList(["TikTok"]), "TikTok");
assert.equal(c.andList(["TikTok", "Instagram", "X"]), "TikTok, Instagram and X");
const said = { text: "Hi", title: "", hashtags: ["#a"] };
assert.ok(c.sameWords(said, { ...said, text: " Hi " }));
assert.ok(!c.sameWords(said, { ...said, hashtags: [] }));

// Being posted: its time has come. Every place says so, and it is not offered again.
const going = { ...scheduled, planned_at: new Date(now).toISOString() };
const goingOut = post({ tiktok: going, instagram: scheduled, facebook: draft });
assert.deepEqual(goingOut.variants.map((v) => c.isBeingPosted(v, now)), [true, false, false]);
assert.ok(c.isBeingPosted({ ...going, planned_at: new Date(now + 40_000).toISOString() }, now)); // the clock here is behind
assert.equal(c.markOf(goingOut.variants[0], now), "posting");
assert.deepEqual(card(goingOut).slice(0, 2), ["Being posted: tiktok", "Scheduled Wed 30 Dec, 16:00 (22:00 in Amsterdam): instagram"]);

// What the window offers, and why not.
const offer = (p, connected = accounts, more) => {
  const { offers, byHand } = c.offersOf(p, connected, now, more);
  return [...offers.map((o) => `${o.variant.platform}${o.why ? ` (${o.why})` : ""}`), ...byHand.map((x) => `${x} by hand`)];
};
const full = (states, more) => ({ ...post(states), has_media: true, ...more });
const fine = { ...draft, errors: [] };
const drafted = { ...fine, in_buffer: true };
assert.deepEqual(offer(full({ tiktok: drafted, instagram: { ...scheduled, errors: [] }, shorts: fine, facebook: fine, x: { status: "posted" }, linkedin: skipped })),
  ["tiktok", "instagram", "shorts by hand", "facebook by hand"]);
assert.deepEqual(offer(full({ tiktok: { ...going, errors: [] }, instagram: { status: "posted" } })), []);
const late = full({ tiktok: { ...scheduled, planned_at: EARLIER, errors: [] } });
assert.deepEqual(offer(late), []); // its time has passed: Buffer can still be posting it
assert.deepEqual(offer(full({ tiktok: { ...fine, errors: ["3 hashtags too many"] }, instagram: { ...fine, text: "", errors: ["no text"] } })),
  ["tiktok (Fix the text: 3 hashtags too many)", "instagram (No text yet)"]);
assert.deepEqual(offer(full({ tiktok: { ...fine, errors: ["old"] } }), accounts, { unsaved: () => true }), ["tiktok"]); // checked when it is saved
assert.deepEqual(offer(full({ tiktok: fine }, { has_media: false })), ["tiktok (Add the video first)"]);
assert.deepEqual(offer(full({ tiktok: fine, instagram: drafted }), accounts, { uploading: true }), ["tiktok (The video is still uploading)", "instagram"]);
assert.deepEqual(offer(full({ tiktok: fine }), accounts, { busy: () => true }), ["tiktok (Being sent)"]);
assert.deepEqual(offer(full({ tiktok: drafted, instagram: drafted }), [accounts[0], { ...accounts[1], ok: false }]), ["tiktok", "instagram (Buffer lost this account)"]);
assert.deepEqual(offer(full({ tiktok: fine, facebook: fine }, { kind: "text" })), ["facebook by hand"]);

// Ticked at the start: the one it was opened for, else what has no time yet, else all.
const ticked = (p, only) => c.preselect(c.offersOf(p, accounts, now).offers, only);
const mix = full({ tiktok: drafted, instagram: { ...scheduled, errors: [] } });
assert.deepEqual([ticked(mix), ticked(mix, "instagram")], [["tiktok"], ["instagram"]]);
assert.deepEqual(ticked(full({ tiktok: { ...scheduled, errors: [] }, instagram: { ...scheduled, errors: [] } })), ["tiktok", "instagram"]);

// The row of one platform after the press.
const after = (v, step, error = null) => { const r = c.resultOf({ error: "", url: "", ...v }, step && { step, error }, "video", now); return `${r.text}${r.failed ? " !" : ""}${r.running ? " ~" : ""}`; };
assert.equal(after(drafted, "sending"), "Sending… ~");
assert.equal(after(drafted, "preparing"), "Preparing video… ~");
assert.equal(after(going, "posting"), "Being posted ~");
assert.equal(after(going, "slow"), "Being posted. This can take a few minutes more.");
assert.equal(after(posted, "done"), "Online");
assert.equal(after(scheduled, "done"), "Scheduled for Wed 30 Dec, 16:00 (22:00 in Amsterdam)");
assert.equal(after({ status: "failed", error: "Too long" }, "done"), "Failed: Too long !");
assert.equal(after(drafted, "refused", "Buffer refused: no"), "Failed: no !");

// A typed percentage. Empty takes it off.
assert.deepEqual(["31", "31.5", " 31% ", "31,5 %", "0", "", "100"].map((x) => c.parsePercent(x)), [31, 31.5, 31, 31.5, 0, null, 100]);
assert.deepEqual(["abc", "-3", "%", "101", "1.234", "3 1"].map((x) => c.parsePercent(x)), [NaN, NaN, NaN, NaN, NaN, NaN]);
assert.equal(c.parsePercent("112", 1000), 112);
assert.deepEqual(c.percentLines("shorts", { day: "2026-12-29", viewed: 81.5, stayed: 0 }), ["Stayed to watch: 0%", "Percent viewed: 81.5%"]);
assert.deepEqual([c.percentLines("tiktok", {}), c.percentLines("linkedin", { full: 3 })], [[], []]);

// A post against our normal, and why not.
const vs = (week, normal, times, posted = "2026-12-01") => { const r = c.againstNormal({ week, normal, times }, posted, "2026-12-29"); return r.text ?? r.why; };
assert.deepEqual([vs(800, 400, 2), vs(50, 400, 0.1), vs(800, null, null), vs(8, 0, null), vs(null, 400, null), vs(null, 400, null, "2026-12-23")],
  ["2.0x normal", "0.1x normal", "no normal yet", "normal is 0", "no numbers of day 7", "too early"]);
assert.deepEqual(["2026-12-28", "2026-12-27"].map((d) => c.whyNoViews(2, d, "2026-12-29")), ["too early", "no numbers of day 2"]);
assert.deepEqual([["running", null], ["same", null], ["leaning", "A"], ["probably", "B"]].map(([state, better]) => c.testWords({ state, better }, 10)),
  ["No answer before 10 posts each.", "No difference seen.", "Leaning to A.", "Probably B."]);
console.log("social core ok");
