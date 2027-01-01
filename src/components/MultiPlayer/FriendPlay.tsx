import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useModal } from "../../context/ModalContext";
import { ONLINE_GAMES } from "../../utils/onlineAsk";
import { Button } from "../ui";
import SwapText from "../motion/SwapText";
import CodeInput from "./CodeInput";
import { GuestNameField } from "./GuestName";
import type { Difficulty, Game } from "../../types/types";
import "../../styles/FriendPlay.css";

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];
const swap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.24, ease: EASE },
};

/** "Play with a friend" on a game's page: generate a room's 6-digit code or enter one. The room itself is on Play
 *  online, where the player is taken as soon as it is open; until that page is there the button stays busy. */
export default function FriendPlay({ game, level, onBack, onModeChange, invite = null }: {
  /** The room's game (on `level`); none, or one that can't be played online = a random one. */
  game?: Game; level?: Difficulty; onBack?: () => void;
  /** Told when the card switches between its menu and the code entry (the card's (i) follows it). */
  onModeChange?: (mode: "menu" | "enter") => void;
  /** The room code of the invite link this page was opened from: the card starts on the code entry, filled in. */
  invite?: string | null;
}) {
  const { mp, guest, guestNameProblem, guestRefused, createFriendRoom, joinFriendRoom, resetFriendJoinError } = useMultiplayer();
  const { open } = useModal();

  const [mode, setMode] = useState<"menu" | "enter">(invite ? "enter" : "menu");
  const [code, setCode] = useState(invite ?? "");
  // Back from the code entry leaves with its screen: the menu's own Back takes over the focus it had.
  const refocusBack = useRef(false);
  const menuBackRef = useCallback((el: HTMLButtonElement | null) => {
    if (!el || !refocusBack.current) return;
    refocusBack.current = false;
    if (document.activeElement === document.body) el.focus({ preventScroll: true });
  }, []);

  // What was asked for, kept once the room is open: the page is then on its way to Play online.
  const [asked, setAsked] = useState(mp.friendPending);
  if (mp.friendPending && mp.friendPending !== asked) setAsked(mp.friendPending);
  const pending = mp.friendPending ?? (mp.phase !== "idle" ? asked : null);
  const creating = pending === "create";
  const joining = pending === "join";
  const busy = pending !== null || mp.phase !== "idle";

  useEffect(() => { onModeChange?.(mode); }, [mode, onModeChange]);

  const create = () => (game && ONLINE_GAMES.includes(game) ? createFriendRoom(game, level) : createFriendRoom());
  const submitCode = () => { if (code.length === 6 && !busy) joinFriendRoom(code); };

  // A refused guest name is explained at the name itself (GuestNameField), not under the code.
  const joinError = mp.friendJoinError === guestNameProblem ? null : mp.friendJoinError;

  // ---- Card body per state ----
  let key: string;
  let body: React.ReactNode;

  if (guest && guestRefused) {
    key = "login";
    body = <Button size="sm" onClick={() => open("login")}>Log in to play with friends</Button>;
  } else if (mode === "enter") {
    key = "enter";
    body = (
      <>
        <p className="fp-sub">Type the 6-digit code your friend shared.</p>
        <CodeInput
          value={code}
          onChange={(v) => { setCode(v); resetFriendJoinError(); }}
          disabled={busy}
          hasError={!!joinError}
        />
        {joinError && <p className="fp-err" role="alert">{joinError}</p>}
        {/* Same size and type as Generate code / Enter code (fp-actions--row), centred alone. */}
        <div className="fp-actions fp-actions--row fp-actions--single">
          <Button size="sm" disabled={code.length < 6 || busy} onClick={submitCode}>
            <SwapText>{joining ? "Joining…" : "Join room"}</SwapText>
          </Button>
        </div>
      </>
    );
  } else {
    key = "menu";
    body = (
      <div className="fp-actions fp-actions--row">
        <Button size="sm" disabled={busy} onClick={create}>
          <SwapText>{creating ? "Creating…" : "Generate code"}</SwapText>
        </Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setMode("enter")}>
          Enter code
        </Button>
      </div>
    );
  }

  // One back control for the whole flow, stepping back a single screen at a time: the code entry returns to the menu,
  // the menu leaves the friend flow.
  const goBack = key === "enter"
    ? (e: MouseEvent<HTMLButtonElement>) => {
      refocusBack.current = document.activeElement === e.currentTarget;
      setMode("menu"); setCode(""); resetFriendJoinError();
    }
    : onBack;

  return (
    <div className="fp">
      {/* Who a visitor without an account is in the room. Needed here: a name the game server refuses holds the room
          back, and is changed at the name. */}
      {guest && !guestRefused && <GuestNameField locked={busy} />}
      <AnimatePresence mode="wait">
        <motion.div key={key} {...swap} className="fp-body">
          {/* Part of its screen, so it leaves and enters with it and never shifts the one fading out. */}
          <button ref={key === "menu" ? menuBackRef : undefined} className="mp-back" aria-label="Back" onClick={goBack}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          {body}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
