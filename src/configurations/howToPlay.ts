import {
  ANSWER_POINTS, ANSWERS_PER_GAME, CAREER_PATH_COST, CAREER_PATH_MAX, CAREER_PATH_MIN, CONTEXTO_COST, CONTEXTO_HINT_COST, CONTEXTO_MAX, CONTEXTO_MIN,
  FAN_FAVORITES_MAX, SERIES_POINTS, SERIES_ROUNDS, TTT_CELLS, TTT_ONLINE, TTT_POINTS, WHO_ARE_YA_COST, WHO_ARE_YA_MAX,
  WORDLE_ONLINE_PER_GUESS, careerPathScore, fanFavoritesScore, tttScore, whoAreYaScore, wordlePoints,
} from "../utils/gameScoring";
import { WWW_MAX_POINTS, WWW_POINTS_MAJORITY, WWW_POINTS_MINORITY } from "../utils/whoWouldWinPoints";

/** Extra "How to play" text per game id: an example round, how points work, one tip. Server-rendered below the
 *  game by components/HowToPlay.tsx only: never import it from a client file (it would ship to the browser), and
 *  the (i) modal stays short. The points are computed from utils/gameScoring.ts and
 *  utils/whoWouldWinPoints.ts, never typed. No sentence may appear under two games (SEO check OP-05). */
