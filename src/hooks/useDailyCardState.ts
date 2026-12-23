import { useEffect, useState } from "react";
import {
  DAILY_COPY, DAILY_LOCK_GAMES, fetchDailyStatus, isDailyLockGame, type DailyLockGame, type DailyStatus,
} from "../utils/wordleDaily";
import { dailyCountdownText } from "../utils/dailyCountdown";
import { loadDailyBoard } from "../utils/dailyResume";

export interface DailyCardState {
  locked: boolean;
  label: string | null;
}

const UNLOCKED: DailyCardState = { locked: false, label: null };

/** Home-card state for the daily games (Wordle, Contexto): whether today's play
 *  is used up (an unfinished board saved for today still counts as playable) and the "Next Wordle in 5h 12m" label, per game. Client-only — the
 *  first render (and the server render) is always unlocked with no label, i.e.
 *  "Play now"; a failed status call stays there too. `card(id)` is unlocked for
 *  every game without a daily lock. `openDaily` is the first daily still to play today
 *  (or to finish: a resumable board counts); null until a
 *  status answers (and when it fails), so nothing claims "open" on a guess. */
export function useDailyCardState(): {
  card: (id: string) => DailyCardState;
  anyLocked: boolean;
  openDaily: DailyLockGame | null;
} {
  const [statuses, setStatuses] = useState<Partial<Record<DailyLockGame, DailyStatus | null>>>({});
  const [now, setNow] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all(DAILY_LOCK_GAMES.map((g) => fetchDailyStatus(g).then((s) => [g, s] as const))).then((pairs) => {
      if (!alive) return;
      setNow(Date.now());
      // A locked day with an unfinished board saved on this device (for the server's day) is still
      // playable: the card stays "Play now" and the game page resumes the board (utils/dailyResume.ts).
      // Read here, in the effect: the page is server-rendered. Read whenever the server names a day, locked
      // or not: the read is what drops a board saved on a past day.
      setStatuses(Object.fromEntries(pairs.map(([g, s]) => {
        const board = s?.day ? loadDailyBoard(g, s.day) : null;
        return [g, s?.locked && board ? { ...s, locked: false } : s] as const;
      })));
    });
    return () => {
      alive = false;
    };
  }, []);

  const states = Object.fromEntries(
    DAILY_LOCK_GAMES.map((g) => {
      const s = statuses[g];
      const label = s?.locked ? dailyCountdownText(DAILY_COPY[g].short, s.nextResetAt, now) : null;
      return [g, { locked: label !== null, label }];
    })
  ) as Record<DailyLockGame, DailyCardState>;
  const anyLocked = DAILY_LOCK_GAMES.some((g) => states[g].locked);
  const openDaily = DAILY_LOCK_GAMES.find((g) => statuses[g] && !states[g].locked) ?? null;

  // Tick once a minute while a countdown is showing; once it reaches zero the
  // label turns null, `locked` drops and the interval is cleared.
  useEffect(() => {
    if (!anyLocked) return;
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [anyLocked]);

  return { card: (id: string) => (isDailyLockGame(id) ? states[id] : UNLOCKED), anyLocked, openDaily };
}
