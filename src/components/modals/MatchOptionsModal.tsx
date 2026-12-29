import { useState } from "react";
import SegmentedTabs from "../motion/SegmentedTabs";
import { SERIES_LENGTHS, SERIES_LEVELS, type SeriesLevel } from "../../utils/seriesView";
import type { MatchOptionsPayload } from "../../context/ModalContext";
import "../../styles/Series.css";

const LENGTHS = SERIES_LENGTHS.map((n) => ({ key: String(n), label: `${n} games` }));

/** After a 1v1: the request for a series, or for one game of their choice. */
export default function MatchOptionsModal({ options, onClose }: { options: MatchOptionsPayload; onClose: () => void }) {
  const [length, setLength] = useState("5");
  const [level, setLevel] = useState<SeriesLevel>("easy");
  const send = () => {
    onClose();
    options.onPick(SERIES_LENGTHS.find((n) => String(n) === length) ?? 5, level);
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
      <p className="mo-note mo-one">Only one game? <button type="button" className="mo-link" onClick={options.onGame}>Choose a game</button></p>
    </div>
  );
}
