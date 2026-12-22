import { LEGAL } from "../configurations/legal";
import { LegalLink } from "./LegalPage";
import "../styles/LegalChangeNotice.css";

/** Home-page notice of a significant policy change, shown for at least 14 days before it applies (Privacy
 *  section 15, Terms section 12). Server-rendered in normal flow, so it causes no layout shift; it stores nothing and
 *  has no dismiss button; data-nosnippet keeps it out of search results. Outside [noticeFromIso, effectiveIso) it renders nothing. The text describes the
 *  current change: rewrite it with the next one. */
export default function LegalChangeNotice() {
  const { effective, effectiveIso, noticeFromIso } = LEGAL.changeNotice;
  const today = new Date().toISOString().slice(0, 10);
  if (today < noticeFromIso || today >= effectiveIso) return null;

  return (
    <div className="legal-notice" role="note" data-legal-change-notice data-nosnippet>
      <p>
        We are changing our Privacy Policy on {effective}: we will count what happens in the games, with no identifier
        for guests beyond a random per-tab code; signed-in players&apos; events are linked to their account.{" "}
        <LegalLink href="/privacy#changes">Read what changes</LegalLink>
      </p>
    </div>
  );
}
