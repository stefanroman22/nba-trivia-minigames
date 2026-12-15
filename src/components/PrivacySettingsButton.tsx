"use client";
import { ADSENSE_PUB_ID, ensureAdsTag } from "../configurations/ads";

/** Footer control that reopens Google's privacy message (its consent "revocation" message), so a visitor can
 *  change their ad and cookie choice at any time, on every page. SiteFooter renders it only when ads are
 *  switched on and a publisher id is set. Most pages (legal, profile, leaderboard) load no ad code, so the
 *  click itself adds Google's tag (which carries the privacy message) when it is not on the page yet; nothing
 *  is loaded at mount. */
export default function PrivacySettingsButton() {
  const open = () => {
    if (ADSENSE_PUB_ID) ensureAdsTag(ADSENSE_PUB_ID);
    // Google's documented call; a closure so it also works when the message script loads after the click.
    window.googlefc?.callbackQueue?.push(() => window.googlefc?.showRevocationMessage?.());
  };
  return (
    <button type="button" className="site-footer-btn" onClick={open}>
      Privacy and cookie settings
    </button>
  );
}
