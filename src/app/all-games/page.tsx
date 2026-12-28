import type { Metadata } from "next";
import AllGames from "../../views/AllGames";
import { SITE_NAME } from "../../configurations/site";

const description = "Every NBA trivia game on Swish Quest in one place: daily puzzles, quizzes and grids. Search by name and play free in your browser, no account needed.";

export const metadata: Metadata = {
  title: "All games",
  description,
  alternates: { canonical: "/all-games" },
  // A child openGraph/twitter replaces the layout's wholesale (including the root share image), so the
  // shared fields are repeated.
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: "/all-games", title: `All games | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: `All games | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
};

export default function Page() {
  return <AllGames />;
}
