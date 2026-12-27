// Guards the legal pages' facts (src/configurations/legal.ts):
//   - FAILS if the terms version there differs from the one the backend stamps on sign-ups
//     (backend/users/consent.py), because acceptances would then point at the wrong document;
//   - FAILS if the hand-kept dates disagree: `updated` / UPDATED_ISO / the version's date, `effective` /
//     `effectiveIso`, or a home-page notice window shorter than 15 days (the pages promise at least 14).
//     `changeNotice: null` means no change is announced, so there is no window to check;
//   - WARNS (does not fail) while the operator identity is still empty, which must be filled in
//     before the service is promoted to production at scale.
//   npm run check:legal
import { readFileSync } from "node:fs";

const legal = readFileSync(new URL("../src/configurations/legal.ts", import.meta.url), "utf8");
const consent = readFileSync(new URL("../backend/users/consent.py", import.meta.url), "utf8");

const field = (name) => legal.match(new RegExp(`${name}:\\s*"([^"]*)"`))?.[1] ?? null;
const frontVersion = field("version");
const backVersion = consent.match(/TERMS_VERSION\s*=\s*"([^"]+)"/)?.[1] ?? null;

let failed = false;
if (!frontVersion || frontVersion !== backVersion) {
  console.error(`check-legal: terms version mismatch: legal.ts says ${frontVersion}, consent.py says ${backVersion}`);
  failed = true;
} else {
  console.log(`check-legal: terms version ${frontVersion} matches the backend`);
}

// A field's ISO date, written either as a string or as the UPDATED_ISO constant.
const updatedIso = legal.match(/const UPDATED_ISO\s*=\s*"([^"]*)"/)?.[1] ?? null;
const isoField = (name) => (new RegExp(`\\b${name}:\\s*UPDATED_ISO\\b`).test(legal) ? updatedIso : field(name));
/** "2027-01-06" -> its UTC time, or NaN when it is missing or not a real day. */
const dayTime = (iso) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(iso ?? "") ? Date.parse(`${iso}T00:00:00Z`) : NaN;
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso ? NaN : t;
};
/** "2027-01-06" -> "6 January 2027", the way the pages write dates. */
const display = (iso) => {
  const t = dayTime(iso);
  return Number.isNaN(t) ? null : new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};
const MIN_NOTICE_DAYS = 15;
const effectiveIso = isoField("effectiveIso");
const noticeFromIso = isoField("noticeFromIso");
const announced = !/^\s*changeNotice:\s*null\b/m.test(legal);
const noticeDays = (dayTime(effectiveIso) - dayTime(noticeFromIso)) / 86_400_000;
const dateProblems = [
  [display(updatedIso) !== null && field("updated") === display(updatedIso), `updated "${field("updated")}" is not UPDATED_ISO ${updatedIso}`],
  [isoField("updatedIso") === updatedIso, `updatedIso ${isoField("updatedIso")} is not UPDATED_ISO ${updatedIso}`],
  [frontVersion?.startsWith(`${updatedIso}.`), `version ${frontVersion} does not start with UPDATED_ISO ${updatedIso}`],
  [!announced || display(effectiveIso) !== null && field("effective") === display(effectiveIso), `changeNotice.effective "${field("effective")}" is not effectiveIso ${effectiveIso}`],
  [!announced || noticeDays >= MIN_NOTICE_DAYS, `the notice runs ${noticeDays} days (${noticeFromIso} to ${effectiveIso}); it needs at least ${MIN_NOTICE_DAYS}`],
].filter(([ok]) => !ok);
for (const [, why] of dateProblems) console.error(`check-legal: ${why}`);
if (dateProblems.length) failed = true;
else console.log(`check-legal: dates agree, ${announced ? `notice window ${noticeDays} days (${noticeFromIso} to ${effectiveIso})` : "no change announced"}`);

const missing = ["operatorName", "operatorAddress", "country"].filter((name) => !field(name));
if (missing.length) {
  console.warn(`check-legal: WARNING: legal.ts is missing ${missing.join(", ")}. Fill them in before promoting to production (see docs/legal/OPEN_ITEMS.md).`);
}

process.exit(failed ? 1 : 0);
