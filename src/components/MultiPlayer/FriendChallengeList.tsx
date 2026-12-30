import { useEffect, useState } from "react";
import { friendPhotoUrl, searchFriends, type FriendUser } from "../../hooks/useFriends";
import { useMultiplayer } from "../../context/MultiplayerContext";
import type { ChallengeWhat } from "../../utils/challenge";
import { Avatar, Button } from "../ui";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";
import "../../styles/Friends.css";

const POLL_MS = 15_000;
type Seen = { online: Set<string>; busy: Set<string> };

/** Your friends, who is here first, each with a Challenge button for `what`. */
export default function FriendChallengeList({ what }: { what: ChallengeWhat }) {
  const { challenges, sendChallenge, friendsOnline } = useMultiplayer();
  const [friends, setFriends] = useState<FriendUser[] | "loading" | "failed">("loading");
  const [seen, setSeen] = useState<Seen | null>(null);

  useEffect(() => {
    let on = true;
    searchFriends("", 100, 0).then((d) => { if (on) setFriends(d.results); }, () => { if (on) setFriends("failed"); });
    return () => { on = false; };
  }, []);

  useEffect(() => {
    let on = true;
    let timer: number;
    const look = async () => {
      const d = document.visibilityState === "visible" ? await friendsOnline() : undefined;
      if (!on) return;
      if (d) setSeen({ online: new Set(d.online), busy: new Set(d.busy) });
      // Right after the page opened the game server may not know us yet.
      timer = window.setTimeout(look, d === null ? 1500 : POLL_MS);
    };
    void look();
    return () => { on = false; window.clearTimeout(timer); };
  }, [friendsOnline]);

  if (!Array.isArray(friends) || friends.length === 0) {
    return (
      <p className="on-note">
        <SwapText swapKey={Array.isArray(friends) ? "none" : friends}>
          {friends === "loading" ? "Loading your friends…"
            : friends === "failed" ? "Couldn't load your friends. Please try again later."
              : "You have no friends here yet. Add them in your profile card on the home page."}
        </SwapText>
      </p>
    );
  }
  const rank = (f: FriendUser) => (!seen?.online.has(f.id) ? 2 : seen.busy.has(f.id) ? 1 : 0);
  return (
    <ul className="on-friends">
      {[...friends].sort((a, b) => rank(a) - rank(b)).map((f) => {
        const state = !seen ? "Checking…" : ["Online", "In a match", "Offline"][rank(f)];
        const asked = challenges.sent?.to.id === f.id;
        return (
          <li key={f.id} className="on-friend">
            <Avatar initials={f.username.slice(0, 2).toUpperCase()} size={34} src={friendPhotoUrl(f.id, f.photo_version)} />
            <span className="on-friend-who">
              <span className="on-friend-name"><PlayerName name={f.username} /></span>
              <span className={`on-friend-state${state === "Online" ? " is-on" : ""}`}><SwapText>{state}</SwapText></span>
            </span>
            <Button size="sm" disabled={rank(f) !== 0 || challenges.sent !== null} onClick={() => sendChallenge({ id: f.id, username: f.username }, what)}>
              <SwapText reserveWidth={["Challenge", "Sent"]}>{asked ? "Sent" : "Challenge"}</SwapText>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
