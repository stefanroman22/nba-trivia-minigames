import type { LeaderboardScope } from "../hooks/useLeaderboard";

// Global/This week/Friends switcher options of the Leaderboard page.
export const LEADERBOARD_SCOPES: { key: LeaderboardScope; label: string }[] = [
  { key: "global", label: "Global" },
  { key: "weekly", label: "This week" },
  { key: "friends", label: "Friends" },
];

export interface LeaderRow {
  rank: number;
  name: string;
  id: string | null;
  points: number;
  /** The player's rank name (Rookie … GOAT), from the board row's `rank`. */
  rankName?: string;
  /** The row's `photo_version` (0/absent = no photo); the photo URL is friendPhotoUrl(id, photoVersion). */
  photoVersion?: number;
}

export interface SelfRow {
  rank: number;
  name: string;
  id: string | null;
  points: number;
  total: number;
}

// Solid avatar colors keyed by a number, avatarSeed (design comp palette).
export const AVATAR_COLORS = [
  "var(--brand-deep)", "#1D428A", "#007A33", "#860038", "#552583", "#0077C0",
  "#98002E", "#C8102E", "#FEC524", "#00788C", "#1D1160", "#CE1141",
];

export const initials = (name: string): string => {
  if (name === "You") return "YS";
  const letters = (name || "?").replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase();
  return letters || "?";
};

export const avatarBg = (rank: number): string =>
  AVATAR_COLORS[(Math.max(1, rank) - 1) % AVATAR_COLORS.length];

/** The swatch number of a player: from the id, so the colour stays the same on every board and after a new place. */
export const avatarSeed = (u: { id: string | null; rank: number }): number =>
  u.id ? [...u.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) : u.rank;

// Initials colour for a rank swatch: white everywhere (>= 4.5:1), dark on the light gold one.
const AVATAR_DARK_TEXT = "#201005";
export const avatarFg = (rank: number): string =>
  avatarBg(rank) === "#FEC524" ? AVATAR_DARK_TEXT : "#fff";

// The self bar uses a brand gradient like the design.
export const SELF_AVATAR_BG = "linear-gradient(140deg, var(--brand), var(--brand-deep))";
