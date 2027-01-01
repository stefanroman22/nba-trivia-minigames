import SwapText from "./motion/SwapText";
import AutoHeight, { AutoSize } from "./motion/AutoHeight";
import { Chip } from "./ui";

/** The row over a game's stage: name left, `pill` (the game's tag, "GAME 1 OF 3") in the middle, How to play button at the right
 *  edge. Another name (a random game, a series, online): name and pill go and come together, the button stands still,
 *  and a name that takes two lines lets the card under it glide down. */
export default function StageHeading({ name = "", pill, onInfo }: { name?: string; pill?: string; onInfo?: () => void }) {
  return (
    <div className="stage-heading">
      <AutoHeight>
        <SwapText swapKey={name} className="stage-heading-swap">
          <span className="stage-heading-row">
            <h1 className="font-display">{name}</h1>
            {pill && <AutoSize axis="width" className="stage-heading-pill"><Chip variant="brand"><SwapText>{pill}</SwapText></Chip></AutoSize>}
          </span>
        </SwapText>
      </AutoHeight>
      {onInfo && (
        <button type="button" className="info-btn" aria-label="How to play" onClick={onInfo}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
        </button>
      )}
    </div>
  );
}
