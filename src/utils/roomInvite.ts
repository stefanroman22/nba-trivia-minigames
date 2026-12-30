// A private room's invite link: Play online with the room's code (`/online?room=123456`). Opening it joins the room, with
// or without an account. Same code as the one friends can type. Links sent before rooms moved there name a game's page
// (`/series-winner?room=123456`) and still work: its Multiplayer card joins (MultiplayerPanel).
import { ONLINE_PATH } from "./challenge";

/** On this site's own address, not always swishquest.com: a room exists only on the game server of the site it was
 *  opened on (the test site has its own). */
export function roomInviteUrl(code: number): string {
  return `${window.location.origin}${ONLINE_PATH}?room=${code}`;
}

/** The room a page address invites to, or null. */
export function readRoomInvite(search: string): string | null {
  const code = new URLSearchParams(search).get("room") ?? "";
  return /^\d{6}$/.test(code) ? code : null;
}

/** An invite is used once: a reload then resumes the room (or stays out of it) like any other visit. */
export function dropRoomInvite(): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState(null, "", url);
  } catch {
    // History API refused (sandboxed frame): the address just keeps it
  }
}
