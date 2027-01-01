import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { fadeIn, swap } from "../../motion/variants";
import { SERIES_LENGTHS, SERIES_LEVELS } from "../../utils/seriesView";
import type { Ask } from "../../utils/roomPlan";
import type { Game } from "../../types/types";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";

const WHAT = [{ key: "random", label: "Random" }, { key: "game", label: "Pick a game" }, { key: "series", label: "Series" }] as const;
const LENGTHS = SERIES_LENGTHS.map((n) => ({ key: String(n), label: `${n} games` }));
const radio = { kind: "radio", itemClassName: "on-tab", thumbRadius: 999 } as const;

/** What is played online: a random game, a chosen one or a series, each with its own settings. */
export default function WhatPicker({ ask, onChange, seated = 0, gameOnly = false }: {
  ask: Ask;
  onChange: (ask: Ask) => void;
  /** Players in the room: a game for fewer can't be picked. */
  seated?: number;
  /** The game server only knows one game at a time, and no level for it. */
  gameOnly?: boolean;
}) {
  const { open } = useModal();
  const { what, game } = ask;
  const levels = (
    <SegmentedTabs {...radio} className="on-tabs on-tabs--sub" options={SERIES_LEVELS} value={ask.level} onChange={(level) => onChange({ ...ask, level })} aria-label="Level" />
  );
  // The picker's Random game is the Random switch: the game stays unknown until it starts.
  const pick = () => open("gamePicker", {
    currentId: undefined, seated,
    onPick: (g: Game) => onChange({ ...ask, what: "game", game: g }),
    onRandom: gameOnly ? undefined : () => onChange({ ...ask, what: "random" }),
  });
  return (
    <div className="on-what">
      {!gameOnly && <SegmentedTabs {...radio} className="on-tabs" options={WHAT} value={what} onChange={(w) => onChange({ ...ask, what: w })} aria-label="Game" />}
      <AutoHeight style={{ width: "100%" }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={what} variants={swap} initial="hidden" animate="visible" exit="exit">
            {what === "random" && <p className="on-note">Any game, on a random level.</p>}
            {what === "game" && (
              <div className="on-series">
                <button type="button" className="on-game" onClick={pick}>
                  <span className="on-game-thumb" style={{ backgroundImage: game.backgroundImage }} aria-hidden="true" />
                  <span className="on-game-name"><SwapText>{game.name}</SwapText></span>
                  <span className="on-game-change">Change</span>
                </button>
                {/* Fades while the box around it glides, when the game changes to one with or without levels. */}
                <AnimatePresence initial={false}>
                  {!gameOnly && game.difficulties && (
                    <motion.div key="level" className="on-level" variants={fadeIn} initial="hidden" animate="visible" exit="exit">{levels}</motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
            {what === "series" && (
              <div className="on-series">
                <SegmentedTabs {...radio} className="on-tabs on-tabs--sub" options={LENGTHS} value={String(ask.games)} onChange={(n) => onChange({ ...ask, games: SERIES_LENGTHS.find((x) => String(x) === n) ?? 3 })} aria-label="How many games" />
                {levels}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
