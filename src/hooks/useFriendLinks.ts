import { useCallback, useEffect, useRef, useState } from "react";
import { relationshipWith, requestFriend } from "./useFriends";
import type { PlayerInfo } from "../types/types";

/** What you are to a player. "friend": you already were (nothing to offer); "accepted": you became friends here;
 *  "hidden": no request is possible (a block, either way). */
export type FriendLink = "none" | "sending" | "sent" | "accepted" | "friend" | "hidden";

const LINKS = { none: "none", pending_incoming: "none", pending_outgoing: "sent", friend: "friend" } as const;

/** The backend's own word on one player. If it can't be asked, a request may still be tried: it has the last say. */
async function linkTo(id: string): Promise<FriendLink> {
  try {
    const relationship = await relationshipWith(id);
    return relationship ? LINKS[relationship] : "hidden";
  } catch {
    return "none";
  }
}

/** Only an account other than your own can be a friend. */
export const canBefriend = (me: string | undefined, p?: PlayerInfo | null): p is PlayerInfo & { id: string } =>
  Boolean(me && p?.id && p.id !== me && !p.guest && !p.masked);

/** Friend requests to the players you share a room with: each one is looked up once, and what you sent stays known
 *  from the intro to the results and the next game, until the room is left. */
export function useFriendLinks(me: string | undefined, players: PlayerInfo[] = [], notify: (kind: "info" | "warn", text: string) => void) {
  const [friendLinks, setLinks] = useState<Record<string, FriendLink>>({});
  const linksRef = useRef(friendLinks);
  linksRef.current = friendLinks;
  const asked = useRef(new Set<string>());
  // Answers that come in after the room or the account changed belong to nobody.
  const room = useRef(0);
  const ids = players.filter((p) => canBefriend(me, p)).map((p) => p.id).join(",");
  const present = ids !== "";

  useEffect(() => {
    if (!present) return;
    return () => { room.current++; asked.current = new Set(); setLinks({}); };
  }, [me, present]);

  useEffect(() => {
    const at = room.current;
    for (const id of ids ? ids.split(",") : []) {
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void linkTo(id).then((link) => { if (room.current === at) setLinks((l) => ({ ...l, [id]: link })); });
    }
  }, [me, ids]);

  const addFriend = useCallback((player: PlayerInfo) => {
    const id = player.id;
    if (!id || linksRef.current[id] !== "none") return;
    const at = room.current;
    const set = (link: FriendLink) => {
      if (room.current !== at) return false;
      linksRef.current = { ...linksRef.current, [id]: link };
      setLinks((l) => ({ ...l, [id]: link }));
      return true;
    };
    const name = player.username || "this player";
    set("sending");
    requestFriend(id).then(
      (status) => {
        if (set(status)) notify("info", status === "accepted" ? `You and ${name} are friends now` : `Friend request sent to ${name}`);
      },
      async (e: unknown) => {
        // Refused because it was already out, or you are friends already: the button then says so.
        const link = await linkTo(id);
        if (set(link === "sent" ? "sent" : link === "friend" ? "accepted" : "none")) {
          notify("warn", e instanceof Error ? e.message : "Something went wrong.");
        }
      },
    );
  }, [notify]);

  return { friendLinks, addFriend };
}
