import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer, type MpState } from "../../context/MultiplayerContext";
import { fadeIn, swap } from "../../motion/variants";
import { askOf, planOf, type Ask } from "../../utils/roomPlan";
import { levelName } from "../../utils/seriesView";
import AutoHeight from "../motion/AutoHeight";
import CopyIcon from "../motion/CopyIcon";
import SwapText from "../motion/SwapText";
import { Button } from "../ui";
import RoomInvite from "./RoomInvite";
import RoomSeats from "./RoomSeats";
import WhatPicker from "./WhatPicker";
import { useStageInView } from "./useInView";
import { useRoomShare } from "./useRoomShare";

/** What the room plays next, in words. */
function planText({ what, game, games, level }: Ask): string {
  if (what === "random") return "Random game";
  if (what === "series") return `Series of ${games}${level === "random" ? "" : `, ${levelName(level)}`}`;
  return game.difficulties && level !== "random" ? `${game.name}, ${levelName(level)}` : game.name;
}

/** A private room on Play online, before and between games, one step at a time: alone in it there is only the link to
 *  send; with a friend in it, what is played and Start; the choices themselves open on Change. */
export default function RoomLobby({ lobby }: { lobby: NonNullable<MpState["lobby"]> }) {
  const { self, canRoom, changeFriendGame, startRoom, leaveMatch } = useMultiplayer();
  const { copied, copyCode, linkCopied, sendLink } = useRoomShare(lobby.code);
  const isHost = lobby.hostUid === self?.id;
  const planned = askOf(lobby.next, lobby.game);
  // The host's own choice shows at once; the game server's answer follows.
  const [chosen, setChosen] = useState(planned);
  const [choosing, setChoosing] = useState(false);
  const choose = (ask: Ask) => {
    setChosen(ask);
    changeFriendGame(ask.game, canRoom ? planOf(ask) : undefined);
  };
  const seated = lobby.members.length;
  const away = lobby.members.find((m) => !m.online);
  const missing = lobby.min - seated;
  const ready = missing <= 0 && !away;
  const status = missing > 1 ? `Waiting for ${missing} more players` : away ? `Waiting for ${away.username} to reconnect` : isHost ? null : "Waiting for the host to start";
  const step = seated < 2 ? "invite" : !isHost ? "guest" : choosing ? "choose" : "start";
  // Entered from the code field or back from the choices, the page may stand lower than what the room shows now.
  const roomRef = useRef<HTMLDivElement>(null);
  useStageInView(roomRef, step, false);
  return (
    <div ref={roomRef} className="on-setup on-lobby">
      <RoomSeats lobby={lobby} empties={seated < 2 ? 1 : 0} />
      <AutoHeight style={{ width: "100%" }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} className="on-go" variants={swap} initial="hidden" animate="visible" exit="exit">
            {step === "invite" && (
              <>
                <Button size="sm" className={linkCopied ? "is-copied" : ""} onClick={() => void sendLink()}>
                  <SwapText reserveWidth={["Send link", "Link copied"]}>{linkCopied ? "Link copied" : "Send link"}</SwapText>
                </Button>
                <button type="button" className={`on-code-copy${copied ? " is-copied" : ""}`} aria-label={copied ? "Code copied" : `Copy the room code ${lobby.code}`} onClick={copyCode}>
                  <strong className="tnum">{lobby.code}</strong>
                  <CopyIcon copied={copied} className="fp-copy-icon" />
                </button>
              </>
            )}
            {step === "choose" && (
              <>
                <WhatPicker ask={chosen} onChange={choose} seated={seated} gameOnly={!canRoom} />
                <Button size="sm" variant="secondary" onClick={() => setChoosing(false)}>Done</Button>
              </>
            )}
            {step === "start" && (
              <>
                <p className="on-plan">
                  <strong><SwapText>{planText(chosen)}</SwapText></strong>
                  <button type="button" className="on-link" onClick={() => setChoosing(true)}>Change</button>
                </p>
                <Button size="sm" blocked={!ready} onClick={() => { if (ready) startRoom(); }}>Start</Button>
              </>
            )}
            {step === "guest" && <p className="on-plan"><strong><SwapText>{planText(planned)}</SwapText></strong></p>}
            {status && step !== "choose" && <p className="on-note" role="status"><SwapText>{status}</SwapText></p>}
          </motion.div>
        </AnimatePresence>
      </AutoHeight>
      {/* While the host chooses, only the choice is there. */}
      <AutoHeight style={{ width: "100%" }}>
        <AnimatePresence initial={false}>
          {step !== "choose" && (
            <motion.div key="foot" className="on-foot" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              {isHost && seated > 1 && <RoomInvite code={lobby.code} seated={seated} />}
              <Button variant="ghost" size="sm" onClick={leaveMatch}>{isHost ? "Close room" : "Leave room"}</Button>
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
