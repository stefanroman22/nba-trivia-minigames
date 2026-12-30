import type { Metadata } from "next";
import PlayOnline from "../../views/PlayOnline";
import { SITE_NAME } from "../../configurations/site";

const description = "Play NBA trivia online: a 1v1 or a series against a random player, or challenge a friend.";

export const metadata: Metadata = {
  title: "Play online",
  description,
  // Buttons and a friend list, next to no text: too thin for search, like the leaderboard (SEO-3).
  robots: { index: false, follow: true },
  // A child openGraph/twitter replaces the layout's wholesale (including the root share image), so the
  // shared fields are repeated.
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: "/online", title: `Play online | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: `Play online | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
};

export default function Page() {
  return <PlayOnline />;
}
