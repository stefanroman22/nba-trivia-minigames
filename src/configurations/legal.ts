/** The day the current version of the legal pages was published, as ISO. */
const UPDATED_ISO = "2026-12-30";

/** A significant change that is announced but does not apply yet (Terms section 12, Privacy section 15). */
type ChangeNotice = {
  /** When it applies to existing accounts, e.g. "10 January 2027"; new accounts accept it at sign-up. */
  effective: string;
  /** The same date as `effective`, as ISO. */
  effectiveIso: string;
  /** First day of the home-page notice; at least 15 days before `effectiveIso`. */
  noticeFromIso: string;
  /** What changes, in one short sentence: the text of the notice. */
  summary: string;
};

/** Facts the Privacy Policy and Terms state about the operator. Edit them here, nowhere else.
 *
 *  `operatorName`, `operatorAddress` and `country` are REQUIRED by law (EU e-Commerce Directive Art 5,
 *  DSA Arts 11-12, GDPR Art 13(1)(a)); the pages show them, and `npm run check:legal` warns if any is
 *  emptied. */
export const LEGAL = {
  service: "Swish Quest",
  /** Where privacy requests, takedown notices, ban appeals and everything else legal goes. */
  contactEmail: "stefanromanpers@gmail.com",
  /** Full legal name of the person or company running the service. */
  operatorName: "Roman Ioan-Stefan",
  /** Postal address where the operator can be reached. */
  operatorAddress: "Orizontului 7, 407035 Apahida, Cluj County, Romania",
  /** Country whose law governs the Terms, e.g. "Romania". */
  country: "Romania",
  /** Optional: trade-register number, only if the operator registers a business. Empty = not shown. */
  operatorRegistration: "",
  /** Optional: tax ID (CUI), only if the operator registers a business. Empty = not shown. */
  operatorTaxId: "",
  /* ⚠ PROMOTION STEP: on the day the production frontend is promoted, set updated and UPDATED_ISO to that day (+ the
   * version here AND in backend/users/consent.py). Only for a significant change, set changeNotice too, with
   * effective/effectiveIso at least 15 days later (so the notice is up for 14 full days whatever the hour), and
   * promote the backend + relay no earlier than `effective`, or record an owner waiver. `npm run check:legal` fails
   * if these dates disagree. See docs/legal/OPEN_ITEMS.md and the promote-to-prod runbook. */
  /** Must equal TERMS_VERSION in backend/users/consent.py (checked by `npm run check:legal`). */
  version: "2026-12-30.1",
  updated: "30 December 2026",
  /** The same date as ISO, for the sitemap. */
  updatedIso: UPDATED_ISO,
  /** The significant change being announced, or null when there is none. While set, the home page shows a notice
   *  (components/LegalChangeNotice.tsx) from `noticeFromIso` until the day before `effectiveIso` (docs/legal/RUNBOOKS.md F).
   *  Game events were announced on 2026-12-26 and withdrawn on 2026-12-27: docs/legal/GAME_EVENTS_TEXT.md. */
  changeNotice: null as ChangeNotice | null,
  /** The age the Terms require for an account. The app does not check it (owner decision 2026-10-11). */
  minimumAge: 13,
} as const;
