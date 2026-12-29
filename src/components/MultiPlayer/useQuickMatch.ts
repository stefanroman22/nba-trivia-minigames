import { useEffect, useRef, useState } from "react";
import { useMultiplayer, type Notice } from "../../context/MultiplayerContext";
import { GAME_IN_PROGRESS, LEAVE_MATCH_FIRST } from "../../constants/messages";
import { useRoomGuard } from "../../hooks/useRoomGuard";
import type { Difficulty, Game } from "../../types/types";

/**
 * A random 1v1 for `game` (on `level`, when given), or in a random game ("any"): what Play1v1Button shows and does, and the one message that belongs next to it.
 * A solo game never holds it back: its points are saved when the search starts (GameArea). During a match the button
 * looks disabled (Button `blocked`) but a press shows GAME_IN_PROGRESS (LEAVE_MATCH_FIRST once the match is over) in
 * the same view, no popup; it goes after a few seconds.
 */
export function useQuickMatch(game: Game | "any" | undefined, soloInProgress: boolean, level?: Difficulty) {
  const { mp, findMatch, findAnyMatch, leaveMatch } = useMultiplayer();
  const { confirmLeave } = useRoomGuard();
  const searching = mp.phase === "searching";
  const online = mp.phase !== "idle" && mp.phase !== "lobby";
  const busy = online;
  const seriesOn = Boolean(mp.series && !mp.series.done);
  const matchOver = (mp.phase === "results" && !seriesOn) || mp.phase === "ended";
  const label = searching ? "Cancel"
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
  const message = hint ? (matchOver ? LEAVE_MATCH_FIRST : GAME_IN_PROGRESS) : !online && mp.notice ? mp.notice.text : null;

  const press = () => {
    if (searching) return leaveMatch();
    if (busy) return showHint();
    // Only a room can still be open here (asks first).
    if (game) void confirmLeave().then((ok) => { if (ok) void (game === "any" ? findAnyMatch() : findMatch(game, level)); });
  };

  return { searching, busy, matchOver, blocked: online && !searching, label, hint, message, searchNotice, press };
}

export type QuickMatch = ReturnType<typeof useQuickMatch>;
