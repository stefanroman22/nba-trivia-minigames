/** Ads switch (owner decision Q6, 2026-10-27): everything ad-related is built behind one flag that is OFF by
 *  default and OFF in production until the owner sets a launch date. Read through `process.env.NEXT_PUBLIC_*`
 *  directly so Next inlines the values at build time: the footer HTML and the <head> are final on the server.
 *  - `NEXT_PUBLIC_ADS_ENABLED`: only the exact string "true" switches ads on; unset or anything else is off.
 *  - `NEXT_PUBLIC_ADSENSE_PUB_ID`: the AdSense publisher id ("ca-pub-..."); unset = no ads.txt, no account meta. */
export const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";
export const ADSENSE_PUB_ID = process.env.NEXT_PUBLIC_ADSENSE_PUB_ID ?? "";

/** The only places an ad slot may appear (components/ads/AdSlot.tsx), and the routes AdsLoader mounts on:
 *  "/" and the game pages. Never above the game (.stage-col), inside the stage (.stage-shell), between
 *  rounds or over a result.
 *  - `landing`: the home page, between the games grid (#games-grid) and the leaderboard (#leaderboard).
 *  - `game`: a game page, below the whole game area (after the stage and the Multiplayer card).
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
