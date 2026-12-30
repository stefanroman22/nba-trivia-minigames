import type { ReactNode } from "react";
import { preloadable } from "../utils/preloadable";
import NoPageFound from "../views/NoPageFound";
import { getContrastColor } from "../constants/nbaTeamColors";
import { buttonTeamStyle } from "../constants/styles";
import { nbaTeams } from "../constants/nbaTeams";
import type {
  GameData,
  OnGameEnd,
  OnScore,
  PlayoffSeries,
  NbaTeamLogo,
  MvpSeason,
  StartingFiveGame,
  FanFavoritesQuestion,
  HeatmapBoard,
  ConnectionsBoard,
  GridConfig,
  BingoCard,
  PlayerIndexEntry,
  CareerPathQuestion,
  WhoAreYaQuestion,
  TicTacToeQuestion,
  SuperDraftQuestion,
  ContextoQuestion,
  ImposterQuestion,
  WwwMatchup,
} from "../types/types";

// Each game's renderer (and its CSS) is its own chunk: a game page ships only the game it plays. A board
// that mounts before its chunk is in renders a `React.lazy` inside a Suspense showing the caller's loader
// (preloadable.tsx, which also forgets a failed fetch so the next try is fresh); MiniGame and OnlineMatch
// preload the chunk during their own loader, so the board normally mounts straight from the loaded module
// with no extra frame. Renderers never render on the server (the stage is idle there), so the server HTML
// is unchanged.
const PlayOffSeries = preloadable(() => import("./PlayOffSeries"));
const NameLogo = preloadable(() => import("./NameLogo"));
const GuessMvps = preloadable(() => import("./GuessMvps"));
const StartingFive = preloadable(() => import("./StartingFive"));
const Wordle = preloadable(() => import("./Wordle"));
const FanFavorites = preloadable(() => import("./FanFavorites"));
const HeatmapGame = preloadable(() => import("./HeatmapGame"));
const ConnectionsGame = preloadable(() => import("./ConnectionsGame"));
const CareerPath = preloadable(() => import("./CareerPath"));
const NbaGrid = preloadable(() => import("./NbaGrid"));
const WhoAreYa = preloadable(() => import("./WhoAreYa"));
const TicTacToe = preloadable(() => import("./TicTacToe"));
const BingoGame = preloadable(() => import("./BingoGame"));
const Contexto = preloadable(() => import("./Contexto"));
const PackFive = preloadable(() => import("./PackFive"));
const SuperDraft = preloadable(() => import("./SuperDraft"));
const ImposterGame = preloadable(() => import("./ImposterGame"));
const WhoWouldWin = preloadable(() => import("./WhoWouldWin"));

/** Game id -> its renderer, for preloading (the ids renderGame switches on below). */
const RENDERERS: Record<string, { preload: () => Promise<void> }> = {
  "series-winner": PlayOffSeries,
  "name-logo": NameLogo,
  "guess-mvps": GuessMvps,
  "starting-five": StartingFive,
  wordle: Wordle,
  "fan-favorites": FanFavorites,
  heatmap: HeatmapGame,
  connections: ConnectionsGame,
  "career-path": CareerPath,
  "nba-grid": NbaGrid,
  "who-are-ya": WhoAreYa,
  tictactoe: TicTacToe,
  bingo: BingoGame,
  contexto: Contexto,
  "pack-five": PackFive,
  superdraft: SuperDraft,
  imposter: ImposterGame,
  "who-would-win": WhoWouldWin,
};

/** Fetches a game's renderer chunk ahead of its first render. Never rejects: it resolves true once the
 *  chunk is in (or the game has none to fetch) and false when the fetch failed, so a caller about to spend
 *  something (Play claiming a daily game) can stop first. A later call tries the chunk again. */
export function preloadGameRenderer(gameId?: string): Promise<boolean> {
  const renderer = gameId ? RENDERERS[gameId] : undefined;
  return renderer ? renderer.preload().then(() => true, () => false) : Promise.resolve(true);
}

interface RenderGameArgs {
  gameId?: string;
  gameData: GameData[];
  pointsPerCorrect?: number;
  onGameEnd: OnGameEnd;
  /** Single-player only: the points so far of a game that pays per right answer. */
  onScore?: OnScore;
  /** Single-player only: the in-place end panels' "Play again". */
  onPlayAgain?: () => void;
  /** Closes the game and returns to idle — the in-place end panels' "Close game". */
  onClose?: () => void;
  /** A board that dealt itself (GameArea's dealOnMount): called on its first pick. */
  onFirstPick?: () => void;
  /** The home page's kept game (utils/keptRound.ts): the answers it resumes from, and every answer from there on. */
  picks?: string[];
  onPicks?: (picks: string[]) => void;
  /** Turn-engine games only (tictactoe/imposter/connections, contract #6):
   *  authoritative server state + action sender, wired by OnlineMatch. */
  turn?: unknown;
  onTurnAction?: (a: unknown) => void;
  multiplayer?: boolean;
  /** Online only, games with levels: the level this match is on, for the status row. */
  levelTag?: ReactNode;
  /** Solo daily runs only (MiniGame; OnlineMatch passes neither): the Paris day the server claimed
   *  ("YYYY-MM-DD"), for the share text and the saved board (utils/dailyResume.ts), and the saved guesses a
   *  resumed run starts from. */
  day?: string;
  dailyGuesses?: string[];
  /** A friend's shared round (Series Winner): how many the friend got right, shown beside the player's score. */
  friendHits?: number;
  /** Shown only if the board mounts before its code chunk is in: the caller's own loader (the shell's
   *  loading-phase loader solo, OnlineMatch's online), so the wait looks like the loading it follows. */
  fallback?: ReactNode;
}

