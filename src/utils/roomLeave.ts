import { showConfirm } from "./Alerts";
import { duelDecided } from "./tttBoard";

/** What is known of the room or match on screen (MultiplayerContext's `mp` fits). */
interface Room {
  phase: string;
  roomType: string | null;
  role: string | null;
  lobby?: { hostUid?: string | null } | null;
  series?: { done?: boolean } | null;
  game?: { id: string } | null;
  turnState?: unknown;
}
type Self = { id?: string | null; username?: string | null } | null | undefined;

/** What leaving means for this player right now (title, message, confirm label); null when it ends nothing: a
 *  search, a match that is over ("Match ended", a 1v1's result with no series behind it, or a decided Tic-Tac-Toe board,
 *  whose points are in), or no room at all. */
export function leaveCopy(room: Room, self: Self) {
  const { phase } = room;
  if (phase === "idle" || phase === "searching" || phase === "ended") return null;
  if (room.roomType === "friend") {
    // Between games the room itself is what is left.
    const between = phase === "lobby" || phase === "results";
    if (isRoomHost(room, self)) {
      return between
        ? { title: "Close your room?", message: "You're hosting this room. Leaving closes it for everyone in it.", confirm: "Close room" }
        : { title: "End the match?", message: "You're hosting this match. Leaving ends it for everyone and closes the room.", confirm: "End match" };
    }
    if (phase === "lobby") return { title: "Leave the room?", message: "Your seat frees up. You can join again with the code.", confirm: "Leave room" };
    if (phase === "results") return { title: "Leave the room?", message: "Your seat frees up.", confirm: "Leave room" };
    // The control says "Leave room": the question and its button say the same.
    return { title: "Leave the room?", message: "The match goes on without you. If only one player is left, it ends.", confirm: "Leave room" };
  }
  if (room.series && !room.series.done) {
    return { title: "Leave the series?", message: "It ends for both of you. Games you already finished keep their points.", confirm: "Leave series" };
  }
  if (phase === "results") return null;
  if (phase === "waiting") return { title: "Leave the match?", message: "Your opponent is still playing. Leaving ends the match.", confirm: "Leave match" };
  if (room.game?.id === "tictactoe" && room.turnState) {
    if (duelDecided(room.turnState)) return null;
    return { title: "Leave the match?", message: "You lose the game and get no points.", confirm: "Leave match" };
  }
  return { title: "Leave the match?", message: "It ends for both of you, and you get no points for it.", confirm: "Leave match" };
}

/** Whether this player hosts the friend room: the lobby names its host, a started match gives a role. */
function isRoomHost(room: Room, self: Self): boolean {
  if (room.roomType !== "friend") return false;
  if (room.phase !== "lobby") return room.role === "host";
  return self?.id ? room.lobby?.hostUid === self.id : room.lobby?.hostUid === self?.username;
}

/** Asks before leaving a live room or match, with copy that fits the player's role; true on "yes", and at once when
 *  leaving ends nothing. Shared by useRoomGuard (controls that leave) and MultiplayerContext (a page left some other way). */
export function askLeaveRoom(room: Room, self: Self): Promise<boolean> {
  const copy = leaveCopy(room, self);
  return copy ? showConfirm(copy.message, copy.title, copy.confirm, "Stay", room.phase !== "playing", true) : Promise.resolve(true);
}
