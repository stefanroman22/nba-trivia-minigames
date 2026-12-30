import { useMultiplayer } from "../../context/MultiplayerContext";
import { canBefriend } from "../../hooks/useFriendLinks";
import type { PlayerInfo } from "../../types/types";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";

const ICON = { width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const Plus = <svg {...ICON}><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" /></svg>;
const Check = <svg {...ICON}><path d="M20 6 9 17l-5-5" /></svg>;

/** Every text the button can show: it always has room for the longest, so nothing moves when it changes. Which form
 *  shows (the whole text, a short one, the icon alone) follows from the room it has: Multiplayer.css. */
const LABELS = {
  add: <>{Plus}<span className="is-full">Send friend request</span><span className="is-short">Add friend</span></>,
  sent: <>{Check}<span>Request sent</span></>,
  friends: <>{Check}<span>Friends</span></>,
};
const ALL = Object.values(LABELS);

/** "Send friend request" at another player's name, online. Nothing for a guest, yourself or someone who is a friend. */
export default function FriendButton({ player, iconOnly = false }: { player?: PlayerInfo | null; iconOnly?: boolean }) {
  const { mp, self, friendLinks, addFriend } = useMultiplayer();
  const possible = canBefriend(self?.guest ? undefined : self?.id, player);
  const link = possible ? friendLinks[player.id] : "hidden";
  // Not known yet: a stranger's button keeps its place, so it fades in without moving the card. In a room of friends
  // it is the exception, and comes in when it is needed.
  const shown = link === undefined ? mp.roomType === "match" : link !== "friend" && link !== "hidden";
  const name = player?.username || "this player";
  const done = link === "sent" ? "sent" : link === "accepted" ? "friends" : "add";
  const button = shown && player && (
    <button
      type="button"
      className={`om-friend${iconOnly ? " is-icon" : ""}${link === undefined ? " is-wait" : ""}${done !== "add" ? " is-done" : ""}`}
      aria-label={done === "sent" ? `Friend request sent to ${name}` : done === "friends" ? `You and ${name} are friends` : `Send friend request to ${name}`}
      aria-disabled={link !== "none"}
      onClick={() => addFriend(player)}
    >
      <SwapText swapKey={done} className="om-friend-lbl" reserveWidth={ALL}>{LABELS[done]}</SwapText>
    </button>
  );
  return iconOnly ? button || null : <AutoHeight className="om-friendslot">{button}</AutoHeight>;
}
