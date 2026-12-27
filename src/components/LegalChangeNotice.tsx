import { LEGAL } from "../configurations/legal";
import { LegalLink } from "./LegalPage";
import "../styles/LegalChangeNotice.css";

/** Home-page notice of a significant policy change (LEGAL.changeNotice), shown for at least 14 days before it applies
 *  (Privacy section 15, Terms section 12). Renders nothing when no change is announced, or outside
 *  [noticeFromIso, effectiveIso). Server-rendered in normal flow, so it causes no layout shift; data-nosnippet keeps it
 *  out of search results. */
export default function LegalChangeNotice() {
  const notice = LEGAL.changeNotice;
  const today = new Date().toISOString().slice(0, 10);
  if (!notice || today < notice.noticeFromIso || today >= notice.effectiveIso) return null;

  return (
    <div className="legal-notice" role="note" data-legal-change-notice data-nosnippet>
      <p>
        We are changing our Privacy Policy on {notice.effective}: {notice.summary}{" "}
        <LegalLink href="/privacy#changes">Read what changes</LegalLink>
      </p>
    </div>
  );
}
