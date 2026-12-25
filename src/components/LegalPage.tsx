import type { ReactNode } from "react";
import { LEGAL } from "../configurations/legal";
import "../styles/LegalTable.css";
import AppLink from "./AppLink";
import LegalHeader from "./LegalHeader";
import LegalPdfButton from "./LegalPdfButton";

/** Long-form page for the privacy policy and terms: the site header on top (so it's part of the app,
 *  not a dead end), one readable column, and a branded PDF download at the end. */
export default function LegalPage({ title, path, children }: { title: string; path: string; children: ReactNode }) {
  return (
    <>
      <LegalHeader />
      <main style={{ background: "var(--bg)", color: "var(--text)", minHeight: "100vh", padding: "2rem 1.25rem 5rem" }}>
        <article style={{ maxWidth: 820, margin: "0 auto", lineHeight: 1.7 }}>
          <h1 style={{ fontSize: "2.25rem", fontWeight: 800, margin: "0.5rem 0 0.25rem" }}>{title}</h1>
          <p style={{ color: "var(--muted)", marginBottom: "2rem" }}>Last updated {LEGAL.updated}</p>
          {/* data-legal-content: what LegalPdfButton reads to build the PDF (the page is the single source). */}
          <div data-legal-content style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>{children}</div>
          <LegalPdfButton title={title} path={path} />
        </article>
      </main>
    </>
  );
}

export const LegalHeading = ({ children, id }: { children: ReactNode; id?: string }) => (
  <h2 id={id} style={{ scrollMarginTop: 76, fontSize: "1.3rem", fontWeight: 700, marginTop: "1.5rem", color: "var(--text)" }}>{children}</h2>
);

export const LegalList = ({ children }: { children: ReactNode }) => (
  <ul style={{ paddingLeft: "1.25rem", display: "flex", flexDirection: "column", gap: "0.5rem", listStyle: "disc" }}>{children}</ul>
);

/** In-text links are underlined, not told apart by colour alone (axe link-in-text-block). */
const legalLinkStyle = { color: "var(--brand)", textDecoration: "underline", textUnderlineOffset: 2 } as const;

export const LegalLink = ({ href, children }: { href: string; children: ReactNode }) => (
  href.startsWith("/")
    ? <AppLink href={href} style={legalLinkStyle}>{children}</AppLink>
    : <a href={href} style={legalLinkStyle}>{children}</a>
);

export const MailLink = () => (
  <a href={`mailto:${LEGAL.contactEmail}`} style={legalLinkStyle}>{LEGAL.contactEmail}</a>
);

/** The "short version" box at the top of a page. */
export const LegalSummary = ({ children }: { children: ReactNode }) => (
  <div style={{ background: "var(--surface)", border: "1px solid var(--line2)", borderRadius: "var(--radius)", padding: "1rem 1.25rem" }}>
    {children}
  </div>
);

/** Who is behind the service: only the facts that are filled in, plus the contact address. */
export const OperatorBlock = () => (
  <address style={{ fontStyle: "normal", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "var(--radius)", padding: "1rem 1.25rem" }}>
    <strong>{LEGAL.service}</strong>
    {LEGAL.operatorName && <><br />Operated by {LEGAL.operatorName}</>}
    {LEGAL.operatorAddress && <><br />{LEGAL.operatorAddress}</>}
    {LEGAL.operatorRegistration && <><br />Registration: {LEGAL.operatorRegistration}</>}
    {LEGAL.operatorTaxId && <><br />Tax ID (CUI): {LEGAL.operatorTaxId}</>}
    <br />Email: <MailLink />
  </address>
);

/** A small responsive table: header cells, then rows of plain strings. */
export const LegalTable = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="legal-table-wrap">
    <table className="legal-table">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, i) => (
              // data-label: the column name shown before each value in the phone layout (LegalTable.css).
              <td key={i} data-label={head[i]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
