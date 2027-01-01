
import type { Difficulty, Game } from "../types/types";
import { fetchGamePool, fetchSharedRound, fetchWholePool } from "./pool";
import { playContextoDaily, playWordleDaily } from "./wordleDaily";
import { fetchQuestion } from "./questions";
import { showErrorAlert } from "./Alerts";
import {
  ANSWER_POINTS, ANSWERS_PER_GAME, CAREER_PATH_COST, CAREER_PATH_MAX, CONTEXTO_COST, CONTEXTO_HINT_COST, CONTEXTO_MAX, FAN_FAVORITES_MAX,
  SERIES_POINTS, SERIES_ROUNDS, TTT_CELLS, TTT_POINTS, WHO_ARE_YA_COST, WHO_ARE_YA_MAX, WORDLE_SOLO_PER_GUESS,
  tttScore, wordlePoints,
} from "./gameScoring";
import { HINT_AFTER, HINT_EVERY } from "./contextoHint";
import { WWW_MAX_POINTS, WWW_POINTS_MAJORITY, WWW_POINTS_MINORITY } from "./whoWouldWinPoints";
import playoffSeriesBg from "../assets/Games Backrounds/playoff_series.jpg";
import guessLogoBg from "../assets/Games Backrounds/guess_the_logo.jpg";
import mvpBg from "../assets/Games Backrounds/mvp.jpg";
import startingFiveBg from "../assets/Games Backrounds/starting_five.jpg";
import wordleBg from "../assets/Games Backrounds/wordle.jpg";
import comingSoonBg from "../assets/Games Backrounds/coming_soon.jpg";
// Asset debt: the 12 scaffolded games reuse existing backgrounds until each
// gets its own art (find_connections/guess_player/basketball_positions were
// pre-assigned; the rest are spread across the remaining jpgs).
import thumb_fan_favorites from "../assets/Games Backrounds/thumb_fan_favorites.jpg";
import thumb_heatmap from "../assets/Games Backrounds/thumb_heatmap.jpg";
import thumb_connections from "../assets/Games Backrounds/thumb_connections.jpg";
import thumb_career_path from "../assets/Games Backrounds/thumb_career_path.jpg";
import thumb_nba_grid from "../assets/Games Backrounds/thumb_nba_grid.jpg";
import thumb_who_are_ya from "../assets/Games Backrounds/thumb_who_are_ya.jpg";
import thumb_tictactoe from "../assets/Games Backrounds/thumb_tictactoe.jpg";
import thumb_bingo from "../assets/Games Backrounds/thumb_bingo.jpg";
import thumb_contexto from "../assets/Games Backrounds/thumb_contexto.jpg";
import thumb_pack_five from "../assets/Games Backrounds/thumb_pack_five.jpg";
import thumb_superdraft from "../assets/Games Backrounds/thumb_superdraft.jpg";
import thumb_imposter from "../assets/Games Backrounds/thumb_imposter.jpg";
import thumb_who_would_win from "../assets/Games Backrounds/thumb_who_would_win.jpg";
// 160x160 copies of the same art for the 40x40 rail thumbnails (assets/Games Backrounds/rail).
import playoffSeriesBgRail from "../assets/Games Backrounds/rail/playoff_series.jpg";
import guessLogoBgRail from "../assets/Games Backrounds/rail/guess_the_logo.jpg";
import mvpBgRail from "../assets/Games Backrounds/rail/mvp.jpg";
import startingFiveBgRail from "../assets/Games Backrounds/rail/starting_five.jpg";
import wordleBgRail from "../assets/Games Backrounds/rail/wordle.jpg";
import comingSoonBgRail from "../assets/Games Backrounds/rail/coming_soon.jpg";
import thumb_fan_favoritesRail from "../assets/Games Backrounds/rail/thumb_fan_favorites.jpg";
import thumb_heatmapRail from "../assets/Games Backrounds/rail/thumb_heatmap.jpg";
import thumb_connectionsRail from "../assets/Games Backrounds/rail/thumb_connections.jpg";
import thumb_career_pathRail from "../assets/Games Backrounds/rail/thumb_career_path.jpg";
import thumb_nba_gridRail from "../assets/Games Backrounds/rail/thumb_nba_grid.jpg";
import thumb_who_are_yaRail from "../assets/Games Backrounds/rail/thumb_who_are_ya.jpg";
import thumb_tictactoeRail from "../assets/Games Backrounds/rail/thumb_tictactoe.jpg";
import thumb_bingoRail from "../assets/Games Backrounds/rail/thumb_bingo.jpg";
import thumb_contextoRail from "../assets/Games Backrounds/rail/thumb_contexto.jpg";
import thumb_pack_fiveRail from "../assets/Games Backrounds/rail/thumb_pack_five.jpg";
import thumb_superdraftRail from "../assets/Games Backrounds/rail/thumb_superdraft.jpg";
import thumb_imposterRail from "../assets/Games Backrounds/rail/thumb_imposter.jpg";
import thumb_who_would_winRail from "../assets/Games Backrounds/rail/thumb_who_would_win.jpg";

