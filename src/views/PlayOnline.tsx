"use client";
import Navigation from "../components/Navigation";
import OnlineSetup from "../components/MultiPlayer/OnlineSetup";

/** /online: a game's screen with the ways to play online in it. */
export default function PlayOnline() {
  return (
    <div className="app-shell">
      <Navigation type="back" />
      <main className="page game-page on-page">
        <OnlineSetup />
      </main>
    </div>
  );
}
