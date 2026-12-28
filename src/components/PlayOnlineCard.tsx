import { Button } from "./ui";

const POINTS = ["You both get the same questions", "Higher score wins, speed breaks a tie", "Want another go? Ask for a rematch"];

/** The home page's invitation to play online, where a signed-in player has their profile card. */
export default function PlayOnlineCard() {
  return (
    <div className="play-online">
      <div aria-hidden="true" className="play-online-glow" />
      <div className="play-online-head">
        <h2 className="font-display play-online-title">Play a real opponent, live</h2>
        <p className="play-online-lead">Take on another NBA fan in a quick game and see who knows more.</p>
      </div>
      <ul className="play-online-points">
        {POINTS.map((point) => <li key={point}>{point}</li>)}
      </ul>
      {/* No action yet, on purpose: the owner decides later where this goes. */}
      <Button type="button" block>Play 1v1</Button>
    </div>
  );
}
