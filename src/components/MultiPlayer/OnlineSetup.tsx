import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useAuthStatus } from "../../hooks/useAuthStatus";
import { fadeIn, swap } from "../../motion/variants";
import { askFrom, askPath, askPlayed } from "../../utils/onlineAsk";
import { ONLINE_PATH } from "../../utils/challenge";
import { navHistory } from "../../utils/navHistory";
import { whatOf, type Ask } from "../../utils/roomPlan";
import { preloadGameRenderer } from "../../Game Renderers/RenderGame";
import { Button, CourtLoader, Stage } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { preloadable } from "../../utils/preloadable";
import ErrorBoundary from "../ErrorBoundary";
import FriendChallengeList from "./FriendChallengeList";
import { GuestNameField } from "./GuestName";
import RoomEntry from "./RoomEntry";
import RoomLobby from "./RoomLobby";
import WhatPicker from "./WhatPicker";
import { useRoomInvite } from "./useRoomInvite";
import "../../styles/MiniGame.css";
import "../../styles/Series.css";
import "../../styles/Multiplayer.css";
import "../../styles/FriendPlay.css";
import "../../styles/Online.css";

const OnlineMatch = preloadable(() => import("./OnlineMatch"));

const WHO = [{ key: "anyone", label: "Random player" }, { key: "friend", label: "A friend" }] as const;
type Who = (typeof WHO)[number]["key"];

/** Play online, all of it on this page: who you play and what, a private room, the search and every match.
 *  `address`: its query, with the game (and level) of the page this was opened from. */
