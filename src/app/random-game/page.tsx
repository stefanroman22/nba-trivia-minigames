import type { Metadata } from "next";
import { preload } from "react-dom";
import MiniGame from "../../views/Trivia/MiniGame";
import HowToPlay from "../../components/HowToPlay";
import { backgroundUrl } from "../../utils/GameUtils";
import { RANDOM_CARD } from "../../utils/randomGame";
import { SITE_NAME } from "../../configurations/site";

const title = "Random NBA trivia game";
const description = "Can't choose? Press Play and get a random NBA trivia game, on a random level: tic-tac-toe, playoff series, lineups, logos and more. Free, no account needed.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/random-game" },
  // A child openGraph/twitter replaces the layout's wholesale (including the root share image), so the
  // shared fields are repeated.
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_US", url: "/random-game", title: `${title} | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title: `${title} | ${SITE_NAME}`, description, images: ["/opengraph-image"] },
};

export default function Page() {
  // The idle thumbnail is the LCP element, as on a game's page.
  preload(backgroundUrl(RANDOM_CARD.backgroundImage), { as: "image", fetchPriority: "high" });
  return <MiniGame><HowToPlay game={RANDOM_CARD} /></MiniGame>;
}
