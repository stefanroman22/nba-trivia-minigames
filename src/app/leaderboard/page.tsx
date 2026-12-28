import type { Metadata } from "next";
import LeaderboardPage from "../../views/LeaderboardPage";
import { SITE_NAME } from "../../configurations/site";

const description = "See who leads the NBA trivia leaderboard: the top 100 players of all time, this week's points, and how you rank against your friends.";

export const metadata: Metadata = {
  title: "Leaderboard",
  description,
  // The board loads in the browser, so its HTML holds next to no text: too thin for search (SEO-3).
  robots: { index: false, follow: true },
  // A child openGraph/twitter replaces the layout's wholesale (including the root share image), so the
  // shared fields are repeated.
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: "/leaderboard", title: `Leaderboard | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: `Leaderboard | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
};

export default function Page() {
  return <LeaderboardPage />;
}
