import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal } from "../../context/ModalContext";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useAuthStatus } from "../../hooks/useAuthStatus";
import { fadeIn, swap } from "../../motion/variants";
import { playableGames } from "../../utils/GameUtils";
import { pickRandom } from "../../utils/randomGame";
import { NOT_ONLINE } from "../../utils/roomSizes";
import { SERIES_LENGTHS, SERIES_LEVELS, type SeriesLevel } from "../../utils/seriesView";
import type { ChallengeWhat } from "../../utils/challenge";
import type { Game } from "../../types/types";
import { Button, CourtLoader, Stage } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SegmentedTabs from "../motion/SegmentedTabs";
import SwapText from "../motion/SwapText";
import { preloadable } from "../../utils/preloadable";
import ErrorBoundary from "../ErrorBoundary";
import FriendChallengeList from "./FriendChallengeList";
import { GuestNameField } from "./GuestName";
import "../../styles/MiniGame.css";
import "../../styles/Series.css";
import "../../styles/FriendPlay.css";
import "../../styles/Online.css";

const OnlineMatch = preloadable(() => import("./OnlineMatch"));

const WHO = [{ key: "anyone", label: "Random player" }, { key: "friend", label: "A friend" }] as const;
const WHAT = [{ key: "random", label: "Random" }, { key: "game", label: "Pick a game" }, { key: "series", label: "Series" }] as const;
const LENGTHS = SERIES_LENGTHS.map((n) => ({ key: String(n), label: `${n} games` }));
const ONLINE_GAMES = playableGames.filter((g) => !NOT_ONLINE.has(g.id));
type Who = (typeof WHO)[number]["key"];
type What = (typeof WHAT)[number]["key"];

/** Who you play and what, then Play or a friend's Challenge button. A search shows here too; a match moves to its game's page. */
export default function OnlineSetup() {
  const { mp, guest, guestNameProblem, guestRefused, findMatch, findAnyMatch, findSeries, createFriendRoom } = useMultiplayer();
  const { open } = useModal();
  const auth = useAuthStatus();
  const [who, setWho] = useState<Who>("anyone");
  const [what, setWhat] = useState<What>("random");
  const [game, setGame] = useState<Game>(ONLINE_GAMES[0]);
  const [length, setLength] = useState("3");
  const [level, setLevel] = useState<SeriesLevel>("easy");
  const games = SERIES_LENGTHS.find((n) => String(n) === length) ?? 3;
  const asked: ChallengeWhat = what === "series" ? { series: { games, level } } : what === "game" ? { game } : {};

  const play = () => (asked.series ? findSeries(asked.series) : asked.game ? findMatch(asked.game) : findAnyMatch());
  const sendRoom = () => {
    const first = asked.game ?? pickRandom(ONLINE_GAMES);
    if (first) createFriendRoom(first, 2);
  };
  // A refused guest name is explained at the name itself.
  const notice = mp.phase === "idle" && mp.notice && mp.notice.kind !== "points" && mp.notice.text !== guestNameProblem ? mp.notice.text : null;
  const online = mp.phase !== "idle" && mp.phase !== "lobby";

  const radio = { kind: "radio", itemClassName: "on-tab", thumbRadius: 999 } as const;
  return (
    <section className="stage-col">
      <div className="stage-title"><h1 className="font-display on-title">Play online</h1></div>
      <Stage phaseKey={online ? "online" : "setup"}>
        {online ? (
          <ErrorBoundary inline onRetry={OnlineMatch.preload}>
            <OnlineMatch fallback={<CourtLoader label="Loading the game..." scale={0.8} />} />
          </ErrorBoundary>
        ) : (
          <div className="on-setup" onPointerEnter={() => { OnlineMatch.preload().catch(() => undefined); }}>
            <div className="on-switches">
              <SegmentedTabs {...radio} className="on-tabs on-tabs--main" options={WHO} value={who} onChange={setWho} aria-label="Opponent" />
              <SegmentedTabs {...radio} className="on-tabs" options={WHAT} value={what} onChange={setWhat} aria-label="Game" />
            </div>
            <AutoHeight>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={what} variants={swap} initial="hidden" animate="visible" exit="exit">
                  {what === "random" && <p className="on-note">Any game, on a random level.</p>}
                  {/* The picker's Random game is the Random switch: the game stays unknown until the match is made. */}
                  {what === "game" && (
                    <button type="button" className="on-game" onClick={() => open("gamePicker", { currentId: undefined, onPick: setGame, onRandom: () => setWhat("random") })}>
                      <span className="on-game-thumb" style={{ backgroundImage: game.backgroundImage }} aria-hidden="true" />
                      <span className="on-game-name"><SwapText>{game.name}</SwapText></span>
                      <span className="on-game-change">Change</span>
                    </button>
                  )}
                  {what === "series" && (
                    <div className="on-series">
                      <SegmentedTabs {...radio} className="on-tabs on-tabs--sub" options={LENGTHS} value={length} onChange={setLength} aria-label="How many games" />
                      <SegmentedTabs {...radio} className="on-tabs on-tabs--sub" options={SERIES_LEVELS} value={level} onChange={setLevel} aria-label="Level" />
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </AutoHeight>
            <AutoHeight>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={auth === "unknown" ? "unknown" : `${who}-${auth}`} className="on-go" variants={swap} initial="hidden" animate="visible" exit="exit">
                  {who === "anyone" ? (
                    guest && guestRefused
                      ? <Button size="lg" onClick={() => open("login")}>Log in to play online</Button>
                      : (
                        <>
                          {guest && <GuestNameField locked={false} login />}
                          <Button size="lg" onClick={play}>
                            <SwapText reserveWidth={["Play 1v1", "Play series"]}>{what === "series" ? "Play series" : "Play 1v1"}</SwapText>
                          </Button>
                        </>
                      )
                  ) : auth === "unknown" ? null : (
                    <>
                      {auth === "player" ? <FriendChallengeList what={asked} /> : (
                        <>
                          <p className="on-note">With an account you can challenge the friends you add here.</p>
                          <Button size="lg" onClick={() => open("login")}>Log in</Button>
                        </>
                      )}
                      <div className="on-room">
                        <p className="on-note">Friends not on the app yet? Create a room and send the link.</p>
                        <Button size="sm" variant="secondary" disabled={mp.friendPending !== null} onClick={sendRoom}>
                          <SwapText reserveWidth={["Create room", "Creating…"]}>{mp.friendPending ? "Creating…" : "Create room"}</SwapText>
                        </Button>
                      </div>
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {notice && (
                  <motion.p key="notice" className="on-note on-problem" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    <SwapText>{notice}</SwapText>
                  </motion.p>
                )}
              </AnimatePresence>
            </AutoHeight>
          </div>
        )}
      </Stage>
    </section>
  );
}
