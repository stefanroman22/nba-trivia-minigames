"use client";
import Navigation from "../components/Navigation";
import GamesGrid from "../components/GamesGrid";

/** /all-games: every game on one page, with the search. */
export default function AllGames() {
  return (
    <div className="app-shell">
      <Navigation type="back" />
      <main className="page">
        <GamesGrid title="All games" page />
      </main>
    </div>
  );
}
