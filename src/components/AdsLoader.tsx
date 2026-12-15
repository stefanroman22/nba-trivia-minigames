"use client";
import { useEffect } from "react";
import { ensureAdsTag } from "../configurations/ads";

/** Loads Google's AdSense tag (which carries Google's privacy message) once per page load. The home page and
 *  the game pages (the routes with ad slots) mount it only when NEXT_PUBLIC_ADS_ENABLED is "true" and a
 *  publisher id is set, so with the flag off (the production default) neither this chunk nor any Google
 *  request exists. Renders nothing: the slots are components/ads/AdSlot.tsx, and ensureAdsTag sets the
 *  non-personalised flag before the tag exists, so before any of them asks for an ad. */
export default function AdsLoader({ pubId }: { pubId: string }) {
  useEffect(() => {
    ensureAdsTag(pubId);
  }, [pubId]);
  return null;
}
