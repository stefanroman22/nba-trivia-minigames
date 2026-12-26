/** The day the current version of the legal pages was published, as ISO. */
const UPDATED_ISO = "2026-12-26";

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
  /* ⚠ PROMOTION STEP: on the day the production frontend is promoted, set updated and UPDATED_ISO to that day
   * (+ the version here AND in backend/users/consent.py) and changeNotice.effective/effectiveIso to at least
   * 15 days later (so the notice is up for 14 full days whatever the hour); `npm run check:legal` fails if these
   * dates disagree. Promote the backend + relay no earlier than `effective`, or record an owner waiver. See
   * docs/legal/OPEN_ITEMS.md and the promote-to-prod runbook. The values below assume publication on 2026-12-26. */
  /** Must equal TERMS_VERSION in backend/users/consent.py (checked by `npm run check:legal`). */
  version: "2026-12-26.1",
  updated: "26 December 2026",
  /** The same date as ISO, for the sitemap. */
  updatedIso: UPDATED_ISO,
  /** When a significant change applies to existing accounts (Terms section 12, Privacy section 15).
   *  Accounts created from `updated` on accept the new version at sign-up; older accounts from `effective`.
   *  The home-page notice (components/LegalChangeNotice.tsx) shows from `noticeFromIso` until the day before
   *  `effectiveIso`; its text describes this change, so rewrite it for the next one (docs/legal/RUNBOOKS.md F). */
  changeNotice: {
    effective: "10 January 2027",
    /** The same date as `effective`, as ISO. */
    effectiveIso: "2027-01-10",
    noticeFromIso: UPDATED_ISO,
  },
  /** The age the Terms require for an account. The app does not check it (owner decision 2026-10-11). */
  minimumAge: 13,
} as const;
