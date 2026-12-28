import type { PlayerInfo } from "../../types/types";

/** What stands under a player's name: "#K7F3QD" for an account, "Guest" for someone playing without one. */
export function tagOf(p?: PlayerInfo | null): string | null {
  if (p?.guest) return "Guest";
  return p?.id && !p.masked ? `#${p.id}` : null;
}
