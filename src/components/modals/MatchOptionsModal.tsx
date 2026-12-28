import { useState } from "react";
import SegmentedTabs from "../motion/SegmentedTabs";
import { SERIES_LENGTHS, SERIES_LEVELS, type SeriesLevel } from "../../utils/seriesView";
import type { MatchOptionsPayload } from "../../context/ModalContext";
import "../../styles/Series.css";

const LENGTHS = SERIES_LENGTHS.map((n) => ({ key: String(n), label: `${n} games` }));

/** After a 1v1: the ways to go on that are not on the result itself, or the form for a series. */
export default function MatchOptionsModal({ options, onClose }: { options: MatchOptionsPayload; onClose: () => void }) {
  if (options.kind === "series") return <SeriesForm onPick={options.onPick} onClose={onClose} />;
  return (
    <div className="mo mo--choices">
      <button type="button" className="mo-choice" onClick={options.onGame}>
        <span className="mo-lbl">Choose a game</span>
        <span className="mo-note">Stay with this opponent and pick what you play next.</span>
      </button>
      <button type="button" className="mo-choice" onClick={options.onSeries}>
        <span className="mo-lbl">Play a series</span>
        <span className="mo-note">3, 5 or 10 different games. Most points at the end wins.</span>
      </button>
    </div>
  );
}

function SeriesForm({ onPick, onClose }: { onPick: Extract<MatchOptionsPayload, { kind: "series" }>["onPick"]; onClose: () => void }) {
  const [length, setLength] = useState("5");
  const [level, setLevel] = useState<SeriesLevel>("easy");
  const send = () => {
    onClose();
    onPick(SERIES_LENGTHS.find((n) => String(n) === length) ?? 5, level);
  };
  return (
    <div className="mo">
      <div className="mo-field">
        <span className="mo-lbl">How many games</span>
        <SegmentedTabs kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8} options={LENGTHS} value={length} onChange={setLength} aria-label="How many games" />
      </div>
      <div className="mo-field">
        <span className="mo-lbl">Level</span>
        <SegmentedTabs kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8} options={SERIES_LEVELS} value={level} onChange={setLevel} aria-label="Level" />
      </div>
      <p className="mo-note">
        Every game is a different one and counts for up to 100 points. Most points at the end wins. The level is used in the games that have levels.
      </p>
      <button className="modal-primary-btn" style={{ height: 46 }} onClick={send}>Ask your opponent</button>
    </div>
  );
}
