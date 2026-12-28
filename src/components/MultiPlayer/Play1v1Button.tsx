import { Button } from "../ui";
import SwapText from "../motion/SwapText";
import type { QuickMatch } from "./useQuickMatch";

const LABELS = ["Play 1v1", "Cancel", "In a match", "Match finished", "Match ended"];

/** One button across idle / searching / in a match / match over: the label swaps inside a reserved box, so pressing
 *  Play 1v1 never replaces or resizes the control. */
export default function Play1v1Button({ match, size }: { match: QuickMatch; size: "sm" | "lg" }) {
  return (
    <Button variant={match.searching ? "ghost" : "primary"} size={size} blocked={match.blocked} onClick={match.press}>
      <SwapText reserveWidth={LABELS}>{match.label}</SwapText>
    </Button>
  );
}
