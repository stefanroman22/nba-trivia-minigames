import { playableGames, visibleGames } from "../../utils/GameUtils";
import { RANDOM_CARD, pickRandom } from "../../utils/randomGame";
import { NOT_ONLINE, roomBounds } from "../../utils/roomSizes";
import type { GamePickerPayload } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useDailyCardState } from "../../hooks/useDailyCardState";
import { TTT_ONLINE, wordlePoints } from "../../utils/gameScoring";
import type { Game } from "../../types/types";

/** The most a game pays: alone, or in a 1v1 where that differs (Wordle and Tic-Tac-Toe pay their online points there). */
function topPoints(g: Game, solo: boolean): number | undefined {
  if (solo) return g.maxPoints;
  return g.id === "wordle" ? wordlePoints(0, true) : g.id === "tictactoe" ? TTT_ONLINE.win : g.maxPoints;
}

/** Grid of games to switch a room to (or, `solo`, to play alone), a random one first. Scrolls inside the modal (a sheet on phones), never the page. */
export default function GamePickerModal({ solo = false, currentId, seated = 0, onPick, onRandom, onClose }: GamePickerPayload & { onClose: () => void }) {
  const daily = useDailyCardState();
  const games = solo ? playableGames : visibleGames.filter((g) => !NOT_ONLINE.has(g.id));
  // Private rooms add no points to profiles (MP-6), so a friend room's tiles name the game's kind,
  // not its points; 1v1 keeps "up to N pts".
  const friend = useMultiplayer().mp.roomType === "friend";
  const random = () => {
    onClose();
    if (onRandom) return onRandom();
    const g = pickRandom(games.filter((x) => x.id !== currentId && seated <= roomBounds(x.id).max));
    if (g) onPick(g);
  };
  return (
    <div className="gp-scroll">
      <div className="gp-grid">
        <button type="button" className="gp-item is-random" onClick={random}>
          <span className="gp-thumb" style={{ backgroundImage: RANDOM_CARD.backgroundImage }} aria-hidden="true" />
          <span className="gp-name">{RANDOM_CARD.name}</span>
          <span className="gp-note">{RANDOM_CARD.note}</span>
        </button>
        {games.map((g) => {
          const { max } = roomBounds(g.id);
          const current = g.id === currentId;
          const tooSmall = seated > max;
          const played = solo && daily.card(g.id).locked;
          // Play again keeps the level, so the game being played stays pickable where it has levels: its level is asked again.
          const relevel = current && !solo && !friend && Boolean(g.difficulties);
          const note = relevel ? "Change level" : current ? "Playing now" : tooSmall ? `${max} players only` : played ? "played today" : friend || !g.maxPoints ? g.tag : `up to ${(topPoints(g, solo) ?? g.maxPoints).toLocaleString("en-US")} pts`;
          return (
            <button
              key={g.id}
              type="button"
              className={`gp-item${current ? " is-current" : ""}`}
              aria-current={current ? "true" : undefined}
              disabled={(current && !relevel) || tooSmall || played}
              onClick={() => { onClose(); onPick(g); }}
            >
              <span className="gp-thumb" style={{ backgroundImage: g.backgroundImage }} aria-hidden="true" />
              <span className="gp-name">{g.name}</span>
              <span className="gp-note">{note}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
