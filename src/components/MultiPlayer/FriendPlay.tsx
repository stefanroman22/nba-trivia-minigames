import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { fadeIn } from "../../motion/variants";
import CopyIcon from "../motion/CopyIcon";
import { GAME_IN_PROGRESS } from "../../constants/messages";
import copy from "copy-to-clipboard";
import { useMultiplayer } from "../../context/MultiplayerContext";
import { useModal } from "../../context/ModalContext";
import { NOT_ONLINE, roomBounds } from "../../utils/roomSizes";
import { visibleGames } from "../../utils/GameUtils";
import { pickRandom } from "../../utils/randomGame";
import { roomInviteUrl } from "../../utils/roomInvite";
import { shareLink } from "../../utils/shareResult";
import { Button } from "../ui";
import SwapText from "../motion/SwapText";
import CodeInput from "./CodeInput";
import PlayerName from "./PlayerName";
import { GuestSeatName } from "./GuestName";
import { tagOf } from "./playerTag";
import defaultAvatar from "../../assets/default.png";
import type { Game } from "../../types/types";
import "../../styles/FriendPlay.css";

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];
const swap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.24, ease: EASE },
};

/**
 * "Play with a friend" card: generate a 6-digit room code or enter one, then
 * the live lobby (seats, share code, host controls). The host picks the room
 * size and starts the match from the lobby; the match then takes over the stage.
 */
