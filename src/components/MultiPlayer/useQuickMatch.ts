import { useEffect, useRef, useState } from "react";
import { useMultiplayer, type Notice } from "../../context/MultiplayerContext";
import { GAME_IN_PROGRESS, LEAVE_MATCH_FIRST } from "../../constants/messages";
import type { Difficulty, Game } from "../../types/types";

/**
 * A random 1v1 for `game` (on `level`, when given): what Play1v1Button shows and does, and the one message that belongs next to it.
 * Online play can't start while a solo run, a search or a match is going. The buttons look disabled (Button
 * `blocked`) but a press shows GAME_IN_PROGRESS (LEAVE_MATCH_FIRST once the match is over) in the same view, no
 * popup; it goes after a few seconds.
 */
export function useQuickMatch(game: Game | undefined, soloInProgress: boolean, level?: Difficulty) {
  const { mp, findMatch, leaveMatch } = useMultiplayer();
  const searching = mp.phase === "searching";
  const online = mp.phase !== "idle" && mp.phase !== "lobby";
  const busy = soloInProgress || online;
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
    if (game) void findMatch(game, level);
  };

  return { searching, busy, matchOver, blocked: soloInProgress || (online && !searching), label, hint, message, searchNotice, showHint, press };
}

export type QuickMatch = ReturnType<typeof useQuickMatch>;