export const HOW_TO_PLAY: Record<string, { example: string; points: string; tip: string }> = {
  "series-winner": {
    example:
      "Say two teams met in the second round and you tap the one on the left. It turns red and the team on the right turns green. Under the names you now see 2 wins and 4 wins, so you picked the loser. That round pays nothing, and the next series comes up by itself.",
    points:
      `A right call gives ${SERIES_POINTS.easy} points on Easy, ${SERIES_POINTS.medium} on Medium and ${SERIES_POINTS.hard} on Hard, and a wrong one gives 0. You play five series, so the most you can score is ${SERIES_POINTS.easy * SERIES_ROUNDS}, ${SERIES_POINTS.medium * SERIES_ROUNDS} or ${SERIES_POINTS.hard * SERIES_ROUNDS} points. A miss never ends the game or takes away points you already have.`,
    tip: "Read the season above the two teams before you tap. The same teams can meet again in another year with a different winner, and your first tap is final.",
  },
  "name-logo": {
    example:
      "The logo is a puzzle: the team name is gone, it is turned, and in most cases the colors are changed. Say you spot a tilted animal head in strange colors. You type the team you think it is and press Confirm. The picture then fades into the right team name, whether you got it or not.",
    points:
      `You see five logos and get one guess at each. A right guess is worth ${ANSWER_POINTS["name-logo"]} points, so a perfect game is ${ANSWER_POINTS["name-logo"] * ANSWERS_PER_GAME} points. A wrong guess scores 0 for that logo, and the next one appears.`,
    tip: "You don't need the full team name. A nickname, a short form like 'Sixers' or letters like 'OKC' also count. 'Los Angeles' alone does not, because two teams play there.",
  },
  "guess-mvps": {
    example:
      "Say you are asked for the Sixth Man of the Year of a season in the 1990s. You type a few letters of a name, pick the player from the list that opens and press Confirm. If he is not the one, the game shows who won the award and moves on to the next question.",
    points:
      `There are five questions, and each right name gives ${ANSWER_POINTS["guess-mvps"]} points, for a maximum of ${ANSWER_POINTS["guess-mvps"] * ANSWERS_PER_GAME}. You have one guess per question. A wrong name leaves your score as it is, but you can't try that question again.`,
    tip: "Check which award is asked before you answer, because it can change from one question to the next. If two players shared an award, either name is right.",
  },
  "starting-five": {
    example:
      "Say the board shows a final score of 104 - 98 and a date. The bright team won, the faded team lost, and you name the five starters of the winner. You type a player on the Center card, but he started at guard. He still counts, and his name goes to a guard card.",
    points:
      `One game is one lineup, and each starter you find gives ${ANSWER_POINTS["starting-five"]} points, up to ${ANSWER_POINTS["starting-five"] * ANSWERS_PER_GAME}. A name that was not in the lineup takes one of your three lives. When the last life is gone, the missing starters are shown and you keep what you earned, such as ${ANSWER_POINTS["starting-five"] * 2} points for two players.`,
    tip: "Begin with the players you are surest of, on any card. Typing a starter you already found is free. Any other name that is not right costs a life, even a misspelled one or a wrong name you typed before.",
  },
  wordle: {
    example:
      "The answer is the last name of a well-known player, five or six letters long. The boxes show how many. Say it was TOBEN, a name we made up, and you typed TABLE. T and B turn green because they are in the right place. E lights up as a letter that belongs somewhere else, and A and L go gray.",
    points:
      `On your own you get one word a day. Solving it on the first try pays ${wordlePoints(0, false)} points, then ${wordlePoints(1, false)}, ${wordlePoints(2, false)}, ${wordlePoints(3, false)} and ${wordlePoints(4, false)} for the fifth. Five misses score 0. In an online match the name is random and the scale is smaller: ${wordlePoints(0, true)} points for the first try and ${WORDLE_ONLINE_PER_GUESS} less for each try after it.`,
    tip: "A guess doesn't have to be a real name. Any letters are accepted, so use an early try to test common ones. After your third miss you get a clue: the player's team and the years he was there. It costs no points. The new daily word comes at midnight, Paris time.",
  },
  "fan-favorites": {
    example:
      `Say the board has eight hidden answers. You find five of them, but along the way three of your guesses are not on the board. The third miss ends the game. The three answers you did not find are shown, and you score ${fanFavoritesScore(5, 8)} points for the five you did.`,
    points:
      `You play one board, and all its answers together are worth ${FAN_FAVORITES_MAX} points. Each answer has the same value, whether it is ranked first or last. If you run out of hearts, you keep your share, so half a board still pays ${fanFavoritesScore(1, 2)} points.`,
    tip: "Boards differ in size, so count the empty slots first. Repeating a wrong guess costs no heart, and neither does naming an answer that is already showing.",
  },
  "career-path": {
    example:
      `Say the first card shows a team, the years he was there, 82 games and 4.1 points per game. You guess a player and miss, so the second card turns over. It shows his next team and a higher scoring average, and now you know him. One miss and then the right name pays ${careerPathScore(1)} points.`,
    points:
      `You look for one player per game. A right first guess pays ${CAREER_PATH_MAX} points, the maximum, and each miss before the answer takes off ${CAREER_PATH_COST}. A right answer never pays less than ${CAREER_PATH_MIN}, even after five misses. You have one guess per card. Use them all up and you get nothing.`,
    tip: "The last card also says when he was drafted, or that he was not. A player who left a team and came back gets a new card for it, so a team can appear twice.",
  },
  "who-are-ya": {
    example:
      "Say you guess a player who is 27 and wears number 10. His age comes back as close, with an arrow up, so the mystery player is 28 or 29. His number is not close and has an arrow down, so you want 4 or lower. Conference, division, team, position and draft year are compared too.",
    points:
      `There is one player to find and you have eight guesses. A right first guess is worth ${WHO_ARE_YA_MAX} points, and every wrong guess before the answer takes off ${WHO_ARE_YA_COST}. The eighth guess can still earn ${whoAreYaScore(7)}. If that one is wrong too, or you give up, you score 0.`,
    tip: "Close means within 2 years for age, 5 for the jersey number and 3 for the draft year. The photo starts very blurred and is fully sharp after seven misses.",
  },
  tictactoe: {
    example:
      "Say a row is a team and a column says 'Lottery pick'. For the square where they cross, you need someone who played for that team and was a lottery pick. You type a name, it fits, and the square is yours. You can't use him again on this board.",
    points:
      `Solo, you play one board. Each of the nine squares pays ${TTT_POINTS.easy} points on Easy, ${TTT_POINTS.medium} on Medium and ${TTT_POINTS.hard} on Hard, and filling them all pays one square extra: ${tttScore(TTT_CELLS, TTT_POINTS.easy)}, ${tttScore(TTT_CELLS, TTT_POINTS.medium)} or ${tttScore(TTT_CELLS, TTT_POINTS.hard)} for a full board. If time runs out with six filled on Medium, you keep ${tttScore(6, TTT_POINTS.medium)}. An online duel pays fixed points instead: ${TTT_ONLINE.win} for a win, ${TTT_ONLINE.draw} for a draw and ${TTT_ONLINE.loss} for a loss.`,
    tip: "On your own, a wrong name costs only time, so guess freely. Save a player who fits several squares for the one where you know nobody else.",
  },
  contexto: {
    example:
      "Say your first guess comes back as #840 in red, which is far off. The next one is #61 in orange, so you are getting closer. You try one of his teammates and see #8 in green. A few names later you hit #1, and that is the secret player.",
    points:
      `On your own there is one secret player per day. The next one comes at midnight, Paris time. Find him within ten guesses and you get the maximum, ${CONTEXTO_MAX} points. From the eleventh guess on, each one takes off ${CONTEXTO_COST}. A hint shows you a closer player and takes off ${CONTEXTO_HINT_COST}. Still, finding him never pays less than ${CONTEXTO_MIN}. You can guess as often as you like. Give up, and you score 0.`,
    tip: "Ranks up to 25 are green and ranks up to 100 are orange. Sharing a team in the same seasons counts most, so follow a green guess with his teammates.",
  },
  "who-would-win": {
    example:
      `Say a team from the 1980s faces one from the 2010s and you tap the older team. The votes appear: 64% for your side, so you get ${WWW_POINTS_MAJORITY} points. In the next matchup only 30% are with you, and you get ${WWW_POINTS_MINORITY}. You can't change your pick after you tap.`,
    points:
      `A game has ten matchups and a maximum of ${WWW_MAX_POINTS} points. You get the full ${WWW_POINTS_MAJORITY} when your side has at least half of the votes, with yours counted in. An even split is enough. Fewer than half gives ${WWW_POINTS_MINORITY}, and a skipped matchup gives nothing.`,
    tip: `Don't skip if you want points, because even an unpopular pick pays ${WWW_POINTS_MINORITY}. The votes stay hidden until you choose, so you can't check the crowd first.`,
  },
};

/** Lines the section words differently from the (i) modal, by game id then rule number, or "intro". Only for a
 *  modal line that puts the same sentence on two game pages ("Guess any player." is also Who Are Ya's), or that
 *  does not match the game or this section's own text (near-miss colour, number of guesses, giving up). */
export const SECTION_RULES: Record<string, Record<string, string>> = {
  wordle: {
    "1": "Green = right letter & spot, orange = in the name but in another spot, gray = not in the name, or no more of that letter.",
  },
  "career-path": { "2": "Each wrong guess flips the next card. Guesses = number of cards." },
  "who-are-ya": { "1": "Guess any player. Attributes come back green (exact) or orange (close)." },
  contexto: {
    intro: "A wrong guess never ends the game. Follow the similarity ranks to the secret player.",
    "1": "Guess any player and you get a similarity rank (#1 is the answer).",
  },
};
