/** The home page's Play 1v1 pressed while a match is running. */
export const GAME_IN_PROGRESS = "Close or finish current game first.";

/** The same press once the match is over but not left yet (its results or "Match ended" are on the stage). */
export const LEAVE_MATCH_FIRST = "Leave this match first.";

/** The `color` of a right answer's message: it is not drawn. The board shows the answer and the orange score its points
 *  (Rule 6.0); only screen readers hear the words. */
export const ON_BOARD = "on-board";
/** The same for LeContexto's ranks (a guess, a hint): the new row in the list shows it. The page still goes along with the growing
 *  list, so what stands under the field stays on screen (Rule 4.9). */
export const IN_LIST = "in-list";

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
  /** Fan Favorites: a right answer that is not one of the board's top answers; it costs nothing. */
  notATopAnswer: "Right, but not a top answer",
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

/** The answer field's placeholders (Rule 4.8). */
export const PLACEHOLDER = {
  player: "Name the player…",
  team: "Name the team…",
  winner: "Name the winner…",
  answer: "Name an answer…",
  /** Tic-Tac-Toe while no square is chosen. */
  pickSquare: "Pick a square…",
  /** The same once Steal is on. */
  pickSteal: "Pick a square to steal…",
} as const;
