"use client";
import Navigation from "../components/Navigation";
import GamesGrid from "../components/GamesGrid";
import { DAILY_NOTE } from "../utils/wordleDaily";

/** /all-games: every game on one page, with the search. */
export default function AllGames() {
  return (
    <div className="app-shell">
      <Navigation />
      <main className="page">
        <GamesGrid title="All games" subtitle={DAILY_NOTE} page />
      </main>
    </div>
  );
}
