import SwapText from "./motion/SwapText";

/** The name over a game's stage with its How to play button right after the last word, also when the name takes two lines.
 *  `swaps`: the name changes while it shows (a random game, a series, online): name and button go and come together. */
export default function StageHeading({ name, swaps = false, onInfo }: { name?: string; swaps?: boolean; onInfo?: () => void }) {
  const heading = (
    <>
      <h1 className="font-display">{name}</h1>
      {onInfo && (
        <>
          {"\u00a0"}
          <button type="button" className="info-btn" aria-label="How to play" onClick={onInfo}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
          </button>
        </>
      )}
    </>
  );
  return <div className="stage-heading">{swaps ? <SwapText swapKey={name}>{heading}</SwapText> : heading}</div>;
}
