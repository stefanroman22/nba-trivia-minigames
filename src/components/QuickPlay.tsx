import { useState } from "react";
import HomeGame from "./HomeGame";
import MatchPitch from "./MultiPlayer/MatchPitch";
import { playableGames } from "../utils/GameUtils";
import "../styles/QuickPlay.css";

const game = playableGames.find((g) => g.id === "series-winner");

/** The home page's banner: a live 1v1 of Guess the Series Winner, and the same game to try alone beside it (phone and
 *  tablet: above it). `otherSolo`: a solo run of the page's other game, which a found match would end. */
export default function QuickPlay({ otherSolo }: { otherSolo: boolean }) {
  const [solo, setSolo] = useState(false);
  return (
    <section id="quick-play" className="quick-play" aria-labelledby="quick-play-title">
      <MatchPitch game={game} titleId="quick-play-title" soloInProgress={solo || otherSolo} />
      <HomeGame gameId="series-winner" onSoloChange={setSolo} />
    </section>
  );
}
