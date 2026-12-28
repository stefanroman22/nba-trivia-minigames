import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useModal, type MultiplayerInfoContext } from "../../context/ModalContext";
import { useMultiplayer, type Notice } from "../../context/MultiplayerContext";
import { Button } from "../ui";
import { fadeIn } from "../../motion/variants";
import { GAME_IN_PROGRESS, LEAVE_MATCH_FIRST } from "../../constants/messages";
import SwapText from "../motion/SwapText";
import FriendPlay from "./FriendPlay";
import { dropRoomInvite, readRoomInvite } from "../../utils/roomInvite";
import { GuestNameField } from "./GuestName";
import AutoHeight from "../motion/AutoHeight";
import { useCardInView } from "./useInView";
import type { Game } from "../../types/types";

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];
const swap = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.24, ease: EASE },
};

/**
 * One "Multiplayer" card, not two. The default view is a single choice —
 * random 1v1, or a private room — and picking "Play with a friend" swaps the
 * card's content in place for FriendPlay's own flow (code, lobby, seats).
 * A live room always shows its own content regardless of the toggle, since
 * there's nothing left to choose once you're actually in one.
 */
export default function MultiplayerPanel({
  game, soloInProgress,
}: {
  game?: Game;
  /** A solo run is being played: started, and not yet over (result screen or ended in place). */
  soloInProgress: boolean;
}) {
  const { open } = useModal();
  const { mp, self, guest, guestNameProblem, guestRefused, findMatch, findAnyMatch, joinFriendRoom, leaveMatch } = useMultiplayer();
  const [friendMode, setFriendMode] = useState(false);
  const [friendEntering, setFriendEntering] = useState(false);
  const onFriendMode = useCallback((m: "menu" | "enter") => setFriendEntering(m === "enter"), []);

  // Opened from an invite link: the code entry shows with the code filled in, and joins as soon as it is known who is
  // here (an account, or a visitor without one). Tried once; what went wrong shows under the code.
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    const code = readRoomInvite(window.location.search);
    if (!code) return;
    setInvite(code);
    setFriendMode(true);
  }, []);
  const known = !!self || !!guest;
  const inviteTried = useRef(false);
  useEffect(() => {
    if (!invite || !known || inviteTried.current) return;
    inviteTried.current = true;
    joinFriendRoom(invite);
    // A tick later: Next patches the History API in an effect that runs after this one on mount (see MiniGame).
    window.setTimeout(dropRoomInvite, 0);
  }, [invite, known, joinFriendRoom]);

  const inLobby = mp.phase === "lobby";
  const online = mp.phase !== "idle" && !inLobby;
  const showFriend = friendMode || inLobby;
  // The view the card really shows: it runs behind `showFriend` while the other one fades out.
  const [friendShown, setFriendShown] = useState(showFriend);
  // Below the desktop layout the open room can collapse to a slim overview, so the game stays in view.
  const [collapsed, setCollapsed] = useState(false);
  // Reset on the way in as well: Hide can still be tapped while it fades out after the room closed.
  useEffect(() => { setCollapsed(false); }, [inLobby]);
  const searching = mp.phase === "searching";

  // The (i) explains the screen it is pressed on: the choice, the friend menu or code entry, the
  // host's or a guest's lobby, a 1v1 match (or the search for one), the host's or a guest's private match.
  const lobbyHost = !!mp.lobby && mp.lobby.hostUid === self?.id;
  const infoContext: MultiplayerInfoContext =
    inLobby ? (lobbyHost ? "hostLobby" : "guestLobby")
      : searching ? "match"
        : online ? (mp.roomType === "friend" ? (mp.role === "host" ? "hostMatch" : "guestMatch") : "match")
          : friendMode ? (friendEntering ? "friendEnter" : "friendMenu")
            : "choice";

  // Below the desktop layout the card sits under the game: when a room or the code entry opens (or
  // the room is expanded again), glide just far enough to show all of it, actions included; when the
  // room is collapsed, glide back up to the game (MP-17).
  const cardRef = useRef<HTMLDivElement | null>(null);
  const cardView = inLobby ? (collapsed ? "slim" : "lobby") : friendMode && friendEntering && !online ? "enter" : null;
  // Online play can't start while a solo run, a search or a match is going. The buttons look
  // disabled (Button `blocked`) but a press shows GAME_IN_PROGRESS (LEAVE_MATCH_FIRST once the match is over) inside this card — same view, no
  // popup — and the card glides to fit it (AutoHeight); it fades out after a few seconds.
  const busy = soloInProgress || online || searching;
  const seriesOn = Boolean(mp.series && !mp.series.done);
  const matchOver = (mp.phase === "results" && !seriesOn) || mp.phase === "ended";
  const playLabel = searching ? "Cancel"
    : mp.phase === "results" && !seriesOn ? "Match finished"
      : mp.phase === "ended" ? "Match ended"
        : online ? "In a match" : "Play 1v1";
  const [hintShown, setHintShown] = useState(false);
  const hintTimer = useRef<number | null>(null);
  const showHint = () => {
    setHintShown(true);
    if (hintTimer.current) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setHintShown(false), 3500);
  };
  useEffect(() => () => { if (hintTimer.current) window.clearTimeout(hintTimer.current); }, []);
  // On a phase change, before anything shows: a blocked press's hint is about the phase it was pressed in, and
  // the notice that ended a search is remembered as the search's answer.
  const [lastPhase, setLastPhase] = useState(mp.phase);
  const [searchNotice, setSearchNotice] = useState<Notice | null>(null);
  if (lastPhase !== mp.phase) {
    setLastPhase(mp.phase);
    setHintShown(false);
    setSearchNotice(lastPhase === "searching" && mp.phase === "idle" ? mp.notice : null);
  }
  // An error stays in the card: once a solo run has started it is old news, also when that run ends.
  if (soloInProgress && searchNotice) setSearchNotice(null);
  const hint = hintShown && busy;
  const message = hint ? (matchOver ? LEAVE_MATCH_FIRST : GAME_IN_PROGRESS) : !online && mp.notice && mp.notice.text !== guestNameProblem ? mp.notice.text : null;
  // Only a message that answers the player is brought into view (MP-17): a blocked press, a search that just
  // ended, or anything while the open room or the code entry is on screen. A notice never does so during a solo
  // run, nor does the late "+N pts" of a match that was left.
  const answers = hint || (!soloInProgress && mp.notice?.kind !== "points"
    && (cardView === "lobby" || cardView === "enter" || (!!mp.notice && mp.notice === searchNotice)));
  useCardInView(cardRef, cardView, answers ? message : null);

  return (
    <div ref={cardRef} className={`aside-card mp-panel${inLobby ? " is-room" : ""}`}>
      <div className="aside-card-head">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 .01M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
        <h3 className="font-display" style={{ fontSize: 15, marginRight: "auto" }}>Multiplayer</h3>
        <AnimatePresence initial={false}>
          {inLobby && !collapsed && (
            <motion.button key="hide" className="fp-toggle" onClick={() => setCollapsed(true)} aria-label="Collapse room details" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
              Hide
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M18 15l-6-6-6 6" /></svg>
            </motion.button>
          )}
        </AnimatePresence>
        <button className="info-btn" aria-label="How multiplayer works" onClick={() => open("multiplayerInfo", { context: infoContext })}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
        </button>
      </div>

      {/* Glides to each state's height (choice -> code/lobby -> match) instead of snapping. */}
      <AutoHeight className="mp-glide">
      {/* A visitor without an account says who they are here, above both ways to play. In a room, their own seat
          has it; while a game or a series is on the name is fixed, so it is gone. Between two games it is back,
          without Log in, which would end the match. */}
      <AnimatePresence initial={false}>
        {guest && !guestRefused && (mp.phase === "idle" || searching || matchOver) && (
          <motion.div key="guest-name" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <GuestNameField locked={searching || mp.friendPending !== null} login={!matchOver} />
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait" onExitComplete={() => setFriendShown(showFriend)}>
        {showFriend ? (
          <motion.div key="friend" {...swap} className="mp-friend">
            {game && (
              <FriendPlay
                game={game}
                invite={invite}
                blocked={soloInProgress}
                collapsed={collapsed}
                onExpand={() => setCollapsed(false)}
                onBack={() => { setFriendMode(false); setInvite(null); }}
                onModeChange={onFriendMode}
              />
            )}
          </motion.div>
        ) : (
          <motion.div key="choice" {...swap} className="mp-choice">
            {guest && guestRefused ? (
              <>
                <p className="fp-sub">Challenge a random opponent, or set up a private room with friends.</p>
                <Button variant="secondary" size="lg" onClick={() => open("login")}>Log in to play online</Button>
              </>
            ) : (
              <>
              <div className="mp-row">
                {/* One button across idle / searching / in a match / match over: the label swaps inside a
                    reserved box, so pressing Play 1v1 never replaces or resizes the control. */}
                <Button
                  variant={searching ? "ghost" : "primary"}
                  size="sm"
                  blocked={soloInProgress || (online && !searching)}
                  onClick={() => {
                    if (searching) return leaveMatch();
                    if (soloInProgress || online) return showHint();
                    if (game) findMatch(game);
                  }}
                >
                  <SwapText reserveWidth={["Play 1v1", "Cancel", "In a match", "Match finished", "Match ended"]}>{playLabel}</SwapText>
                </Button>
                <Button variant="secondary" size="sm" blocked={busy} onClick={() => (busy ? showHint() : setFriendMode(true))}>
                  Play with a friend
                </Button>
              </div>
              {/* The 1v1 in any game. Its real button is still to be designed (Stefan, 2026-12-28). */}
              <AnimatePresence initial={false}>
                {!busy && (
                  <motion.button key="any" type="button" className="mp-any" onClick={() => findAnyMatch()} variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    Or play a random game 1v1
                  </motion.button>
                )}
              </AnimatePresence>
              </>
            )}

          </motion.div>
        )}
      </AnimatePresence>
      {/* One message slot under either view: the blocked-press hint, otherwise anything that went
          wrong before a match (session expired, server unreachable, already in a match). These used
          to show only inside a live match, so a failed Play 1v1 looked like nothing happened. It comes in
          under the view it belongs to: during the swap it would jump to the new view's end. */}
      <AnimatePresence initial={false}>
        {message && friendShown === showFriend && (
          <motion.p key="mp-hint" className="fp-sub mp-hint" role="status" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <SwapText>{message}</SwapText>
          </motion.p>
        )}
      </AnimatePresence>
      </AutoHeight>
    </div>
  );
}
