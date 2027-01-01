"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Navigation from "../components/Navigation";
import OnlineSetup from "../components/MultiPlayer/OnlineSetup";

function OnlineFromAddress() {
  return <OnlineSetup address={useSearchParams()} />;
}

/** /online: a game's screen with the ways to play online in it. */
export default function PlayOnline() {
  return (
    <div className="app-shell">
      <Navigation />
      <main className="page game-page on-page">
        {/* The page stays static: its HTML has the plain choices, and the query is read in the browser. */}
        <Suspense fallback={<OnlineSetup />}><OnlineFromAddress /></Suspense>
      </main>
    </div>
  );
}