export const handleErrorDefault = async (error: { title: string; message: string }) => {
  void showErrorAlert(error.message, error.title);
};

export const fetchGameData = async (endpoint : string) => {
  try {
    const res = await fetch(endpoint, {
      method: "GET",
      credentials: "include",
    });

    if (!res.ok) {
      throw new Error(`HTTP error! status: ${res.status}`);
    }

    const data = await res.json();
    return { success: true, data: data.series || [] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (err: any) {
    let error = {
      title: "Unable to connect to the server",
      message: "Please check your internet connection or try again later.",
    };

    if (err.message.includes("timed out")) {
      error = {
        title: "Server Timeout",
        message:
          "The NBA stats service is taking too long to respond. Please try again later.",
      };
    }

    return { success: false, error };
  }
};

// The texts below never contain a points number: they are computed from utils/gameScoring.ts, so they follow a change.
const byLevel = (p: Record<Difficulty, number>) => `${p.easy} points on Easy, ${p.medium} on Medium, ${p.hard} on Hard`;
const WORDLE_MAX = wordlePoints(0, false);
const levels = (p: Record<Difficulty, number>) => [
  { key: "easy", label: "Easy", points: p.easy },
  { key: "medium", label: "Medium", points: p.medium },
  { key: "hard", label: "Hard", points: p.hard },
] as const;

export const games: Game[] = [
  {
    id: "tictactoe",
    name: "NBA Tic-Tac-Toe",
    tag: "DUEL",
    seoTitle: "NBA Tic-Tac-Toe Grid: Solo or 1v1 Online",
    description: "Fill the 3x3 grid: name an NBA player who fits both the row and the column. Solo or 1v1 online.",
    seoDescription: "Basketball tic-tac-toe on a 3x3 grid: name an NBA player who fits each row and column. Fill the board solo or duel 1v1 online. Free, no sign-up needed.",
    intro: "Tic-tac-toe where every cell is an NBA riddle. Fill the board solo, or duel someone online.",
    rules: [
      { n: "1", t: "Pick a cell, then name a player who fits its row + column. Each player once." },
      { n: "2", t: `Fill all ${TTT_CELLS} cells in 3 minutes. A cell pays ${byLevel(TTT_POINTS)}. A full board pays one cell extra, up to ${tttScore(TTT_CELLS, TTT_POINTS.hard)}.` },
      { n: "3", t: "Online it's a duel: 25s turns, 3 steals each, three in a row wins." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Tic-tac-toe where every cell is an NBA riddle. Fill the board before the clock runs out.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Fill all 9 cells by naming a valid player for each; a player counts once.</li>
          <li><strong>Clock:</strong> 3 minutes for the board.</li>
          <li><strong>Reward:</strong> A cell pays ${byLevel(TTT_POINTS)}. A full board pays one cell extra, up to ${tttScore(TTT_CELLS, TTT_POINTS.hard)} points.</li>
          <li><strong>Online:</strong> a duel. 25s turns, 3 steals each, three in a row wins.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Chalking the duel board...",
    backgroundImage: `url('${thumb_tictactoe.src}')`,
    urlPath: "/tictactoe",
    pointsPerCorrect: TTT_POINTS.medium,
    maxPoints: tttScore(TTT_CELLS, TTT_POINTS.hard),
    difficulties: levels(TTT_POINTS),
    roundsLabel: "1 board · 3 min",
    fetchData: (opts) => fetchQuestion("tictactoe", undefined, opts?.difficulty),
    handleError: handleErrorDefault,
  },
  {
    id: "series-winner",
    name: "Guess the Series Winner",
    seoTitle: "NBA Playoff Series Quiz: Guess the Winner",
    tag: "PREDICT",
    description: "Pick the winner between two teams from a real NBA playoff series.",
    seoDescription: `Guess the winner of real NBA playoff series. Two teams from a historic matchup, five rounds, ${SERIES_POINTS.easy} to ${SERIES_POINTS.hard} points per correct call. Free NBA trivia quiz.`,
    intro: "Travel back through historic NBA playoff series and prove you remember who came out on top.",
    rules: [
      { n: "1", t: "Two teams from a real playoff series are shown each round." },
      { n: "2", t: "Tap the team you think won that series." },
      { n: "3", t: `5 rounds per game. A correct call pays ${byLevel(SERIES_POINTS)}. Up to ${SERIES_POINTS.hard * SERIES_ROUNDS}.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Travel back in time and test your knowledge of historic NBA playoff matchups.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Select the team that won the specific playoff series displayed.</li>
          <li><strong>Format:</strong> 5 rounds per game.</li>
          <li><strong>Reward:</strong> A correct prediction pays ${byLevel(SERIES_POINTS)}. Up to ${SERIES_POINTS.hard * SERIES_ROUNDS} points.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Fetching playoff series...",
    backgroundImage: `url('${playoffSeriesBg.src}')`,
    urlPath: "/series-winner",
    pointsPerCorrect: SERIES_POINTS.medium,
    maxPoints: SERIES_POINTS.hard * SERIES_ROUNDS,
    difficulties: levels(SERIES_POINTS),
    fetchData: (opts) => opts?.ids
      ? fetchSharedRound("playoff", opts.ids)
      : fetchGamePool("playoff", SERIES_ROUNDS, opts?.difficulty, opts?.peek),
    handleError: handleErrorDefault,
  },
  {
    id: "name-logo",
    name: "Name the NBA Club",
    seoTitle: "Guess the NBA Logo: Team Logo Quiz",
    tag: "LOGOS",
    description: "Only real fans name every logo.",
    seoDescription: `Name the NBA franchise behind each team logo. Five rounds, ${ANSWER_POINTS["name-logo"]} points per correct answer. A free NBA logo quiz you can play right in your browser.`,
    intro: "How sharp is your eye for NBA branding? Name the team behind the badge.",
    rules: [
      { n: "1", t: "A team logo appears each round." },
      { n: "2", t: "Type or pick the matching franchise." },
      { n: "3", t: `5 rounds. ${ANSWER_POINTS["name-logo"]} points per correct answer.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>How well do you know NBA branding? Identify the franchise belonging to the logo shown.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Correctly identify the team name associated with the logo.</li>
          <li><strong>Format:</strong> 5 rounds per game.</li>
          <li><strong>Reward:</strong> ${ANSWER_POINTS["name-logo"]} points per correct answer.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Fetching logos...",
    backgroundImage: `url('${guessLogoBg.src}')`,
    urlPath: "/name-logo",
    pointsPerCorrect: ANSWER_POINTS["name-logo"],
    maxPoints: ANSWER_POINTS["name-logo"] * ANSWERS_PER_GAME,
    fetchData: () => fetchGamePool("name-logo", 5),
    handleError: handleErrorDefault,
  },
  {
    id: "guess-mvps",
    name: "Guess the Award Winner",
    seoTitle: "NBA MVP Quiz: Guess the Award Winners",
    tag: "LEGENDS",
    description: "MVP, Finals MVP, best defender, top rookie, sixth man. Who won?",
    seoDescription: "Name the NBA award winner for each season shown: MVP, Finals MVP, Defensive Player, Rookie or Sixth Man. Five questions, free to play.",
    intro: "Legends collect the hardware. Recall who took each award, season by season.",
    rules: [
      { n: "1", t: "A season and an award: MVP, Finals MVP, Defensive Player, Rookie or Sixth Man." },
      { n: "2", t: "Choose the player who won it that year." },
      { n: "3", t: `5 seasons. ${ANSWER_POINTS["guess-mvps"]} points per correct answer.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Legends collect the hardware. Can you recall who took home each award?</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Select the player who won the award shown (MVP, Finals MVP, Defensive Player, Rookie of the Year or Sixth Man) for that season.</li>
          <li><strong>Format:</strong> 5 seasons per game.</li>
          <li><strong>Reward:</strong> ${ANSWER_POINTS["guess-mvps"]} points per correct answer.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Fetching seasons...",
    backgroundImage: `url('${mvpBg.src}')`,
    urlPath: "/guess-mvps",
    pointsPerCorrect: ANSWER_POINTS["guess-mvps"],
    maxPoints: ANSWER_POINTS["guess-mvps"] * ANSWERS_PER_GAME,
    fetchData: () => fetchGamePool("mvps", 5),
    handleError: handleErrorDefault,
  },
  {
    id: "starting-five",
    name: "Fill in the Starting 5",
    seoTitle: "NBA Starting Five Quiz: Guess the Lineup",
    tag: "LINEUPS",
    description: "Remember who actually started that night.",
    seoDescription: `Fill in the real starting five of a historic NBA game, point guard to center. Three lives, ${ANSWER_POINTS["starting-five"]} points per player, ${ANSWER_POINTS["starting-five"] * ANSWERS_PER_GAME} for the lineup. Free NBA lineup trivia.`,
    intro: "Be the coach's memory.",
    rules: [
      { n: "1", t: "A real game and its winner are shown." },
      { n: "2", t: "Fill all 5 positions (PG, SG, SF, PF, C)." },
      { n: "3", t: `3 lives. ${ANSWER_POINTS["starting-five"]} points per player, ${ANSWER_POINTS["starting-five"] * ANSWERS_PER_GAME} for the full lineup.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>You are the coach's memory. Recall the full starting lineup for the winning team of a specific match.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Fill in all 5 positions (PG, SG, SF, PF, C).</li>
          <li><strong>Lives:</strong> You have 3 lives. Each wrong guess costs 1 life.</li>
          <li><strong>High Stakes:</strong> Complete the full lineup to win the round.</li>
          <li><strong>Reward:</strong> ${ANSWER_POINTS["starting-five"]} points per player, ${ANSWER_POINTS["starting-five"] * ANSWERS_PER_GAME} for a perfect completion.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Fetching NBA game...",
    backgroundImage: `url('${startingFiveBg.src}')`,
    urlPath: "/starting-five",
    pointsPerCorrect: ANSWER_POINTS["starting-five"],
    maxPoints: ANSWER_POINTS["starting-five"] * ANSWERS_PER_GAME,
    roundsLabel: "1 lineup · 3 lives",
    fetchData: () => fetchGamePool("starting-five", 1),
    handleError: handleErrorDefault,
  },
  {
    id: "wordle",
    name: "NBA Wordle",
    tag: "DAILY",
    description: "Guess the NBA player's last name in five tries. A new name every day.",
    seoDescription: "NBA Wordle: guess the mystery NBA player's name in five tries with Wordle-style green and orange letter hints. A new puzzle every day, free to play.",
    intro: "The classic word game for hoops fans.",
    rules: [
      { n: "1", t: "Green = right letter & spot, yellow = wrong spot, gray = not in name." },
      { n: "2", t: "You have 5 attempts. After the third miss you get a clue: his team and years." },
      { n: "3", t: `First-try solve scores a ${WORDLE_MAX}-point jackpot.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>The classic word game for NBA fanatics. Guess the mystery player's <strong>Last Name</strong>.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Color Clues:</strong> Green (correct spot), Yellow (wrong spot), Gray (wrong letter).</li>
          <li><strong>Challenge:</strong> You have <strong>5 attempts</strong> to solve the puzzle.</li>
          <li><strong>Clue:</strong> After your third miss you see the player's team and years.</li>
          <li><strong>Jackpot:</strong> Guess correctly on the first try to win <strong>${WORDLE_MAX} points</strong>!</li>
          <li> For each wrong attempt you get a ${WORDLE_SOLO_PER_GUESS} points deduction.</li>
        </ul>
         <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Fetching NBA game...",
    backgroundImage: `url('${wordleBg.src}')`,
    urlPath: "/wordle",
    pointsPerCorrect: WORDLE_SOLO_PER_GUESS,
    maxPoints: WORDLE_MAX,
    // One play per day, server-gated — see src/utils/wordleDaily.ts. Unlike
    // every other single-player game, this is NOT a locally-sampled pool.
    roundsLabel: "Daily · 5 guesses",
    fetchData: () => playWordleDaily(),
    handleError: handleErrorDefault,
  },
  {
    id: "fan-favorites",
    name: "Fan Favorites",
    seoTitle: "NBA Fan Favorites Quiz: Guess the Top Answers",
    tag: "SURVEY",
    description: "Can you find out what other 100 NBA fans answered?",
    seoDescription: "We asked 100 NBA fans a question. Guess their most popular answers to reveal the board before your three hearts run out. Free NBA survey trivia.",
    intro: "Think like the crowd. The most popular answers score the board.",
    rules: [
      { n: "1", t: "We asked 100 NBA fans a question. Their top answers are hidden on the board." },
      { n: "2", t: "Type answers to reveal them. 3 hearts. A miss costs one." },
      { n: "3", t: `Clear the whole board for ${FAN_FAVORITES_MAX} points.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Think like the crowd. We asked 100 NBA fans a question. Can you find every answer they gave?</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Reveal every hidden answer on the survey board.</li>
          <li><strong>Lives:</strong> You have 3 hearts. A guess that's not on the board costs 1.</li>
          <li><strong>Reward:</strong> Clear the whole board for ${FAN_FAVORITES_MAX} points.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Surveying the fans...",
    backgroundImage: `url('${thumb_fan_favorites.src}')`,
    urlPath: "/fan-favorites",
    pointsPerCorrect: 50,
    maxPoints: FAN_FAVORITES_MAX,
    roundsLabel: "1 survey",
    fetchData: () => fetchGamePool("fan-favorites", 1),
    handleError: handleErrorDefault,
  },
  {
    id: "heatmap",
    name: "The Heatmap",
    tag: "HEX",
    description: "Claim the board one hex at a time.",
    intro: "A board of NBA criteria.",
    rules: [
      { n: "1", t: "Tap a hex. Each one is an NBA criterion (team, award, stat, draft…)." },
      { n: "2", t: "Name a player who fits that hex AND every neighbouring hex." },
      { n: "3", t: "+50 per claimed hex. Profile points cap at 300 per session." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>A hex board of NBA criteria. Claim territory by naming the right players.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Claim hexes. A valid player must match the hex <strong>and all its neighbours</strong>.</li>
          <li><strong>Scoring:</strong> +50 points per claimed hex (profile contribution capped at 300).</li>
          <li><strong>Tip:</strong> Corner hexes have fewer neighbours. Start there.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Heating up the hexes...",
    backgroundImage: `url('${thumb_heatmap.src}')`,
    urlPath: "/heatmap",
    pointsPerCorrect: 50,
    maxPoints: 300,
    roundsLabel: "1 board",
    fetchData: () => fetchGamePool("heatmap", 1),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "connections",
    name: "NBA Connections",
    tag: "GROUPS",
    description: "16 players hide 4 links.",
    intro: "Four hidden connections tie the board together. Spot the traps.",
    rules: [
      { n: "1", t: "Select exactly 4 players you think share a link, then submit." },
      { n: "2", t: "5 hearts. A wrong group costs one. 'One away!' means 3 of 4." },
      { n: "3", t: "+50 per solved group. Clear the board for 200." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Sixteen NBA players, four secret groups. Find what connects them.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Submit groups of 4 players sharing a hidden link.</li>
          <li><strong>Lives:</strong> 5 hearts. Each wrong submission costs 1.</li>
          <li><strong>Reward:</strong> 50 points per group, 200 for a clean board.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Shuffling the board...",
    backgroundImage: `url('${thumb_connections.src}')`,
    urlPath: "/connections",
    pointsPerCorrect: 50,
    maxPoints: 200,
    roundsLabel: "1 board",
    fetchData: () => fetchGamePool("connections", 1),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "career-path",
    name: "Career Path Challenge",
    seoTitle: "NBA Career Path Quiz: Guess the Player",
    tag: "JOURNEY",
    description: "Whose career path is this?",
    seoDescription: "Name the NBA player from his career path, revealed team by team with years, games and points per game. Fewer misses, more points.",
    intro: "One career, card by card. Name the player before the trail runs out.",
    rules: [
      { n: "1", t: "The first team stint is revealed: years, team, GP, PPG." },
      { n: "2", t: "Each wrong guess flips the next card. Guesses = number of teams." },
      { n: "3", t: `Score = ${CAREER_PATH_MAX}, minus ${CAREER_PATH_COST} per wrong guess. Run out and it's 0.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Follow the journey. A mystery player's career unfolds one team card at a time.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Name the player from as few revealed stints as possible.</li>
          <li><strong>Guesses:</strong> One per team on his path. Each miss flips a card.</li>
          <li><strong>Reward:</strong> ${CAREER_PATH_MAX} points, −${CAREER_PATH_COST} per wrong guess.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Tracing the career path...",
    backgroundImage: `url('${thumb_career_path.src}')`,
    urlPath: "/career-path",
    pointsPerCorrect: CAREER_PATH_COST,
    maxPoints: CAREER_PATH_MAX,
    roundsLabel: "1 career",
    fetchData: () => fetchQuestion("career-path"),
    handleError: handleErrorDefault,
  },
  {
    id: "nba-grid",
    name: "NBA Grid",
    tag: "GRID",
    description: "Nine squares. Every one needs a name.",
    intro: "Nine cells, nine guesses. Rare answers earn the bragging rights.",
    rules: [
      { n: "1", t: "Each cell crosses two criteria (franchise, award, stat, draft…)." },
      { n: "2", t: "9 guesses total. A wrong answer burns one." },
      { n: "3", t: "+30 per cell (270 perfect) + a rarity score for your share card." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>The classic criteria grid. Every cell needs a player who fits its row AND column.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Fill all 9 cells with valid players.</li>
          <li><strong>Guesses:</strong> 9 total. Wrong answers burn one.</li>
          <li><strong>Reward:</strong> 30 points per cell; rare picks lower your rarity score.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Drawing the grid...",
    backgroundImage: `url('${thumb_nba_grid.src}')`,
    urlPath: "/nba-grid",
    pointsPerCorrect: 30,
    maxPoints: 270,
    roundsLabel: "9 cells · 9 guesses",
    fetchData: () => fetchGamePool("nba-grid", 1),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "who-are-ya",
    name: "Who Are Ya?",
    heading: "Guess the NBA Player: Who Are Ya?",
    seoTitle: "Guess the NBA Player: Who Are Ya?",
    tag: "MYSTERY",
    description: "Guess the NBA player from a blurred photo and hints.",
    seoDescription: "Guess the mystery NBA player from a blurred photo and attribute hints that turn green or orange as you get close. Eight guesses. A free NBA quiz.",
    intro: "Blur, clues, deduction. Unmask the mystery player in as few guesses as you can.",
    rules: [
      { n: "1", t: "Guess any player. Attributes come back green (exact) or yellow (close)." },
      { n: "2", t: "Every miss sharpens the photo. 8 guesses max. Give up, and you score 0." },
      { n: "3", t: `Solve early: ${WHO_ARE_YA_MAX} points minus ${WHO_ARE_YA_COST} per wrong guess.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Unmask the mystery player. The photo starts heavily blurred and sharpens with every miss.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Clues:</strong> Team, position, age, jersey, draft. Green exact, yellow close, arrows for direction.</li>
          <li><strong>Guesses:</strong> 8 attempts.</li>
          <li><strong>Reward:</strong> ${WHO_ARE_YA_MAX} points, −${WHO_ARE_YA_COST} per wrong guess.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Blurring the mystery player...",
    backgroundImage: `url('${thumb_who_are_ya.src}')`,
    urlPath: "/who-are-ya",
    pointsPerCorrect: WHO_ARE_YA_COST,
    maxPoints: WHO_ARE_YA_MAX,
    roundsLabel: "1 player · 8 guesses",
    fetchData: () => fetchQuestion("who-are-ya"),
    handleError: handleErrorDefault,
  },
  {
    id: "bingo",
    name: "NBA Bingo",
    tag: "DAB",
    description: "Fill your card before the pack runs out.",
    intro: "Allocation is the tension: a superstar fits six cells but can only dab one.",
    rules: [
      { n: "1", t: "Players are dealt one at a time. Dab each onto exactly one matching cell." },
      { n: "2", t: "A wrong dab skips your next deal." },
      { n: "3", t: "Complete the card before the deck runs out. Up to 200 points." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>A 16-category bingo card and a deck of player cards. Spend your stars wisely.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Fill the card. Each dealt player dabs exactly one matching cell.</li>
          <li><strong>Penalty:</strong> A wrong dab skips your next deal.</li>
          <li><strong>Reward:</strong> Up to 200 points, scaled by turns used.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Dealing the bingo card...",
    backgroundImage: `url('${thumb_bingo.src}')`,
    urlPath: "/bingo",
    pointsPerCorrect: 10,
    maxPoints: 200,
    roundsLabel: "1 card",
    fetchData: () => fetchGamePool("bingo", 1),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "contexto",
    name: "LeContexto",
    seoTitle: "NBA Contexto: Guess the Secret Player",
    tag: "DAILY",
    description: "Guess the secret NBA player. Every guess shows how close you are.",
    idleNote: "A new secret player every day.",
    seoDescription: "LeContexto: guess the secret NBA player and get a similarity rank for every guess, from franchise, era, position, draft and stats. Free to play.",
    intro: "No fail state, just a similarity radar. Home in on the secret player.",
    rules: [
      { n: "1", t: "Guess any player. You get a similarity rank (#1 is the answer)." },
      { n: "2", t: "Franchise, era, position, draft and stats drive the similarity." },
      { n: "3", t: `${CONTEXTO_MAX} points, −${CONTEXTO_COST} per guess past your tenth, −${CONTEXTO_HINT_COST} per hint.` },
      { n: "4", t: `Stuck on the daily? After ${HINT_AFTER} guesses you can take a hint: a closer player.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>A secret player is hiding. Every guess tells you how warm you are.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Reach rank #1, the secret player.</li>
          <li><strong>Guesses:</strong> Unlimited; the rank guides you closer.</li>
          <li><strong>Reward:</strong> ${CONTEXTO_MAX} points, −${CONTEXTO_COST} per guess after the tenth.</li>
          <li><strong>Hint:</strong> In the daily puzzle, after ${HINT_AFTER} guesses, then every ${HINT_EVERY}. It shows a closer player and costs ${CONTEXTO_HINT_COST} points.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Calibrating the radar...",
    backgroundImage: `url('${thumb_contexto.src}')`,
    urlPath: "/contexto",
    pointsPerCorrect: CONTEXTO_COST,
    maxPoints: CONTEXTO_MAX,
    // One play per Paris day, server-gated like Wordle — see src/utils/wordleDaily.ts.
    roundsLabel: "Daily puzzle",
    fetchData: () => playContextoDaily(),
    handleError: handleErrorDefault,
  },
  {
    id: "pack-five",
    name: "Pack 5",
    tag: "CARDS",
    description: "Higher or lower? Call the next card.",
    intro: "Premium card-pack feel, poker nerves. Choose the stat that survives.",
    rules: [
      { n: "1", t: "On each card, pick one of 5 stats (PPG, RPG, APG, rings, All-Stars)." },
      { n: "2", t: "It must beat or tie the hidden next card. First miss warns, second ends the run." },
      { n: "3", t: "+20 per card cleared. 220 for the full pack." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Eleven player cards, one hidden at a time. Back the right stat to keep the streak alive.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Pick a stat on each card that beats-or-ties the next card.</li>
          <li><strong>Lives:</strong> First miss is a warning, the second ends the run.</li>
          <li><strong>Reward:</strong> 20 points per card cleared (220 max).</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Shuffling the pack...",
    backgroundImage: `url('${thumb_pack_five.src}')`,
    urlPath: "/pack-five",
    pointsPerCorrect: 20,
    maxPoints: 220,
    roundsLabel: "11 cards",
    fetchData: () => fetchWholePool("players-index"),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "superdraft",
    name: "SuperDraft Five",
    tag: "DRAFT",
    description: "Draft a five that beats the benchmark.",
    intro: "Five slots, five random pools, one objective. Build the lineup that maxes the metric.",
    rules: [
      { n: "1", t: "Each slot offers a randomized pool (a franchise, a country, a draft class…)." },
      { n: "2", t: "Draft toward the daily objective: Tallest Five, Most Rings, Most Points…" },
      { n: "3", t: "Your metric ranks on the leaderboard. Top percentile earns up to 100." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Build a starting five under today's objective. Every slot draws from a different pool.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Maximize the daily metric (rings, height, career points…).</li>
          <li><strong>Draft:</strong> One pick per slot from its randomized pool.</li>
          <li><strong>Reward:</strong> Leaderboard percentile decides your points (top 10% = 100).</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Opening the draft room...",
    backgroundImage: `url('${thumb_superdraft.src}')`,
    urlPath: "/superdraft",
    pointsPerCorrect: 20,
    maxPoints: 100,
    fetchData: () => fetchQuestion("superdraft"),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "imposter",
    name: "NBA Imposter",
    tag: "PARTY",
    description: "Spot the imposter.",
    intro: "Everyone sees the mystery player except the Imposter. Clue, vote, unmask.",
    rules: [
      { n: "1", t: "All but the Imposter see the mystery player. Take turns giving one-word clues." },
      { n: "2", t: "After two rounds of clues, everyone votes on who's bluffing." },
      { n: "3", t: "Imposter survives = points per wrong voter; caught = a final guess for the steal." },
    ],
    instruction: `
      <div class="space-y-2">
        <p>A social deduction party game for 3+ friends in a room.</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Setup:</strong> Everyone sees the mystery player except the Imposter.</li>
          <li><strong>Play:</strong> One-word clues in turn order, then a vote.</li>
          <li><strong>Scoring:</strong> Survive as Imposter to score per wrong voter; if caught, one final guess can steal it.</li>
        </ul>
        <p class="text-xs italic mt-2">Gather at least 3 players in a friend room to start!</p>
      </div>
    `,
    loadingMessage: "Gathering the party...",
    backgroundImage: `url('${thumb_imposter.src}')`,
    urlPath: "/imposter",
    pointsPerCorrect: 0,
    maxPoints: 0,
    roundsLabel: "3+ players",
    fetchData: () => fetchQuestion("imposter"),
    handleError: handleErrorDefault,
    hidden: true,
  },
  {
    id: "who-would-win",
    name: "Who Would Win?",
    seoTitle: "Who Would Win? NBA Dream Matchups",
    tag: "VOTE",
    description: "Pick a side in 10 dream matchups, then see how the crowd voted.",
    seoDescription: "Who Would Win? Pick a side in ten dream matchups between legendary NBA teams from different eras, then see how the community voted. Free to play.",
    intro: "No right answers, just takes. Back a side, then see where the community landed.",
    rules: [
      { n: "1", t: "Ten hypothetical matchups between legendary teams from different eras." },
      { n: "2", t: "Tap the side you think wins. Your vote joins the live community split." },
      { n: "3", t: `Side with the crowd for ${WWW_POINTS_MAJORITY} points, go against it for ${WWW_POINTS_MINORITY}. Skip a matchup for 0.` },
    ],
    instruction: `
      <div class="space-y-2">
        <p>Dream matchups, real debate. Which team takes it if they played each other in their primes?</p>
        <ul class="list-disc pl-5 text-sm text-left">
          <li><strong>Goal:</strong> Vote for the side you think wins each of the 10 matchups.</li>
          <li><strong>Split:</strong> After every vote you see how the community voted, live.</li>
          <li><strong>Reward:</strong> ${WWW_POINTS_MAJORITY} points when your side has at least as many votes as the other, ${WWW_POINTS_MINORITY} when it has fewer. Skips earn nothing. Up to ${WWW_MAX_POINTS}.</li>
        </ul>
        <p class="text-xs italic mt-2">Press 'Play' to begin the challenge!</p>
      </div>
    `,
    loadingMessage: "Setting up the matchups...",
    backgroundImage: `url('${thumb_who_would_win.src}')`,
    urlPath: "/who-would-win",
    pointsPerCorrect: WWW_POINTS_MAJORITY,
    maxPoints: WWW_MAX_POINTS,
    roundsLabel: "10 matchups",
    fetchData: () => fetchGamePool("who-would-win", 10),
    handleError: handleErrorDefault,
  },
  {
    id: "coming-soon",
    name: "Coming Soon",
    tag: "NEW",
    description: "A new game is currently in development.",
    intro: "Something new is in the works.",
    rules: [
      { n: "1", t: "Log in to be notified first." },
    ],
    instruction: `
      <div class="text-center italic">
        <p>Stay tuned! Our developers are warming up on the sidelines to bring you new challenges.</p>
      </div>
    `,
    loadingMessage: "Fetching NBA game...",
    backgroundImage: `url('${comingSoonBg.src}')`,
    urlPath: "/coming-soon",
    pointsPerCorrect: 0,
    maxPoints: 0,
    fetchData: () => fetchGameData(""),
    handleError: handleErrorDefault,
  },
];

/** `games` minus anything flagged `hidden` — use this for every user-facing listing (grid, rail, switch pickers). */
export const visibleGames: Game[] = games.filter((g) => !g.hidden);
/** The visible games that can be played: every count of games shown to a player (home, the games list). */
export const playableGames: Game[] = visibleGames.filter((g) => g.id !== "coming-soon");

/** Strip the CSS `url('…')` wrapper a Game's backgroundImage carries → a plain path for <img>/preload/OG. */
export const backgroundUrl = (css: string) => css.replace(/^url\(['"]?/, "").replace(/['"]?\)$/, "");

const railSrcByBg = new Map<string, string>([
  [playoffSeriesBg.src, playoffSeriesBgRail.src],
  [guessLogoBg.src, guessLogoBgRail.src],
  [mvpBg.src, mvpBgRail.src],
  [startingFiveBg.src, startingFiveBgRail.src],
  [wordleBg.src, wordleBgRail.src],
  [comingSoonBg.src, comingSoonBgRail.src],
  [thumb_fan_favorites.src, thumb_fan_favoritesRail.src],
  [thumb_heatmap.src, thumb_heatmapRail.src],
  [thumb_connections.src, thumb_connectionsRail.src],
  [thumb_career_path.src, thumb_career_pathRail.src],
  [thumb_nba_grid.src, thumb_nba_gridRail.src],
  [thumb_who_are_ya.src, thumb_who_are_yaRail.src],
  [thumb_tictactoe.src, thumb_tictactoeRail.src],
  [thumb_bingo.src, thumb_bingoRail.src],
  [thumb_contexto.src, thumb_contextoRail.src],
  [thumb_pack_five.src, thumb_pack_fiveRail.src],
  [thumb_superdraft.src, thumb_superdraftRail.src],
  [thumb_imposter.src, thumb_imposterRail.src],
  [thumb_who_would_win.src, thumb_who_would_winRail.src],
]);

/** CSS `background-image` for a game's 40x40 rail thumbnail: the small copy of its art, or the full image when none exists. */
export const railBackground = (g: Pick<Game, "backgroundImage">) => {
  const small = railSrcByBg.get(backgroundUrl(g.backgroundImage));
  return small ? `url('${small}')` : g.backgroundImage;
};
