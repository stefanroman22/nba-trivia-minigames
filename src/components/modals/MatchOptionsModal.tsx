import { useState } from "react";
import SegmentedTabs from "../motion/SegmentedTabs";
import { DIFFICULTY_LEVELS } from "../../hooks/useDifficulty";
import { SERIES_LENGTHS, SERIES_LEVELS, type SeriesLevel } from "../../utils/seriesView";
import type { MatchOptionsPayload } from "../../context/ModalContext";
import type { Difficulty } from "../../types/types";
import "../../styles/Series.css";

const LENGTHS = SERIES_LENGTHS.map((n) => ({ key: String(n), label: `${n} games` }));

/** After a 1v1: the level of the next game, or a series. Either is a request the opponent has to accept. */
export default function MatchOptionsModal({ options, onClose }: { options: MatchOptionsPayload; onClose: () => void }) {
  const [length, setLength] = useState("5");
  const [seriesLevel, setSeriesLevel] = useState<SeriesLevel>("easy");
  const [level, setLevel] = useState<Difficulty>(options.kind === "level" ? options.level ?? "easy" : "easy");
  const series = options.kind === "series";
  const send = () => {
    onClose();
    if (options.kind === "series") options.onPick(SERIES_LENGTHS.find((n) => String(n) === length) ?? 5, seriesLevel);
    else options.onPick(level);
  };
  return (
    <div className="mo">
      {series && (
        <div className="mo-field">
          <span className="mo-lbl">How many games</span>
          <SegmentedTabs kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8} options={LENGTHS} value={length} onChange={setLength} aria-label="How many games" />
        </div>
      )}
      <div className="mo-field">
        <span className="mo-lbl">Level</span>
        {series
          ? <SegmentedTabs kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8} options={SERIES_LEVELS} value={seriesLevel} onChange={setSeriesLevel} aria-label="Level" />
          : <SegmentedTabs kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8} options={DIFFICULTY_LEVELS} value={level} onChange={setLevel} aria-label="Level" />}
      </div>
      {series && (
        <p className="mo-note">
          Every game is a different one and counts for up to 100 points. Most points at the end wins. The level is used in the games that have levels.
        </p>
      )}
      <button className="modal-primary-btn" style={{ height: 46 }} onClick={send}>Ask your opponent</button>
    </div>
  );
}
