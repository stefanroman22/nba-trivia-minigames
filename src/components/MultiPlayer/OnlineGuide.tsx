import { TTT_ONLINE, WORDLE_ONLINE_PER_GUESS, wordlePoints } from "../../utils/gameScoring";
import AppLink from "../AppLink";

/** How playing online works, under the ways to play on /online: plain text in the server HTML. */
export default function OnlineGuide() {
  return (
    <div className="on-guide">
      <p>Play NBA trivia live against someone else, right in your browser. It&apos;s free, there is nothing to download and you don&apos;t need an account.</p>
      <h2>How playing online works</h2>
      <p><strong>Against a random player.</strong> Press Play 1v1. Leave it on Random for any game on a random level, or choose Pick a game. When nobody is waiting, your opponent can be a bot that we run.</p>
      <p><strong>A series.</strong> Choose Series to play a series instead of a single 1v1: 3, 5 or 10 games against the same player. Each game counts for up to 100 points, and the most points in total wins.</p>
      <p><strong>Against a friend.</strong> Press Create room and send your friend the link or the room code. Your friend opens the link, or opens this page, presses Join room and enters the code. A room fits up to 4 players, or 2 for NBA Tic-Tac-Toe.</p>
      <p><strong>As a guest.</strong> Choose a name, but not your real one: your opponent sees it. Guest results are not saved. With a free account your points count for the leaderboard.</p>
      <h2>Good games to start with</h2>
      <ul>
        <li><AppLink href="/tictactoe">NBA Tic-Tac-Toe</AppLink>: take turns of 25 seconds and name players who fit the grid. Each of you has 3 steals, and three in a row wins. A win pays {TTT_ONLINE.win} points, a draw {TTT_ONLINE.draw} and a loss {TTT_ONLINE.loss}.</li>
        <li><AppLink href="/wordle">NBA Wordle</AppLink>: online the name is random, so you can play even when today&apos;s puzzle is done. The first try pays {wordlePoints(0, true)} points, and each try after it {WORDLE_ONLINE_PER_GUESS} less.</li>
      </ul>
    </div>
  );
}
