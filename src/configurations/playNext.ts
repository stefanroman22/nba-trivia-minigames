/** "Play next" on a game's own page (PlayNext.tsx): two similar games, each with the reason to play it. */
export interface NextPick { before: string; /** urlPath of the game; its name is the link. */ to: string; after: string }

export const PLAY_NEXT: Record<string, readonly [NextPick, NextPick]> = {
  "wordle": [
    { before: "Rather guess by team, age and position? Play ", to: "/who-are-ya", after: ", with a blurred photo that sharpens after every miss." },
    { before: "Want a second daily puzzle? ", to: "/contexto", after: " tells you how close each player you name is to the secret one." },
  ],
  "who-are-ya": [
    { before: "Rather guess a last name in five tries? Play the daily ", to: "/wordle", after: "." },
    { before: "Know players by the teams they played for? Try the ", to: "/career-path", after: "." },
  ],
  "contexto": [
    { before: "Want a photo and clear clues? Guess the player in ", to: "/who-are-ya", after: "" },
    { before: "Still have today's other puzzle to do? Play ", to: "/wordle", after: "." },
  ],
  "career-path": [
    { before: "Rather work from a photo than from a career? Play ", to: "/who-are-ya", after: "" },
    { before: "Know who played where? Use it on the grid in ", to: "/tictactoe", after: "." },
  ],
  "tictactoe": [
    { before: "Good at who played for which team? Name the player from his teams in the ", to: "/career-path", after: "." },
    { before: "Like finding links between players? ", to: "/contexto", after: " ranks every player you name by how similar he is to the secret one." },
  ],
  "starting-five": [
    { before: "Remember careers as well as lineups? Play the ", to: "/career-path", after: "." },
    { before: "From one night to a whole series: pick the winners of real playoff series in ", to: "/series-winner", after: "." },
  ],
  "series-winner": [
    { before: "Know who was on the floor? Name the lineup of a real game in ", to: "/starting-five", after: "." },
    { before: "Done with playoffs? Name the season's best in ", to: "/guess-mvps", after: "." },
  ],
  "guess-mvps": [
    { before: "One step harder: name a player from his teams in the ", to: "/career-path", after: "." },
    { before: "From awards to playoffs: pick the winners in ", to: "/series-winner", after: "." },
  ],
  "name-logo": [
    { before: "Know the teams? Now name players who played for them in ", to: "/tictactoe", after: "." },
    { before: "Two teams, one playoff series: who won? Play ", to: "/series-winner", after: "." },
  ],
  "fan-favorites": [
    { before: "Want to see where the fans stand on dream matchups? Vote in ", to: "/who-would-win", after: "" },
    { before: "Rather have one right answer? Guess the player in ", to: "/who-are-ya", after: "" },
  ],
  "who-would-win": [
    { before: "Want to guess what other fans think? Play ", to: "/fan-favorites", after: "." },
    { before: "Rather pick winners of series that were really played? Try ", to: "/series-winner", after: "." },
  ],
};
