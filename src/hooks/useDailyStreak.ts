import { useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "../store";
import { readGuestStreak, subscribeGuestStreak } from "../utils/guestStreak";

const readGuest = () => readGuestStreak(new Date());
const serverGuest = () => 0; // localStorage doesn't exist during server rendering

/** The viewer's days in a row: the account streak when signed in (it moves when a play's award receipt
 *  lands), else this browser's guest streak (it moves when a play is recorded). 0 on the server, during
 *  hydration, and while a stored session is still being checked (a cached profile included). `pending`:
 *  that check is running and the cached profile has a streak, so a count is probably on its way. */
export function useDailyStreak(): { count: number; signedIn: boolean; pending: boolean } {
  const { user, authChecked } = useSelector((state: RootState) => state.user);
  const guest = useSyncExternalStore(subscribeGuestStreak, readGuest, serverGuest);
  // A cached profile can carry a stale streak until the session check lands: report it only after that.
  if (user) {
    const days = user.streak_days ?? 0;
    return { count: authChecked ? days : 0, signedIn: true, pending: !authChecked && days > 0 };
  }
  return { count: authChecked ? guest : 0, signedIn: false, pending: false };
}