export default function FriendPlay({ game, collapsed = false, onExpand, onBack, onModeChange, invite = null }: {
  /** The room's first game; none (the random page) = a random one that fits the size. */
  game?: Game; onBack?: () => void;
  /** The open room shows as its slim overview (the card's head has the Hide button); `onExpand` opens it again. */
  collapsed?: boolean; onExpand?: () => void;
  /** Told when the card switches between its menu and the code entry (the card's (i) follows it). */
  onModeChange?: (mode: "menu" | "enter") => void;
  /** The room code of the invite link this page was opened from: the card starts on the code entry, filled in. */
  invite?: string | null;
}) {
  const {
    mp, self, guest, guestNameProblem, guestRefused, createFriendRoom, joinFriendRoom, changeFriendGame, setRoomSize, startRoom, leaveMatch, resetFriendJoinError,
  } = useMultiplayer();
  const { open } = useModal();

  const [mode, setMode] = useState<"menu" | "enter">(invite ? "enter" : "menu");
  const [code, setCode] = useState(invite ?? "");
  const [copied, setCopied] = useState(false);
  // How many players the host wants, chosen before generating the code; follows the game's bounds.
  const bounds = roomBounds(game?.id);
  const [size, setSize] = useState(bounds.min);
  useEffect(() => { setSize((s) => Math.min(bounds.max, Math.max(bounds.min, s))); }, [bounds.min, bounds.max]);
  const copyTimer = useRef<number | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const linkTimer = useRef<number | null>(null);
  const sizeLblId = useId();
  // Back from the code entry leaves with its screen: the menu's own Back takes over the focus it had.
  const refocusBack = useRef(false);
  const menuBackRef = useCallback((el: HTMLButtonElement | null) => {
    if (!el || !refocusBack.current) return;
    refocusBack.current = false;
    if (document.activeElement === document.body) el.focus({ preventScroll: true });
  }, []);

  const lobby = mp.phase === "lobby" ? mp.lobby : null;
  const searching = mp.phase === "searching";
  const inMatch = mp.phase !== "idle" && mp.phase !== "lobby" && !searching;
  // Host is identified by player id (usernames may repeat).
  const isHost = !!lobby && lobby.hostUid === self?.id;
  const creating = mp.friendPending === "create";
  const joining = mp.friendPending === "join";

  // Leaving the flow (room closed, match started…) resets the card's local state.
  useEffect(() => {
    if (mp.phase !== "idle") { setMode("menu"); setCode(""); refocusBack.current = false; }
    if (mp.phase !== "lobby") { setCopied(false); setLinkCopied(false); }
  }, [mp.phase]);

  useEffect(() => () => { if (copyTimer.current) window.clearTimeout(copyTimer.current); if (linkTimer.current) window.clearTimeout(linkTimer.current); }, []);
  useEffect(() => { onModeChange?.(mode); }, [mode, onModeChange]);

  const doCopy = () => {
    if (!lobby) return;
    copy(String(lobby.code));
    setCopied(true);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  // Copied, and on a phone the share sheet opens too. The link alone, so it can also be pasted in a browser.
  const sendInvite = async () => {
    if (!lobby) return;
    const { copied: linkDone, closed } = shareLink(roomInviteUrl(lobby.game.urlPath, lobby.code));
    if (!(await linkDone)) return;
    if (linkTimer.current) window.clearTimeout(linkTimer.current);
    setLinkCopied(true);
    await closed; // still says so when the player is back from the share sheet
    if (linkTimer.current) window.clearTimeout(linkTimer.current);
    linkTimer.current = window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const create = () => {
    const first = game ?? pickRandom(visibleGames.filter((g) => !NOT_ONLINE.has(g.id) && size <= roomBounds(g.id).max));
    if (first) createFriendRoom(first, size);
  };

  const submitCode = (v?: string) => {
    const c = (v ?? code).trim();
    if (c.length === 6 && !joining) joinFriendRoom(c);
  };

  // The same button in the open room and in its slim overview.
  const shareButton = (full: boolean) => (
    <Button className={`fp-invite${linkCopied ? " is-copied" : ""}`} variant="secondary" size="sm" disabled={full} onClick={() => void sendInvite()}>
      <SwapText reserveWidth={["Share link", "Link copied"]}>{linkCopied ? "Link copied" : "Share link"}</SwapText>
    </Button>
  );

  // A refused guest name is explained at the name itself (GuestNameField), not under the code.
  const joinError = mp.friendJoinError === guestNameProblem ? null : mp.friendJoinError;

  // ---- Card body per state ----
  let key: string;
  let body: React.ReactNode;

  if (guest && guestRefused) {
    key = "login";
    body = (
      <>
        <p className="fp-sub">Set up a private room with a share code and play with up to 3 friends.</p>
        <Button variant="secondary" size="lg" onClick={() => open("login")}>
          Log in to play with friends
        </Button>
      </>
    );
  } else if (inMatch) {
    key = "inmatch";
    const friendRoom = mp.roomType === "friend";
    body = (
      <p className="fp-sub">
        <SwapText>
          {mp.phase === "ended" ? "Match ended."
            : mp.phase === "results" ? (friendRoom ? "Match finished. The room is still open." : "Match finished.")
              : friendRoom ? "Private match in progress." : "You're in a match."}
        </SwapText>
      </p>
    );
  } else if (lobby && collapsed) {
    // Slim overview: the code and how full the room is (tap to expand), and the two ways to invite.
    key = "lobby-mini";
    body = (
      <div className="fp-mini">
        <button className="fp-mini-expand" onClick={onExpand} aria-label="Expand room details">
          <span className="fp-mini-code tnum">#{lobby.code}</span>
          <span className="fp-mini-meta tnum"><SwapText>{`${lobby.members.length}/${lobby.capacity}`}</SwapText></span>
          <span className={`fp-dot${lobby.members.every((m) => m.online) ? "" : " is-off"}`} />
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <Button className={`fp-mini-copy${copied ? " is-copied" : ""}`} variant="secondary" size="sm" onClick={doCopy}>
          <SwapText reserveWidth={["Copy code", "Code copied"]}>{copied ? "Code copied" : "Copy code"}</SwapText>
        </Button>
        {shareButton(lobby.members.length >= lobby.capacity)}
      </div>
    );
  } else if (lobby) {
    const empties = Math.max(0, lobby.capacity - lobby.members.length);
    const seated = lobby.members.length;
    const offline = lobby.members.filter((m) => !m.online);
    const canStart = seated >= lobby.min && offline.length === 0;
    const startReason = seated < lobby.min
      ? `Waiting for ${lobby.min - seated} more player${lobby.min - seated === 1 ? "" : "s"}`
      : offline.length ? `Waiting for ${offline[0].username} to reconnect` : "";
    // Counts the seats still open, not the room size: a guest in a half-full room shares for the rest.
    const shareHint = empties === 0
      ? "The room is full."
      : empties === 1
        ? "Send this code to a friend."
        : `Share this code with up to ${empties} friends.`;
    key = "lobby";
    body = (
      <>
        <div className="fp-code-row" aria-label="Room code">
          <div className="fp-tiles">
            {String(lobby.code).split("").map((d, i) => (
              <span key={i} className="fp-tile is-code">{d}</span>
            ))}
          </div>
          <button
            className={`fp-copy${copied ? " is-copied" : ""}`}
            onClick={doCopy}
            aria-label={copied ? "Code copied" : "Copy room code"}
            title="Copy code"
          >
            <CopyIcon copied={copied} className="fp-copy-icon" />
          </button>
        </div>
        <p className="fp-sub" style={{ textAlign: "center" }}>
          {/* Reserves the hint's box, so a two-line hint doesn't collapse to one line on "Copied." */}
          <SwapText swapKey={copied ? "copied" : shareHint} reserveWidth={["Copied.", shareHint]}>
            {copied ? "Copied." : shareHint}
          </SwapText>
        </p>

        {shareButton(empties === 0)}

        <div className="fp-seats">
          <AnimatePresence initial={false} mode="popLayout">
          {lobby.members.map((m) => {
            const isMe = m.id === self?.id;
            return (
              <motion.div key={m.id || m.username} className="fp-seat" layout variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                <img
                  className="fp-seat-av"
                  src={m.profile_photo || defaultAvatar.src}
                  alt=""
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
                />
                <span className="fp-seat-col">
                  {isMe && m.guest ? <GuestSeatName name={m.username} /> : (
                    <span className="fp-seat-name" title={`${m.username} ${tagOf(m) ?? ""}`}>
                      <PlayerName name={m.username} />{isMe ? " (you)" : ""}
                    </span>
                  )}
                  <span className="fp-seat-sub">
                    <span className="fp-seat-id tnum">{tagOf(m)}</span>
                    {m.isHost && <span className="fp-host-chip">HOST</span>}
                  </span>
                </span>
                <span className={`fp-dot${m.online ? "" : " is-off"}`} aria-label={m.online ? "Online" : "Reconnecting"} />
              </motion.div>
            );
          })}
          {Array.from({ length: empties }).map((_, i) => (
            <motion.div key={`empty-${i}`} className="fp-seat is-empty" layout variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              <span className="fp-seat-hole" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
              </span>
              <span className="fp-seat-wait">Waiting for a friend<span className="om-dots"><i /><i /><i /></span></span>
            </motion.div>
          ))}
          </AnimatePresence>
        </div>

        {/* One meta block: labels on top, values under them (the game left, the size right), so a
            long game name truncates instead of pushing the stepper onto a line of its own. */}
        <div className="fp-meta">
          <span className="fp-meta-lbl">Playing</span>
          <span className="fp-meta-lbl is-end" id={sizeLblId}>{isHost ? "Players" : "Room for"}</span>
          <strong className="fp-meta-game" title={mp.game?.name}>
            <SwapText className="fp-meta-name">{mp.game?.name}</SwapText>
          </strong>
          {isHost ? (
            <SizeStepper value={lobby.capacity} min={Math.max(lobby.min, seated)} max={lobby.max} onChange={setRoomSize} labelledBy={sizeLblId} />
          ) : (
            <span className="fp-meta-size tnum"><SwapText>{`${lobby.capacity} players`}</SwapText></span>
          )}
        </div>

        {isHost ? (
          <>
            <div className="fp-actions fp-actions--row">
              <Button size="sm" blocked={!canStart} onClick={() => { if (canStart) startRoom(); }}>
                Start game
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => open("gamePicker", { currentId: mp.game?.id, seated, onPick: changeFriendGame })}
              >
                Change game
              </Button>
            </div>
            {/* Why Start is blocked, or that it's ready. One always-filled line whose text swaps
                (UI-21), so Close room below never jumps when Start unblocks (UI-23). */}
            <p className="fp-sub fp-start-reason" role="status">
              <SwapText>{canStart ? "Ready to start" : startReason}</SwapText>
            </p>
            <Button variant="ghost" size="sm" onClick={leaveMatch}>Close room</Button>
          </>
        ) : (
          <>
            <p className="fp-sub fp-start-reason" role="status">
              <SwapText>{canStart ? "Waiting for the host to start" : startReason}</SwapText>
            </p>
            <Button variant="ghost" size="sm" onClick={leaveMatch}>Leave room</Button>
          </>
        )}
      </>
    );
  } else if (mode === "enter") {
    key = "enter";
    body = (
      <>
        <p className="fp-sub">Type the 6-digit code your friend shared.</p>
        <CodeInput
          value={code}
          onChange={(v) => { setCode(v); resetFriendJoinError(); }}
          disabled={joining}
          hasError={!!joinError}
        />
        {joinError && <p className="fp-err" role="alert">{joinError}</p>}
        {/* Same size and type as Generate code / Enter code (fp-actions--row), centred alone. */}
        <div className="fp-actions fp-actions--row fp-actions--single">
          <Button size="sm" disabled={code.length < 6 || joining} onClick={() => submitCode()}>
            <SwapText>{joining ? "Joining…" : "Join room"}</SwapText>
          </Button>
        </div>
      </>
    );
  } else {
    key = "menu";
    body = (
      <>
        <SizeStepper value={size} min={bounds.min} max={bounds.max} onChange={setSize} disabled={searching || creating} />
        <div className="fp-actions fp-actions--row">
          <Button size="sm" disabled={searching || creating} onClick={create}>
            <SwapText>{creating ? "Creating…" : "Generate code"}</SwapText>
          </Button>
          <Button variant="secondary" size="sm" disabled={searching || creating} onClick={() => setMode("enter")}>
            Enter code
          </Button>
        </div>
        {/* Only when there's something to say: an always-mounted blank line (plus the flex gap)
            left this view with more empty space at the bottom than the other Multiplayer views.
            The Multiplayer card's AutoHeight glides the size change (UI-23). */}
        <AnimatePresence initial={false}>
          {searching && (
            <motion.p key="fp-hint" className="fp-sub" style={{ fontSize: 12 }} role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              {GAME_IN_PROGRESS}
            </motion.p>
          )}
        </AnimatePresence>
      </>
    );
  }

  // One back control for the whole flow, stepping back a single screen at a
  // time: the code entry returns to the menu, the menu leaves the friend flow.
  // A live lobby or match has no "previous screen" — you leave it, you don't go back.
  const goBack = key === "enter"
    ? (e: MouseEvent<HTMLButtonElement>) => {
      refocusBack.current = document.activeElement === e.currentTarget;
      setMode("menu"); setCode(""); resetFriendJoinError();
    }
    : key === "menu" || key === "login" ? onBack : undefined;

  return (
    <div className="fp">
      <AnimatePresence mode="wait">
        <motion.div key={key} {...swap} className={`fp-body${key === "lobby" ? " fp-body--lobby" : ""}`}>
          {/* Part of its screen, so it leaves and enters with it and never shifts the one fading out. */}
          {goBack && (
            <button ref={key === "menu" ? menuBackRef : undefined} className="mp-back" aria-label="Back" onClick={goBack}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          )}
          {body}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** "Players  − 3 +" — the room size, bounded. The number swaps (UI-21); the buttons go blocked at the bounds.
 *  `labelledBy`: the caller shows the "Players" label itself (the lobby's meta block), so none here. */
function SizeStepper({ value, min, max, onChange, disabled = false, labelledBy }: { value: number; min: number; max: number; onChange: (n: number) => void; disabled?: boolean; labelledBy?: string }) {
  const ownLabelId = useId();
  // Drawn minus/plus in the card's icon stroke rather than text glyphs, so both sit optically centred.
  return (
    <div className="fp-size" role="group" aria-labelledby={labelledBy ?? ownLabelId}>
      {!labelledBy && <span className="fp-size-lbl" id={ownLabelId}>Players</span>}
      <button type="button" className="fp-size-btn" aria-label={`Fewer players (now ${value})`} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <span className="fp-size-num tnum" aria-live="polite"><SwapText>{String(value)}</SwapText></span>
      <button type="button" className="fp-size-btn" aria-label={`More players (now ${value})`} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
  );
}