export const renderGame = ({
  gameId,
  gameData,
  pointsPerCorrect = 0,
  onGameEnd,
  onScore,
  onPlayAgain,
  onClose,
  onFirstPick,
  picks,
  onPicks,
  turn,
  onTurnAction,
  multiplayer,
  levelTag,
  day,
  dailyGuesses,
  friendHits,
  fallback,
}: RenderGameArgs) => {
  switch (gameId) {
    case "series-winner":
      return (
        <PlayOffSeries
          fallback={fallback}
          seriesList={gameData as PlayoffSeries[]}
          buttonTeamStyle={buttonTeamStyle}
          getContrastColor={getContrastColor}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          onFirstPick={onFirstPick}
          picks={picks}
          onPicks={onPicks}
          friendHits={friendHits}
          levelTag={levelTag}
        />
      );

    case "name-logo":
      return (
        <NameLogo
          fallback={fallback}
          seriesList={gameData as NbaTeamLogo[]}
          pointsPerCorrect={pointsPerCorrect}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          allTeams={nbaTeams}
        />
      );

    case "guess-mvps":
      return (
        <GuessMvps
          fallback={fallback}
          seasonsList={gameData as MvpSeason[]}
          pointsPerCorrect={pointsPerCorrect}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "starting-five":
      return (
        <StartingFive
          fallback={fallback}
          gameInfo={gameData as StartingFiveGame[]}
          pointsPerCorrect={pointsPerCorrect}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "wordle":
      // Once per day: no onPlayAgain (it would only hit the daily lock).
      return (
        <Wordle
          fallback={fallback}
          gameInfo={gameData as string[]}
          onGameEnd={onGameEnd}
          onClose={onClose}
          multiplayer={multiplayer}
          day={day}
          resumeGuesses={dailyGuesses}
        />
      );

    case "fan-favorites":
      return (
        <FanFavorites
          fallback={fallback}
          gameInfo={gameData as FanFavoritesQuestion[]}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "heatmap":
      return (
        <HeatmapGame
          fallback={fallback}
          gameInfo={gameData as HeatmapBoard[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "connections":
      return (
        <ConnectionsGame
          fallback={fallback}
          gameInfo={gameData as ConnectionsBoard[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          turn={turn}
          onTurnAction={onTurnAction}
          multiplayer={multiplayer}
        />
      );

    case "career-path":
      return (
        <CareerPath
          fallback={fallback}
          gameInfo={gameData as (CareerPathQuestion | PlayerIndexEntry)[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "nba-grid":
      return (
        <NbaGrid
          fallback={fallback}
          gameInfo={gameData as GridConfig[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "who-are-ya":
      return (
        <WhoAreYa
          fallback={fallback}
          gameInfo={gameData as (WhoAreYaQuestion | PlayerIndexEntry)[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          multiplayer={multiplayer}
        />
      );

    case "tictactoe":
      return (
        <TicTacToe
          fallback={fallback}
          gameInfo={gameData as (GridConfig | TicTacToeQuestion)[]}
          pointsPerCorrect={pointsPerCorrect}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          turn={turn}
          onTurnAction={onTurnAction}
          multiplayer={multiplayer}
          levelTag={levelTag}
        />
      );

    case "bingo":
      return (
        <BingoGame
          fallback={fallback}
          gameInfo={gameData as BingoCard[]}
          onGameEnd={onGameEnd}
        />
      );

    case "contexto":
      // One ContextoQuestion in both modes (fetched solo, dealt by the relay online).
      // Once per day solo: no onPlayAgain (it would only hit the daily lock).
      return (
        <Contexto
          fallback={fallback}
          gameInfo={gameData as ContextoQuestion[]}
          onGameEnd={onGameEnd}
          onClose={onClose}
          day={day}
          resumeGuesses={dailyGuesses}
          multiplayer={multiplayer}
        />
      );


    case "pack-five":
      return (
        <PackFive
          fallback={fallback}
          gameInfo={gameData as PlayerIndexEntry[]}
          onGameEnd={onGameEnd}
        />
      );

    case "superdraft":
      // One SuperDraftQuestion in both modes (fetched solo, dealt by the relay
      // online); `multiplayer` only hides the re-roll and picks the objective rule.
      return (
        <SuperDraft
          fallback={fallback}
          gameInfo={gameData as SuperDraftQuestion[]}
          onGameEnd={onGameEnd}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
          multiplayer={multiplayer}
        />
      );

    case "imposter":
      return (
        <ImposterGame
          fallback={fallback}
          gameInfo={gameData as ImposterQuestion[]}
          onGameEnd={onGameEnd}
          turn={turn}
          onTurnAction={onTurnAction}
          multiplayer={multiplayer}
        />
      );

    case "who-would-win":
      return (
        <WhoWouldWin
          fallback={fallback}
          gameInfo={gameData as WwwMatchup[]}
          onGameEnd={onGameEnd}
          onScore={onScore}
          onPlayAgain={onPlayAgain}
          onClose={onClose}
        />
      );

    case "coming-soon":
      return <NoPageFound />;

    default:
      return <p style={{ color: "white" }}>Game mode not supported yet.</p>;
  }
};
