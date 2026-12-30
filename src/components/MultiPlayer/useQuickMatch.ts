import { useMultiplayer } from "../../context/MultiplayerContext";
import { GAME_IN_PROGRESS, LEAVE_MATCH_FIRST } from "../../constants/messages";
import { useRoomGuard } from "../../hooks/useRoomGuard";
import { notify } from "../../utils/notify";
import type { Difficulty, Game } from "../../types/types";

/**
 * A random 1v1 for `game` (on `level`, when given), started from the home page: what Play1v1Button shows and does.
 * A solo game never holds it back: its points are saved when the search starts (GameArea). During a match the button
 * looks disabled (Button `blocked`) but a press shows GAME_IN_PROGRESS (LEAVE_MATCH_FIRST once the match is over)
 * at the top of the screen.
 */
export function useQuickMatch(game: Game | undefined, level?: Difficulty) {
  const { mp, findMatch, leaveMatch } = useMultiplayer();
  const { confirmLeave } = useRoomGuard();
  const searching = mp.phase === "searching";
  const online = mp.phase !== "idle" && mp.phase !== "lobby";
  const busy = online;
  const seriesOn = Boolean(mp.series && !mp.series.done);
  const matchOver = (mp.phase === "results" && !seriesOn) || mp.phase === "ended";
  const label = searching ? "Cancel"
    : mp.phase === "results" && !seriesOn ? "Match finished"
      : mp.phase === "ended" ? "Match ended"
        : online ? "In a match" : "Play 1v1";

  const press = () => {
    if (searching) return leaveMatch();
    if (busy) return notify("info", matchOver ? LEAVE_MATCH_FIRST : GAME_IN_PROGRESS, 3500);
    import("./OnlineMatch").catch(() => undefined); // in by the time Play online is
    // Only a room can still be open here (asks first).
    if (game) void confirmLeave().then((ok) => { if (ok) void findMatch(game, level); });
  };

  return { searching, busy, matchOver, blocked: online && !searching, label, press };
}

export type QuickMatch = ReturnType<typeof useQuickMatch>;
