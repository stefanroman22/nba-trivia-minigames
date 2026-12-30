import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { swap } from "../../motion/variants";
import { Button } from "../ui";
import AutoHeight from "../motion/AutoHeight";
import SwapText from "../motion/SwapText";
import CodeInput from "./CodeInput";

/** Into a private room, in a part of its own under Play online: create one or join one. Join room gives way to the
 *  code alone; the way back brings the two buttons again. */
export default function RoomEntry({ onCreate, invite }: {
  onCreate: () => void;
  /** The code of the invite link this page was opened from: the entry is open, filled in. */
  invite: string | null;
}) {
  const { mp, guestNameProblem, joinFriendRoom, resetFriendJoinError } = useMultiplayer();
  const [entering, setEntering] = useState(invite !== null);
  const [code, setCode] = useState(invite ?? "");
  const creating = mp.friendPending === "create";
  const joining = mp.friendPending === "join";
  // A refused guest name is explained at the name itself.
  const error = mp.friendJoinError === guestNameProblem ? null : mp.friendJoinError;
  const join = (c: string) => { if (c.length === 6 && !joining) void joinFriendRoom(c); };
  const turn = (on: boolean) => { setEntering(on); setCode(""); resetFriendJoinError(); };
  return (
    <section className="on-room" aria-label="Play with friends">
      <AutoHeight style={{ width: "100%" }}>
        <AnimatePresence mode="wait" initial={false}>
          {entering ? (
            <motion.div key="code" className="on-room-in" variants={swap} initial="hidden" animate="visible" exit="exit">
              <h2 className="on-room-title">Type your friend&apos;s code</h2>
              <CodeInput value={code} onChange={(v) => { setCode(v); resetFriendJoinError(); }} onComplete={join} disabled={joining} hasError={!!error} />
              {error && <p className="fp-err" role="alert">{error}</p>}
              <div className="on-room-ways">
                <Button size="sm" variant="ghost" disabled={joining} onClick={() => turn(false)}>Back</Button>
                {/* The last digit joins by itself; this is for a second try. */}
                <Button size="sm" variant="secondary" disabled={code.length < 6 || joining} onClick={() => join(code)}>
                  <SwapText reserveWidth={["Join", "Joining…"]}>{joining ? "Joining…" : "Join"}</SwapText>
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div key="ways" className="on-room-in" variants={swap} initial="hidden" animate="visible" exit="exit">
              <h2 className="on-room-title">Play with friends</h2>
              <div className="on-room-ways">
                <Button size="sm" variant="secondary" disabled={mp.friendPending !== null} onClick={onCreate}>
                  <SwapText reserveWidth={["Create room", "Creating…"]}>{creating ? "Creating…" : "Create room"}</SwapText>
                </Button>
                <Button size="sm" variant="secondary" disabled={mp.friendPending !== null} onClick={() => turn(true)}>Join room</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
    </section>
  );
}
