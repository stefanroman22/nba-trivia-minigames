"use client"; // Error boundaries must be Client Components (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/error.md)
import { useEffect } from "react";
import { SITE_NAME } from "../configurations/site";

// The last net: a throw in the root layout itself. This file replaces the root layout, so it renders
// its own <html>/<body>, and the global stylesheets and fonts are not there: the theme.css token values
// are written out here (--bg #101010, --text #f5f3ef, --muted #9c9a95, --brand #ff6a1a).
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("Unhandled app error:", error);
  }, [error]);

  const button = {
    minHeight: 48,
    padding: "0 22px",
    borderRadius: 12,
    font: "inherit",
    fontWeight: 700,
    fontSize: 15,
    cursor: "pointer",
  } as const;

  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#101010", color: "#f5f3ef", fontFamily: "system-ui, sans-serif" }}>
        <title>{`Something broke | ${SITE_NAME}`}</title>
        <main
          role="alert"
          style={{
            minHeight: "100dvh",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            gap: 14,
            padding: "3rem 1.5rem",
            boxSizing: "border-box",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "clamp(1.4rem, 6vw, 2rem)", margin: 0 }}>Something broke</h1>
          <p style={{ fontSize: "1rem", color: "#9c9a95", lineHeight: 1.55, maxWidth: "42ch", margin: 0 }}>
            That&rsquo;s on us. The play broke down, but nothing you&rsquo;ve earned is lost.
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center", marginTop: 8 }}>
            <button type="button" onClick={() => retry()} style={{ ...button, background: "transparent", color: "#f5f3ef", border: "1px solid rgba(255,255,255,.17)" }}>
              Try again
            </button>
            <button type="button" onClick={() => window.location.assign("/")} style={{ ...button, background: "#ff6a1a", color: "#fff", border: "none" }}>
              Back to games
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
