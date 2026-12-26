/** Ads switch (owner decision Q6, 2026-10-27): everything ad-related is built behind one flag that is OFF by
 *  default and OFF in production until the owner sets a launch date. Read through `process.env.NEXT_PUBLIC_*`
 *  directly so Next inlines the values at build time: the footer HTML and the <head> are final on the server.
 *  - `NEXT_PUBLIC_ADS_ENABLED`: only the exact string "true" switches ads on; unset or anything else is off.
 *  - `NEXT_PUBLIC_ADSENSE_PUB_ID`: the AdSense publisher id ("ca-pub-..."); unset = no ads.txt, no account meta. */
export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";
export const ADSENSE_PUB_ID = process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? "";

/** Minimum distance (px) between an ad slot's box and any control, link, input or drop-down above or below
 *  it, measured in document flow (docs/GAME_DESIGN_CONSTRAINTS.md RULE 10.1, owner decision D9). AdSlot
 *  applies it as its own top and bottom margin, so the space exists only while ads are on. */
export const AD_MIN_CLEARANCE = 150;

/** The only places an ad slot may appear (components/ads/AdSlot.tsx), and the routes AdsLoader mounts on:
 *  "/" and the game pages. This is the approved placement map (RULE 10.1, owner decision D9): one slot per
 *  page, at least AD_MIN_CLEARANCE from every control, link or drop-down, never inside the game shell
 *  (.stage-col / .stage-shell), the result panel, a modal, the nav or the footer link rows, never between
 *  rounds or over a result, and nothing before a game can be played (no pre-roll, no interstitial).
 *  - `landing`: the home page, between two sections: after the games grid (#games-grid), before the
 *    leaderboard (#leaderboard).
 *  - `game`: a game page, below the whole game area (after .game-layout: the stage with its end-of-game
 *    panel, the rail and the Multiplayer card), which also puts it below the how-to-play text (the
 *    instructions modal, opened from the stage title's info button); still inside <main>, above the footer.
 *  `slotId` is the AdSense ad unit id, from env (inlined at build time), empty until the owner creates the
 *  units; `minHeight` (px) is the box reserved while the ad loads, so nothing below it moves when it fills. */
export type AdPlacement = "landing" | "game";
export const AD_PLACEMENTS: Record<AdPlacement, { slotId: string; minHeight: number }> = {
  landing: { slotId: process.env.NEXT_PUBLIC_ADSENSE_SLOT_LANDING ?? "", minHeight: 280 },
  game: { slotId: process.env.NEXT_PUBLIC_ADSENSE_SLOT_GAME ?? "", minHeight: 280 },
};

/** The one id the AdSense tag ever gets on the page, so AdsLoader and the footer's privacy button can never add
 *  it twice. */
export const ADS_SCRIPT_ID = "sq-adsbygoogle";

/** Google's AdSense tag for this publisher. It also carries Google's privacy message (googlefc, the CMP). */
export const adsScriptUrl = (pubId: string) =>
  `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(pubId)}`;

/** Adds the AdSense tag to <head> once per page load. Browser-only: call it from an effect or an event
 *  handler, never at module scope or during render (this module is also imported on the server). AdsLoader
 *  calls it on the routes with ad slots; PrivacySettingsButton calls it on click, so Google's privacy message
 *  also opens on pages without ads. Only reachable while ads are switched on. */
export function ensureAdsTag(pubId: string) {
  // Non-personalised ads for everyone, every country, guests and accounts (owner decision Q1, 2026-10-27:
  // no age data and a young audience, EU GDPR Recital 38 / UK Children's Code). It must be set BEFORE the
  // tag exists, so the very first ad request already carries it.
  const ads: NonNullable<Window["adsbygoogle"]> = window.adsbygoogle || [];
  ads.requestNonPersonalizedAds = 1;
  window.adsbygoogle = ads;
  // The footer's "Privacy and cookie settings" button queues Google's revocation message here.
  const fc: NonNullable<Window["googlefc"]> = window.googlefc || {};
  fc.callbackQueue = fc.callbackQueue || [];
  window.googlefc = fc;
  // The layout survives route changes, and both callers share this id, so the tag is never added twice.
  if (document.getElementById(ADS_SCRIPT_ID)) return;
  const script = document.createElement("script");
  script.id = ADS_SCRIPT_ID;
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = adsScriptUrl(pubId);
  document.head.appendChild(script);
}

/** The globals Google's ad tag and its privacy message (CMP) read. Pushing onto them before the scripts
 *  load is Google's documented pattern; the scripts take the queued values over when they arrive. */
declare global {
  interface Window {
    adsbygoogle?: unknown[] & { requestNonPersonalizedAds?: 0 | 1 };
    googlefc?: { callbackQueue?: Array<() => void>; showRevocationMessage?: () => void };
  }
}
