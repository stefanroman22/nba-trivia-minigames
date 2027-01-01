"use client";
import { Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Navigation from "../components/Navigation";
import OnlineSetup from "../components/MultiPlayer/OnlineSetup";

function OnlineFromAddress({ children }: { children?: ReactNode }) {
  return <OnlineSetup address={useSearchParams()}>{children}</OnlineSetup>;
}

/** /online: a game's screen with the ways to play online in it, and how it works (children) under them. */
export default function PlayOnline({ children }: { children?: ReactNode }) {
  return (
    <div className="app-shell">
      <Navigation />
      <main className="page game-page on-page">
        {/* The page stays static: its HTML has the plain choices, and the query is read in the browser. */}
        <Suspense fallback={<OnlineSetup>{children}</OnlineSetup>}><OnlineFromAddress>{children}</OnlineFromAddress></Suspense>
      </main>
    </div>
  );
}
