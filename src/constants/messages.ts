/** The one wording for "you can't start or switch something while a game (or a search) is running":
 *  the game rail's popup, the Multiplayer card and the friend-room screen all show exactly this. */
export const GAME_IN_PROGRESS = "Close or finish current game first.";

/** The same press once the match is over but not left yet (its results or "Match ended" are on the stage). */
export const LEAVE_MATCH_FIRST = "Leave this match first.";

/** Every in-game message (GAME_DESIGN_CONSTRAINTS Rule 6.0). Right: `correct` (Fan Favorites: `fansSaid`); an answer revealed: `was` / `wasThe`;
 *  wrong with the answer still hidden: "Not …"; no-ops: the last three. No full stops. */
export const FEEDBACK = {
  /** `Correct! +60`. */
  correct: (points: number) => `Correct! +${points.toLocaleString("en-US")}`,
  /** Fan Favorites' find: how many of the 100 fans gave that answer. */
  fansSaid: (count: number) => `+${count} ${count === 1 ? "fan" : "fans"} said it!`,
  was: (name: string) => `It was ${name}`,
  /** Teams: "It was the Utah Jazz". */
  wasThe: (team: string) => `It was the ${team}`,
  notInLineup: "Not in this lineup",
  notOnBoard: "Not on the board",
  notHim: "Not him",
  notAFit: "Not a fit here",
  /** A wrong answer given before. */
  alreadyTried: "Already tried",
  /** A right answer given before. */
  alreadyFound: "Already found",
  /** LeContexto's hint: a closer player, with his rank. */
  hint: (name: string, rank: number) => `Hint: ${name} #${rank}`,
  /** The typed name is nobody we know. */
  notFound: "Player not found",
} as const;

/** The score line's lead-in on a win (Rule 7.1); a loss has none. */
export const WIN_LABEL = {
  /** Games with one answer. */
  answer: "Got it!",
  /** Games with a board to fill. */
  board: "Board cleared!",
} as const;

/** The answer field's placeholders (Rule 4.8). */
export const PLACEHOLDER = {
  player: "Name the player…",
  team: "Name the team…",
  winner: "Name the winner…",
  answer: "Name an answer…",
  /** Tic-Tac-Toe while no square is chosen. */
  pickSquare: "Pick a square…",
} as const;
