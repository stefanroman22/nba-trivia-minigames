"use client";
import Navigation from "../components/Navigation";
import Leaderboard from "../components/Leaderboard";

/** /leaderboard: the podium, the top 10 and, on request, all 100, for everyone, this week and your friends. */
export default function LeaderboardPage() {
  return (
    <div className="app-shell">
      <Navigation type="back" />
      <main className="page lb-page">
        <Leaderboard />
      </main>
    </div>
  );
}
