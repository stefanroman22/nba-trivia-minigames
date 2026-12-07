import { showConfirm } from "./Alerts";

/** What leaving means for this player right now (title, message, confirm label). */
function leaveCopy(phase: string, roomType: string | null, isHost: boolean) {
  if (roomType === "friend" && isHost) {
    return phase === "lobby"
      ? { title: "Close your room?", message: "You're hosting this room. Leaving closes it for everyone in it.", confirm: "Close room" }
      : { title: "End the match?", message: "You're hosting this match. Leaving ends it for everyone.", confirm: "End match" };
  }
  if (roomType === "friend") {
    return phase === "lobby"
      ? { title: "Leave the room?", message: "Your seat frees up. You can join again with the code.", confirm: "Leave room" }
      : { title: "Leave the match?", message: "The others keep playing without you.", confirm: "Leave match" };
  }
  return { title: "Leave the match?", message: "Your opponent's match ends too.", confirm: "Leave match" };
}

/** Whether this player hosts the friend room: the lobby names its host, a started match gives a role. */
export function isRoomHost(
  room: { phase: string; roomType: string | null; role: string | null; hostUid?: string | null },
  user: { id?: string | null; username?: string | null } | null | undefined,
): boolean {
  if (room.roomType !== "friend") return false;
  if (room.phase !== "lobby") return room.role === "host";
  return user?.id ? room.hostUid === user.id : room.hostUid === user?.username;
}

/** Asks before leaving a live room or match, with copy that fits the player's role; true on "yes".
 *  Shared by useRoomGuard (controls that leave) and MultiplayerContext (a page left some other way). */
export function askLeaveRoom(phase: string, roomType: string | null, isHost: boolean): Promise<boolean> {
  const copy = leaveCopy(phase, roomType, isHost);
  return showConfirm(copy.message, copy.title, copy.confirm);
}
