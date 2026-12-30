import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { friendPhotoUrl, searchFriends, type FriendUser } from "../../hooks/useFriends";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { durations, easing } from "../../motion/tokens";
import { fadeIn } from "../../motion/variants";
import type { ChallengeWhat } from "../../utils/challenge";
import { Avatar, Button, Field } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import PlayerName from "./PlayerName";
import "../../styles/Friends.css";

const POLL_MS = 15_000;
/** This many friends show without scrolling; with more there is a search field. */
const IN_VIEW = 3;
const PAGE = 100;
const MAX_PAGES = 5;
type Seen = { online: Set<string>; busy: Set<string> };

/** Every friend, so who is online comes first and the search needs no request. */
async function allFriends(): Promise<FriendUser[]> {
  const all: FriendUser[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { results, total } = await searchFriends("", PAGE, page * PAGE);
    all.push(...results);
    if (results.length === 0 || all.length >= total) break;
  }
  return [...new Map(all.map((f) => [f.id, f])).values()];
}

/** Your friends, who is here first, each with a Challenge button for `what`. */
export default function FriendChallengeList({ what }: { what: ChallengeWhat }) {
  const { challenges, sendChallenge, friendsOnline } = useMultiplayer();
  const [friends, setFriends] = useState<FriendUser[] | "loading" | "failed">("loading");
  const [seen, setSeen] = useState<Seen | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let on = true;
    allFriends().then((all) => { if (on) setFriends(all); }, () => { if (on) setFriends("failed"); });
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

  const rank = (f: FriendUser) => (!seen?.online.has(f.id) ? 2 : seen.busy.has(f.id) ? 1 : 0);
  const find = query.trim().toLowerCase();
  const listed = Array.isArray(friends)
    ? friends.filter((f) => f.username.toLowerCase().includes(find)).sort((a, b) => rank(a) - rank(b))
    : [];
  const many = Array.isArray(friends) && friends.length > IN_VIEW;

  return (
    <AutoHeight style={{ width: "100%" }}>
      <AnimatePresence mode="wait" initial={false}>
        {!Array.isArray(friends) || friends.length === 0 ? (
          <motion.p key="note" className="on-note" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <SwapText swapKey={Array.isArray(friends) ? "none" : friends}>
              {friends === "loading" ? "Loading your friends…"
                : friends === "failed" ? "Couldn't load your friends. Please try again later."
                  : "You have no friends here yet. Add them in your profile card on the home page."}
            </SwapText>
          </motion.p>
        ) : (
          <motion.div key="friends" className="on-pick" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            {many && (
              <div className="on-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
                <Field search value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${friends.length} friends`} aria-label="Search your friends by name" />
              </div>
            )}
            {/* With a search the list keeps its height, so the field stays where you type. */}
            <ul className={`on-friends${many ? " is-many" : ""}`}>
              <AnimatePresence mode="popLayout" initial={false}>
                {listed.map((f) => {
                  const state = !seen ? "Checking…" : ["Online", "In a match", "Offline"][rank(f)];
                  const asked = challenges.sent?.to.id === f.id;
                  return (
                    <motion.li
                      key={f.id} className="on-friend" layout="position"
                      variants={fadeIn} initial="hidden" animate="visible" exit="exit"
                      transition={{ layout: { duration: durations.slow, ease: easing.out } }}
                    >
                      <Avatar initials={f.username.slice(0, 2).toUpperCase()} size={30} src={friendPhotoUrl(f.id, f.photo_version)} />
                      <span className="on-friend-who">
                        <span className="on-friend-name"><PlayerName name={f.username} /></span>
                        <span className={`on-friend-state${state === "Online" ? " is-on" : ""}`}><SwapText>{state}</SwapText></span>
                      </span>
                      <Button size="sm" disabled={rank(f) !== 0 || challenges.sent !== null} onClick={() => sendChallenge({ id: f.id, username: f.username }, what)}>
                        <SwapText reserveWidth={["Challenge", "Sent"]}>{asked ? "Sent" : "Challenge"}</SwapText>
                      </Button>
                    </motion.li>
                  );
                })}
                {listed.length === 0 && (
                  <motion.li key="nobody" className="on-note on-nobody" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    No friend with that name.
                  </motion.li>
                )}
              </AnimatePresence>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}