export default function OnlineSetup({ address = null }: { address?: Parameters<typeof askFrom>[0] }) {
  const { mp, self, guest: visitor, guestNameProblem, guestRefused, findMatch, findAnyMatch, findSeries, createFriendRoom } = useMultiplayer();
  const { open } = useModal();
  const auth = useAuthStatus();
  // This part hydrates after the app around it, which may know by then who is here and which room they are in: the
  // first render is still the page's HTML.
  const hydrated = auth !== "unknown";
  const guest = hydrated ? visitor : null;
  const [who, setWho] = useState<Who>("anyone");
  const [ask, setAsk] = useState<Ask>(() => askFrom(address));
  // Play online in the menu, pressed here, is a fresh start: an address that changed without a choice brings its own.
  const opened = askPath(askFrom(address));
  const [lastOpened, setLastOpened] = useState(opened);
  if (opened !== lastOpened) {
    setLastOpened(opened);
    if (opened !== askPath(ask)) setAsk(askFrom(address));
  }
  // A search, room or match, also one from another page: afterwards the choices are what was played.
  const active = mp.phase !== "idle";
  const played = hydrated && active ? askPlayed(mp, ask) : ask;
  if (played !== ask) setAsk(played);
  // Its address follows once the page has settled: a player who is leaving is gone by then.
  const stale = !active && askPath(ask) !== opened;
  useEffect(() => {
    if (!stale) return;
    let off = false;
    const id = window.setTimeout(() => navHistory.whenSettled(() => {
      if (!off && window.location.pathname === ONLINE_PATH) window.history.replaceState(null, "", askPath(ask));
    }), 500);
    return () => { off = true; window.clearTimeout(id); };
  }, [stale, ask]);
  const { invite, dropInvite } = useRoomInvite();
  const asked = whatOf(ask);

  const play = () => (asked.series ? findSeries(asked.series) : asked.game ? findMatch(asked.game, asked.level) : findAnyMatch());
  // The address follows the choice, so a refresh keeps the game picked here, not the one the page was opened with.
  const choose = (next: Ask) => {
    setAsk(next);
    // Once the game picker has given its history entry back: written on that one, it would be an extra Back.
    navHistory.whenSettled(() => window.history.replaceState(null, "", askPath(next)));
  };
  // A refused guest name is explained at the name itself.
  const notice = mp.notice && mp.notice.kind !== "points" && mp.notice.text !== guestNameProblem ? mp.notice.text : null;
  const lobby = hydrated && mp.phase === "lobby" ? mp.lobby : null;
  const online = hydrated && mp.phase !== "idle" && !lobby;
  // Once in, the link's code is used up: it must not come back filled in after the room has closed.
  const inRoom = lobby !== null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- dropInvite only sets state
  useEffect(() => { if (inRoom) dropInvite(); }, [inRoom]);
  // The match screen and the board of the room's game, before the match needs them.
  const nextGameId = mp.game?.id;
  useEffect(() => {
    if (!active) return;
    OnlineMatch.preload().catch(() => undefined);
    void preloadGameRenderer(nextGameId);
  }, [active, nextGameId]);
  // While one is played, the page is that game's.
  const game = online && mp.phase !== "searching" ? mp.game : null;
  // The end of a series is about the series, not about the game it happened to end on.
  const seriesOver = mp.phase === "results" && Boolean(mp.series?.done);
  const title = seriesOver ? "Series" : game?.name ?? (!lobby ? "Play online" : lobby.hostUid === self?.id ? "Your room" : "Your friend's room");
  const loggedOut = guest && guestRefused;
  const challenging = who === "friend" && auth === "player";

  return (
    <section className="stage-col">
      <div className="stage-title">
        <h1 className="font-display on-title"><SwapText>{title}</SwapText></h1>
        <AnimatePresence initial={false}>
          {game && !seriesOver && (
            <motion.button key="how" type="button" className="info-btn" aria-label="How to play" onClick={() => open("instructions", { game })} variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
            </motion.button>
          )}
        </AnimatePresence>
      </div>
      <Stage phaseKey={online ? "online" : lobby ? "lobby" : "setup"}>
        {online ? (
          <ErrorBoundary inline onRetry={OnlineMatch.preload}>
            <OnlineMatch fallback={<CourtLoader label="Loading the game..." scale={0.8} />} />
          </ErrorBoundary>
        ) : lobby ? (
          <div className="on-setup">
            <RoomLobby lobby={lobby} />
            <Problem text={notice} />
          </div>
        ) : (
          <div className="on-setup" onPointerEnter={() => { OnlineMatch.preload().catch(() => undefined); }}>
            <div className="on-switches">
              {/* Only an account has friends here to challenge. */}
              <AutoHeight>
                <AnimatePresence initial={false}>
                  {auth === "player" && (
                    <motion.div key="who" className="on-who" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                      <SegmentedTabs kind="radio" itemClassName="on-tab" thumbRadius={999} className="on-tabs on-tabs--main" options={WHO} value={who} onChange={setWho} aria-label="Opponent" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </AutoHeight>
              <WhatPicker ask={ask} onChange={choose} />
            </div>
            <AutoHeight>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={challenging ? "friend" : "anyone"} className="on-go" variants={swap} initial="hidden" animate="visible" exit="exit">
                  {loggedOut ? <Button size="sm" onClick={() => open("login")}>Log in to play online</Button>
                    : challenging ? <FriendChallengeList what={asked} /> : (
                      <>
                        {guest && <GuestNameField locked={mp.friendPending !== null} login />}
                        <Button size="sm" onClick={play}>
                          <SwapText reserveWidth={["Play 1v1", "Play series"]}>{ask.what === "series" ? "Play series" : "Play 1v1"}</SwapText>
                        </Button>
                      </>
                    )}
                </motion.div>
              </AnimatePresence>
              <Problem text={mp.phase === "idle" ? notice : null} />
            </AutoHeight>
          </div>
        )}
      </Stage>
      {/* A second way to play, apart from the first; gone once either has started. */}
      <AutoHeight>
        <AnimatePresence initial={false}>
          {!online && !lobby && !loggedOut && (
            <motion.div key="rooms" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <RoomEntry key={invite} invite={invite} onCreate={() => createFriendRoom()} />
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </section>
  );
}

/** What just went wrong, or changed, under the choices. */
function Problem({ text }: { text: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {text && (
        <motion.p key="notice" className="on-note on-problem" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
          <SwapText>{text}</SwapText>
        </motion.p>
      )}
    </AnimatePresence>
  );
}
