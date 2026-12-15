"use client";
import { useEffect, useRef, type CSSProperties } from "react";
import { ADS_ENABLED, ADSENSE_PUB_ID, AD_MIN_CLEARANCE, AD_PLACEMENTS, type AdPlacement } from "../../configurations/ads";

const LABEL_SPACE = 24; // the "Advertisement" line + its gap, inside the reserved height

// Space above and below the slot: AD_MIN_CLEARANCE (RULE 10.1) on both sides, larger than the landing page's
// 44px section rhythm and the game page's 24px. It lives on the <aside>, which is not rendered while ads are
// off, so the page is not one pixel taller then. Below it, a sibling's smaller top margin collapses into it.
const CLEARANCE: CSSProperties = { marginTop: AD_MIN_CLEARANCE, marginBottom: AD_MIN_CLEARANCE };

const labelStyle: CSSProperties = {
  fontSize: 11,
  letterSpacing: 0.5,
  textTransform: "uppercase",
  color: "var(--muted)",
  textAlign: "center",
};

/** One ad unit at a fixed placement (configurations/ads.ts AD_PLACEMENTS). Ads are off: renders nothing at
 *  all (no box, no space). When the owner switches ads on, it reserves the placement's height up front, so
 *  the page never shifts when the ad fills, and carries a visible "Advertisement" label. It loads no
 *  script itself (AdsLoader does, on the same routes) and only asks for an ad once a slot id is set. */
export default function AdSlot({ placement }: { placement: AdPlacement }) {
  if (!ADS_ENABLED || !ADSENSE_PUB_ID) return null;
  return <AdUnit placement={placement} />;
}

function AdUnit({ placement }: { placement: AdPlacement }) {
  const { slotId, minHeight } = AD_PLACEMENTS[placement];
  const requested = useRef(false);

  useEffect(() => {
    if (!slotId || requested.current) return;
    requested.current = true;
    try {
      // Google's documented call: queue one ad request for the <ins> below (the tag takes it over when it loads).
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // The tag reports its own errors; a failed fill leaves the reserved box empty.
    }
  }, [slotId]);

  return (
    <aside
      aria-label="Advertisement"
      style={{ ...CLEARANCE, minHeight, display: "flex", flexDirection: "column", gap: 6, width: "100%" }}
    >
      <span style={labelStyle}>Advertisement</span>
      {slotId ? (
        <ins
          className="adsbygoogle"
          style={{ display: "block", width: "100%", height: minHeight - LABEL_SPACE }}
          data-ad-client={ADSENSE_PUB_ID}
          data-ad-slot={slotId}
        />
      ) : null}
    </aside>
  );
}
