"use client"; // Error boundaries must be Client Components (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/error.md)
import { useEffect } from "react";
import { CrashScreen } from "../components/ErrorBoundary";

/** A page that throws while rendering. The root layout (providers, footer) stays and this replaces
 *  the page: `retry` re-renders the segment, "Back to games" loads a fresh document. A throw in the
 *  root layout itself lands in global-error.tsx. */
export default function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("Unhandled page error:", error);
  }, [error]);

  return <CrashScreen onRetry={retry} />;
}
