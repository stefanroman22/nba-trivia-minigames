import { useEffect, useRef, useState } from "react";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { dropRoomInvite, readRoomInvite } from "../../utils/roomInvite";

/** Opened from an invite link: its code, joined as soon as it is known who is here (an account, or a visitor without
 *  one). Tried once; what went wrong shows under the code. */
export function useRoomInvite(onInvite?: () => void) {
  const { self, guest, joinFriendRoom } = useMultiplayer();
  const [invite, setInvite] = useState<string | null>(null);
  const told = useRef(onInvite);
  useEffect(() => {
    const code = readRoomInvite(window.location.search);
    if (!code) return;
    setInvite(code);
    told.current?.();
  }, []);
  const known = !!self || !!guest;
  const tried = useRef(false);
  useEffect(() => {
    if (!invite || !known || tried.current) return;
    tried.current = true;
    void joinFriendRoom(invite);
    // A tick later: Next patches the History API in an effect that runs after this one on mount (see MiniGame).
    window.setTimeout(dropRoomInvite, 0);
  }, [invite, known, joinFriendRoom]);
  return { invite, dropInvite: () => setInvite(null) };
}
