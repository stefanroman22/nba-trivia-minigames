import { playableGames } from "../utils/GameUtils";
import { legalLinks } from "../constants/legals";
import { SITE_NAME } from "../configurations/site";
import { LEGAL } from "../configurations/legal";
import { ADS_ENABLED, ADSENSE_PUB_ID } from "../configurations/ads";
import AppLink from "./AppLink";
import { LayoutFade } from "./motion/PageFade";
import FeedbackButton from "./FeedbackButton";
import PrivacySettingsButton from "./PrivacySettingsButton";
import "../styles/SiteFooter.css";

/** Site-wide footer: real links to every game and the legal pages (crawlable internal links)
 *  and the non-affiliation line. Server-rendered; inside Providers for its links (AppLink) and its fade:
 *  it sits outside template.tsx, so LayoutFade makes it leave and arrive with the page. */
export default function SiteFooter() {
  return (
    <LayoutFade>
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <p className="font-display site-footer-name">{SITE_NAME}</p>
          <p className="site-footer-note">
            Free NBA trivia games. Not affiliated with or endorsed by the NBA or any team.
          </p>
          <FeedbackButton />
        </div>
        <nav className="site-footer-col" aria-label="Games">
          <p className="site-footer-head">Games</p>
          <ul>
            {playableGames.map((g) => (
              <li key={g.id}><AppLink href={g.urlPath}>{g.name}</AppLink></li>
            ))}
          </ul>
        </nav>
        <nav className="site-footer-col" aria-label="Legal">
          <p className="site-footer-head">Legal</p>
          <ul>
            {legalLinks.map((item) => (
              <li key={item.href}><AppLink href={item.href}>{item.label}</AppLink></li>
            ))}
            {ADS_ENABLED && ADSENSE_PUB_ID ? <li><PrivacySettingsButton /></li> : null}
            <li><a href={`mailto:${LEGAL.contactEmail}`}>Contact</a></li>
          </ul>
        </nav>
      </div>
      <p className="site-footer-copy">© {new Date().getFullYear()} {SITE_NAME}</p>
    </footer>
    </LayoutFade>
  );
}
