import { useCallback } from "react";
import { useMultiplayer } from "../context/MultiplayerContext";
import { askLeaveRoom, leaveCopy } from "../utils/roomLeave";
import { showConfirm } from "../utils/Alerts";

/**
 * One rule for every control that would take the player away from a live room or match (game rail,
 * phone game strip, Games link, the logo, Play with a friend): ask first, with copy that says what ends, and
 * leave only on "yes". A search, "Match ended" and the result of a single 1v1 just leave, no question. A solo
 * game never asks: its points are saved, a daily game's board too (GameArea).
 */
export function useRoomGuard() {
  const { mp, self, leaveMatch } = useMultiplayer();

  const confirmLeave = useCallback(async (): Promise<boolean> => {
    if (mp.phase === "idle") return true;
    const ok = await askLeaveRoom(mp, self);
    if (ok) leaveMatch();
    return ok;
  }, [mp, self, leaveMatch]);

  /** Logging in makes the visitor another player, which leaves the room or match: say so before the form opens. */
  const confirmLogin = useCallback(async (): Promise<boolean> => {
    if (!leaveCopy(mp, self)) return true;
    const what = mp.phase === "lobby" || (mp.phase === "results" && mp.roomType === "friend") ? "room" : mp.series && !mp.series.done ? "series" : "match";
    return showConfirm(`Logging in takes you out of this ${what}.`, "Log in now?", "Log in", "Stay", true, true);
  }, [mp, self]);

  return { confirmLeave, confirmLogin };
}
