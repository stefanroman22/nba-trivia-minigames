import type { Metadata } from "next";
import PlayOnline from "../../views/PlayOnline";
import OnlineGuide from "../../components/MultiPlayer/OnlineGuide";
import { SITE_NAME } from "../../configurations/site";

const description = "Play NBA trivia online: go 1v1, play a series or open a room for a friend. Free in your browser, no download and no account needed.";

const title = "Play NBA Trivia Online: 1v1 or With Friends";

export const metadata: Metadata = {
  title,
  description,
  // Out of the index until the owner decides to open it, now that it explains itself (SEO-3).
  robots: { index: false, follow: true },
  // A child openGraph/twitter replaces the layout's wholesale (including the root share image), so the
  // shared fields are repeated.
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: "/online", title: `${title} | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: `${title} | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
};

export default function Page() {
  return <PlayOnline><OnlineGuide /></PlayOnline>;
}
