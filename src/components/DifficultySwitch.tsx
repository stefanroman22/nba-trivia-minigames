import SegmentedTabs from "./motion/SegmentedTabs";
import { DIFFICULTY_LEVELS } from "../hooks/useDifficulty";
import type { Difficulty } from "../types/types";

interface DifficultySwitchProps {
  value: Difficulty;
  onChange: (level: Difficulty) => void;
  /** From useDifficulty: the saved level has been read (false on the server and the first client render). */
  ready: boolean;
}

/**
 * The game shell's one Easy / Medium / Hard switch (idle screen, games with `Game.difficulties`).
 * Always the same three levels, styled by MiniGame.css (.idle-diff, .idle-diff-item).
 *
 * SegmentedTabs slides its thumb on any change after it mounts, and the server cannot know the saved
 * level. So until `ready` the track renders at full size with no thumb and no checked level (the
 * server HTML and the first client render), and SegmentedTabs mounts only once the level is read,
 * in the commit before the first client paint: its thumb is created at the saved level and never
 * slides from Medium. Same classes and labels, so the swap moves nothing.
 */
export default function DifficultySwitch({ value, onChange, ready }: DifficultySwitchProps) {
  if (!ready) {
    return (
      <div className="idle-diff" role="radiogroup" aria-label="Difficulty">
        {DIFFICULTY_LEVELS.map((l) => (
          <button key={l.key} type="button" className="idle-diff-item seg-item" role="radio" aria-checked={false}>
            <span className="seg-label">{l.label}</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <SegmentedTabs
      kind="radio"
      className="idle-diff"
      itemClassName="idle-diff-item"
      thumbRadius={8}
      options={DIFFICULTY_LEVELS}
      value={value}
      onChange={onChange}
      aria-label="Difficulty"
    />
  );
}
