import { useDailyStreak } from "../hooks/useDailyStreak";
import SwapText from "./motion/SwapText";

/** The one wording of the counter, "1 day in a row" / "4 days in a row": the line below and the home page's. */
export function StreakDays({ count }: { count: number }) {
  return <><span className="dstreak-num tnum">{count}</span> {count === 1 ? "day" : "days"} in a row</>;
}

interface DailyStreakLineProps {
  /** A count is on its way (the award receipt of a signed-in player who just scored, or the session
   *  check on the locked screen): hold the line's height until it lands, so nothing around it moves (Rule 6.2). */
  reserve?: boolean;
}

/** "4 days in a row", for guests and signed-in players: the daily games' end panel (ScorePanel `streak`)
 *  and their locked idle screen. No streak and none coming: no node at all (Rule 4.2a). */
export default function DailyStreakLine({ reserve = false }: DailyStreakLineProps) {
  const { count, signedIn } = useDailyStreak();
  // A guest's count is stored before the panel shows, so only the account's can still be coming.
  if (count === 0 && !(reserve && signedIn)) return null;
  return (
    <p className="dstreak-end">
      {/* The whole line is one swap: "day" / "days" and the centring change with the number. */}
      <SwapText swapKey={count}>
        {count > 0 && <StreakDays count={count} />}
      </SwapText>
    </p>
  );
}
