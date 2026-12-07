import { useCallback } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../store";
import { useMultiplayer } from "../context/MultiplayerContext";
import { askLeaveRoom, isRoomHost } from "../utils/roomLeave";
import { confirmLeaveDailyRun } from "../utils/wordleDaily";

/**
 * One rule for every control that would take the player away from a live room or match (game rail,
 * phone game strip, Games link, the logo, Play 1v1): ask first, with copy that fits their role, and
 * leave only on "yes". Searching and the "Match ended" screen just leave, no question. Outside a
 * room, a daily solo run in progress asks too (leaving it uses up the day).
 */
export function useRoomGuard() {
  const { mp, leaveMatch } = useMultiplayer();
  const { user } = useSelector((state: RootState) => state.user);
  const inRoom = mp.phase !== "idle" && mp.phase !== "searching" && mp.phase !== "ended";
  const isHost = isRoomHost({ phase: mp.phase, roomType: mp.roomType, role: mp.role, hostUid: mp.lobby?.hostUid }, user);

  const confirmLeave = useCallback(async (): Promise<boolean> => {
    // No room or match: a daily solo run in progress (Wordle, Contexto) still asks, since leaving uses up the day.
    if (mp.phase === "idle") return confirmLeaveDailyRun();
    if (mp.phase === "searching" || mp.phase === "ended") { leaveMatch(); return true; }
    const ok = await askLeaveRoom(mp.phase, mp.roomType, isHost);
    if (ok) leaveMatch();
    return ok;
  }, [mp.phase, mp.roomType, isHost, leaveMatch]);

  return { inRoom, isHost, confirmLeave };
}
