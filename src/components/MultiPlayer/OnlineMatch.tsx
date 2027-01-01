import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import "../../styles/Multiplayer.css";
import { followsStandings, playerKey, useMultiplayer, type LevelPick } from "../../context/MultiplayerContext";
import { useRoomGuard } from "../../hooks/useRoomGuard";
import { useModal } from "../../context/ModalContext";
import { BoardHoldContext } from "../../context/BoardHoldContext";
import { showConfirm } from "../../utils/Alerts";
import { renderGame, preloadGameRenderer } from "../../Game Renderers/RenderGame";
import ErrorBoundary from "../ErrorBoundary";
import { durations } from "../../motion/tokens";
import { fadeIn, swap as swapVariants } from "../../motion/variants";
import { CourtLoader } from "../ui";
import SessionTimer from "../ui/SessionTimer";
import SwapText from "../motion/SwapText";
import AutoHeight from "../motion/AutoHeight";
import PlayerCard from "./PlayerCard";
import { tagOf } from "./playerTag";
import { readGuestPoints } from "../../utils/guestPoints";
import FriendButton from "./FriendButton";
import PlayerName from "./PlayerName";
import RankUpLine from "../RankUpLine";
import { useReel } from "../../hooks/useReel";
import SeriesBoard, { NextGame } from "./SeriesBoard";
import LevelTag from "../LevelTag";
import CountdownBar from "./CountdownBar";
import SegmentedTabs from "../motion/SegmentedTabs";
import { DIFFICULTY_LEVELS } from "../../hooks/useDifficulty";
import { SERIES_RESULT_MS, outOf100, playedIn, proposalText, sentText, standingsText, type SeriesLength, type SeriesLevel } from "../../utils/seriesView";
import AnimatedNumber from "../motion/AnimatedNumber";
import { useStageInView } from "./useInView";
import { duelDecided, duelIdle, idleWhy } from "../../utils/tttBoard";
import { bringEndIntoView } from "../../utils/bringIntoView";
import RoomInvite from "./RoomInvite";
import defaultAvatar from "../../assets/default.png";
import type { Difficulty, Game, GameData, PlayerInfo } from "../../types/types";

/** Stable empty round for turn games (no gameData): a fresh [] per render would re-trigger renderers' `[gameInfo]` effects. */
const EMPTY_ROUND: GameData[] = [];

const EASE = [0.22, 1, 0.36, 1] as [number, number, number, number];

const swap = {
  initial: { opacity: 0, y: 10, scale: 0.99 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -10, scale: 0.99 },
  transition: { duration: 0.34, ease: EASE },
};

/** The standings have taken the result's place (one swap out, one in). */
const STANDINGS_IN_MS = 700;

/** A new screen is in place after this: the swap (0.34 s) and the height glide (0.3 s), with some margin. */
const SCREEN_SETTLE_MS = 900;

type Mp = ReturnType<typeof useMultiplayer>["mp"];

/** Presence-pill state for one opponent, from the live status map. */
function chipStateOf(mp: Mp, opponent?: PlayerInfo): "playing" | "finished" | "offline" {
  const st = opponent ? mp.oppStatus[playerKey(opponent)] : undefined;
  if (!st) return "playing";
  if (!st.online) return "offline";
  return st.done ? "finished" : "playing";
}

/** "740 pts" on the match screen's cards. Null when nobody knows them (the stand-in, a guest of an older page): "Guest" shows. */
const pointsLine = (points?: string | number | null) => (points != null ? `${Number(points).toLocaleString("en-US")} pts` : null);

/** 83900 -> "1:23" (m:ss, whole seconds like the clock on the board) for the results time lines; "1:23.9" with tenths. */
function fmtElapsed(ms: number, tenths = false): string {
  if (tenths) {
    const t = Math.max(0, Math.floor(ms / 100));
    return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, "0")}.${t % 10}`;
  }
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Two times that read the same in whole seconds: then the screen shows tenths, so the faster one can be seen. */
function sameSecond(rows?: { elapsedMs?: number | null }[] | null): boolean {
  const secs = (rows ?? []).filter((r) => r.elapsedMs != null).map((r) => Math.floor((r.elapsedMs as number) / 1000));
  return new Set(secs).size < secs.length;
}

/** The full online-match experience, driven entirely by the multiplayer store. */
export default function OnlineMatch() {
  const { mp, submitScore, holdBoard, sendTurnAction, proposeAgain, respondProposal, cancelProposal, leaveMatch, findMatch, findAnyMatch, stopMatch, restartRoom, proposeSwitch, proposeRandom, proposeSeries, setLevel, canSeries, canRoom, self } = useMultiplayer();
  const { confirmLeave } = useRoomGuard();
  // The way out of a live match or room asks first too (Stefan, 2026-12-30); one that is over just closes.
  const leave = () => void confirmLeave();
  const { open, close, kind } = useModal();
  // A request from the opponent must be seen: a window opened over the result would hide it.
  const asked = mp.proposal?.role === "theirs";
  useEffect(() => {
    if (asked && (kind === "answerReview" || kind === "gamePicker" || kind === "matchOptions")) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a request comes in, not when a window opens under one
  }, [asked]);

  // Wall-clock start of the current round, re-armed on every transition INTO
  // "playing" (a matchRestart re-enters playing, so rematches re-arm too).
  // Feeds the score-then-time tiebreak and the on-screen session timer.
  const startRef = useRef<number>(Date.now());
  const [playStartedAt, setPlayStartedAt] = useState<number>();
  // The match's board is its own chunk: fetch it while the search / VS card is on screen (and again for a
  // switched game), so the round never waits on it.
  const matchGameId = mp.game?.id;
  // The next game of a series too, while its standings show.
  const nextGameId = mp.series && !mp.series.done ? mp.series.games[mp.series.at]?.id : undefined;
  useEffect(() => { void preloadGameRenderer(matchGameId); void preloadGameRenderer(nextGameId); }, [matchGameId, nextGameId]);
  useEffect(() => {
    if (mp.phase === "playing") {
      startRef.current = Date.now();
      setPlayStartedAt(startRef.current);
    }
  }, [mp.phase]);

  // Each new screen of the match is brought into view (MP-17). A restarted round passes through "intro", so it counts as new too.
  const omRef = useRef<HTMLDivElement>(null);
  // Who searched for any game does so again from "Find new match".
  const wasAny = useRef(false);
  useEffect(() => { if (mp.phase === "searching") wasAny.current = mp.any; }, [mp.phase, mp.any]);
  // In a series a game's own result gives way to the standings by itself.
  const [standingsUp, setStandingsUp] = useState(false);
  // Their next game rolls in once, for who saw this game end here: not again on a reload or a reconnect.
  const [nextReelAt, setNextReelAt] = useState<number | null>(null);
  const nextIsNews = useRef(false);
  useEffect(() => {
    if (mp.phase === "playing" || mp.phase === "waiting") nextIsNews.current = true;
    if (mp.phase !== "results" && mp.phase !== "intro") setNextReelAt(null);
  }, [mp.phase]);
  const reel = useReel(mp.phase === "intro" ? mp.reelAt : null);
  const { phase, series } = mp;
  useEffect(() => {
    if (phase !== "results" || !series) return setStandingsUp(false);
    // Back from a reload with little time left before the next game: the standings straight away.
    const left = series.nextAt === null ? SERIES_RESULT_MS : Math.min(SERIES_RESULT_MS, series.nextAt - Date.now() - 4000);
    const id = window.setTimeout(() => {
      setStandingsUp(true);
      if (nextIsNews.current && !series.done) setNextReelAt(Date.now() + STANDINGS_IN_MS);
      nextIsNews.current = false;
    }, Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [phase, series]);
  const standings = series && ((phase === "results" && standingsUp) || (phase === "intro" && followsStandings(series)));
  const screen = mp.phase === "idle" || mp.phase === "lobby" ? null : standings ? `standings:${series.at}` : `${mp.phase}:${mp.game?.id ?? ""}`;
  useStageInView(omRef, screen, mp.phase === "playing");
  // The finished board, its clock and the players come into view once, for the wait on it. A duel ends for both at once:
  // nothing to wait for, and the winning line has to stay on screen.
  const barRef = useRef<HTMLDivElement>(null);
  const held = mp.hold !== null && !mp.turnState;
  useEffect(() => (held && barRef.current ? bringEndIntoView(barRef.current) : undefined), [held]);
  // A window closed on the way here (Change game, Play series) can leave the focus on the header, its own button being gone:
  // Enter would press that instead of sending the answer. The board starts without it.
  const boardUp = phase === "playing" && Boolean(mp.gameData || mp.turnState);
  useEffect(() => {
    const at = document.activeElement;
    if (boardUp && at instanceof HTMLElement && at !== document.body && !omRef.current?.contains(at) && !at.closest('[role="dialog"], [role="alertdialog"]')) at.blur();
  }, [boardUp]);
  // The screen's box glides only from one screen to the next. Once a screen is in place the box just follows it:
  // what grows inside has its own glide, and so has the stage around it.
  const [settledScreen, setSettledScreen] = useState<string | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setSettledScreen(screen), SCREEN_SETTLE_MS);
    return () => { window.clearTimeout(id); setSettledScreen(null); };
  }, [screen]);
  const settled = screen !== null && settledScreen === screen;

  const stillPlaying = mp.opponents.filter((o) => !mp.oppStatus[playerKey(o)]?.done);
  const waitingLabel = stillPlaying.length
    ? `Waiting for ${stillPlaying.map((o) => o.username || "Opponent").join(" & ")}...`
    : "Crunching the numbers...";

  const isFriend = mp.roomType === "friend";
  const isHost = isFriend && mp.role === "host";
  // A game can be followed by a random one or a series; in a private room its host says which, and nobody is asked.
  const more = isFriend ? isHost && canRoom : canSeries;
  const nextRandom = isFriend ? () => restartRoom(undefined, { any: true }) : proposeRandom;
  const nextSeries = (count: SeriesLength, level: SeriesLevel) => (isFriend ? restartRoom(undefined, { series: { games: count, level } }) : proposeSeries(count, level));
  const seriesOn = Boolean(series && !series.done);
  // A round that is being played is not thrown away at one press, for everyone: the host is asked first.
  const live = mp.phase === "intro" || mp.phase === "playing" || mp.phase === "waiting";
  const askHost = (title: string, confirm: string, then: () => void) => {
    if (!(isHost && live)) return then();
    void showConfirm("The round ends for everyone.", title, confirm, "Stay", true, true).then((ok) => { if (ok) then(); });
  };
  const pickGame = () => open("gamePicker", {
    currentId: mp.game?.id,
    seated: mp.roomSize,
    onPick: (g: Game) => (isFriend ? askHost(`Switch to ${g.name}?`, "Switch", () => restartRoom(g)) : proposeSwitch(g)),
    onRandom: more ? () => (isFriend ? askHost("Switch to a random game?", "Switch", nextRandom) : nextRandom()) : undefined,
  });
  const pickSeries = () => open("matchOptions", { title: "Play series", room: isFriend, onPick: nextSeries });
  // One press must not end a series for everyone, at any moment of it: this one asks, like leaving does.
  const stopSeries = () => void showConfirm("It ends for everyone. Games already finished keep their points.", "Stop the series?", "Stop series", "Stay", phase !== "playing", true)
    .then((ok) => { if (ok) stopMatch(); });
  const stop = seriesOn ? stopSeries : () => askHost("Stop the match?", "Stop match", stopMatch);
  // Friend rooms: the host can switch everyone to another game mid-round (no handshake) or stop the
  // match (everyone back to the lobby); a guest leaves the room. One line of quiet links while the round
  // is on (intro, playing); once you're done the same actions are pills.
  const ExitLink = isHost
    ? (
      <div className="om-exitrow">
        <button className="om-exit" onClick={pickGame}>Change game</button>
        <button className="om-exit" onClick={stop}>{seriesOn ? "Stop series" : "Stop match"}</button>
      </div>
    )
    : <button className="om-exit" onClick={leave}>{isFriend ? "Leave room" : seriesOn ? "Leave series" : "Close game"}</button>;

  // The after-play screens (waiting, results, ended) end in one row of equal pills (MP-19). See answers comes
  // first: the round's answers, once YOU have finished it (the store holds a review only from your own submit
  // until the next round starts).
  const reviewPill = mp.review ? (
    <button type="button" className="om-pill om-review" onClick={() => open("answerReview")}>See answers</button>
  ) : null;
  const leavePill = (
    <button type="button" className="om-pill om-exit" onClick={leave}>
      {isHost ? "Close room" : isFriend ? "Leave room" : seriesOn ? "Leave series" : "Close game"}
    </button>
  );

  // After a random game the first button is the next random one (owner, 2026-12-29).
  const randomAgain = more && mp.random && !series;
  const findNew = () => (wasAny.current ? findAnyMatch() : findMatch(mp.game as Game, mp.level ?? undefined));
  // The opponent left after the game: the result stays, and the way on is a new opponent.
  const oppGone = mp.phase === "results" && mp.ended !== null;
  const resultActions = oppGone ? (
    <div className="om-result-actions">
      <div className="om-actions">
        <button className="om-btn om-btn--primary" onClick={findNew}>Find new match</button>
      </div>
    </div>
  ) : (
    <ResultActions
      mp={mp}
      isFriend={isFriend}
      isHost={isHost}
      againLabel={randomAgain ? "Random again" : "Play again"}
      onAgain={randomAgain ? nextRandom : isFriend && !series ? () => restartRoom() : series ? () => nextSeries(series.games.length as SeriesLength, series.level) : proposeAgain}
      onRespond={respondProposal}
      onCancel={cancelProposal}
    />
  );
  // The other ways to go on, for whoever may choose. Between two games of a room on Play online there is also a seat
  // for one more friend.
  const changePill = (!isFriend || isHost) && !mp.proposal && !oppGone && (
    <button type="button" className="om-pill" onClick={pickGame}>Change game</button>
  );
  const roomInvite = isFriend && canRoom && <RoomInvite code={mp.code} seated={mp.roomSize} />;
  const seriesPill = more && !mp.proposal && !oppGone && (
    <button type="button" className="om-pill" onClick={pickSeries}>
      Play series
    </button>
  );

  // Tic-Tac-Toe: a duel nobody played (also back from a reload, where only its board says so).
  const noResult = mp.ending === "noResult" || (mp.game?.id === "tictactoe" && duelIdle(mp.turnState));
  const choosing = !series || (series.done && standingsUp);
  // Under the way on, always in the same two rows (Stefan, 2026-12-30): what to play next, and quieter, the rest. While
  // a series runs only the second, the same on a game's result and on the standings, so nothing changes under a finger.
  const options = (
    <AutoHeight className="om-options">
      <div className="om-options-in">
        <AnimatePresence initial={false}>
          {standings && mp.error && (
            <motion.p key="error" role="alert" className="om-introline" variants={fadeIn} initial="hidden" animate="visible" exit="exit">{mp.error}</motion.p>
          )}
          {choosing && (changePill || seriesPill) && (
            <motion.div key="next" className="om-pills" variants={fadeIn} initial="hidden" animate="visible" exit="exit">{changePill}{seriesPill}</motion.div>
          )}
        </AnimatePresence>
        <div className="om-pills is-quiet">
          {reviewPill}
          {isHost && <button type="button" className="om-pill om-link" onClick={stop}>{seriesOn ? "Stop series" : "Back to lobby"}</button>}
          {leavePill}
        </div>
        {choosing && roomInvite}
      </div>
    </AutoHeight>
  );

  // ---- Per-phase body ----
  let body: React.ReactNode = null;

  if (mp.phase === "searching") {
    body = (
      <motion.div key="searching" {...swap} className="om-stage om-stage--compact">
        <CourtLoader label={self?.guest ? "Finding an opponent..." : "Finding an opponent near your rank..."} scale={0.8} />
        {/* Only a game the player picked: a random one stays unknown until the match. */}
        {mp.game && !mp.random && <NextGame name={mp.game.name} level={mp.level} />}
        <AutoHeight className="om-queue">
          <AnimatePresence initial={false}>
            {mp.queueInfo && mp.queueInfo.inQueue > 1 && (
              <motion.p key="queue" className="om-queue-note" variants={fadeIn} initial="hidden" animate="visible" exit="exit">{`#${mp.queueInfo.position} in queue · the match widens the longer you wait`}</motion.p>
            )}
          </AnimatePresence>
        </AutoHeight>
        <button className="om-btn om-btn--ghost" onClick={leaveMatch} style={{ marginTop: 6 }}>Cancel</button>
      </motion.div>
    );
  } else if (standings) {
    // Until the next round is in, also when it is slow or fails to load (its way out is under it).
    body = (
      <motion.div key="series" {...swap} className="om-stage om-stage--results">
        {series.done
          ? <ResultHeadline outcome={series.outcome} series />
          : <span className="om-eyebrow">{standingsText(series.games.length - playedIn(series))}</span>}
        {series.done && series.outcome !== "tie" && series.you.points === series.them.points && (
          <p className="om-time-note">{series.you.wins === series.them.wins ? "Same points, faster time wins" : "Same points, more games won"}</p>
        )}
        <SeriesBoard series={series} opponent={mp.opponents[0]?.username || "Opponent"} reelAt={nextReelAt} />
        {series.done && resultActions}
        {options}
      </motion.div>
    );
  } else if (mp.phase === "intro") {
    const loading = mp.introElapsed && !mp.gameData && !mp.turnState;
    body = (
      <motion.div key="intro" {...swap} className="om-stage om-stage--intro">
        <span className="om-eyebrow">
          {series ? `Series, ${series.games.length} games` : isFriend ? "Private match" : "Match found"}
        </span>
        {/* Above the cards, so it is on screen for all of its few seconds on a phone held sideways too. */}
        {mp.levelPick && <LevelChoice pick={mp.levelPick} level={mp.level} onPick={setLevel} opponent={isFriend ? "The host" : mp.opponents[0]?.username || "Your opponent"} />}
        <div className="om-intro">
          <Matchup mp={mp} />
          {mp.game && (
            // Its room is there from the start: nothing moves when it comes in. Its bar runs once the game is known.
            <motion.div className="om-intro-game" initial={false} animate={reel === "wait" ? "hidden" : "visible"} variants={fadeIn} style={{ visibility: reel === "wait" ? "hidden" : "visible" }}>
              <NextGame
                reel={mp.reelAt === null ? undefined : reel}
                label={series ? `Game ${series.at + 1} of ${series.games.length}` : undefined}
                name={mp.game.name}
                level={mp.levelPick?.mine ? null : mp.level}
                until={mp.levelPick ? null : mp.introUntil}
              />
            </motion.div>
          )}
          {/* Only once the bar has run out without a round, or when it failed to load: then the line and the phase's
              own exit control come in under the rest, so nobody is stuck on the VS card and nothing above moves. */}
          <AutoHeight>
            <AnimatePresence initial={false}>
              {(mp.error || loading) && (
                <motion.div key="line" className="om-intro-line" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                  <p className="om-introline"><SwapText swapKey={mp.error ? "error" : "loading"}>{mp.error ?? "Loading the game..."}</SwapText></p>
                </motion.div>
              )}
              {mp.error && (
                <motion.div key="intro-exit" variants={swapVariants} initial="hidden" animate="visible" exit="exit">
                  {/* "Please try again" needs a way to: a new search for the same game. A room's host has Change game below. */}
                  {!isFriend && mp.game && (
                    <div className="om-result-actions">
                      <button className="om-btn om-btn--primary" onClick={findNew}>Find new match</button>
                    </div>
                  )}
                  {ExitLink}
                </motion.div>
              )}
            </AnimatePresence>
          </AutoHeight>
        </div>
      </motion.div>
    );
  } else if (mp.phase === "playing") {
    body = (
      // A decided duel shows its board and who won, nothing to press: the rest fades out in its place (owner, 2027-01-01).
      <motion.div key="playing" {...swap} className={`om-stage om-stage--play${mp.game?.id === "tictactoe" && duelDecided(mp.turnState) ? " is-decided" : ""}`}>
        {/* The finished board stays to be read, and takes no more input (BOARD_HOLD_MS). */}
        <div className={`om-board${mp.hold ? " is-held" : ""}`}>
        {mp.gameData || mp.turnState ? (
          // A renderer that throws is replaced by a short notice; the match controls below still lead out.
          <ErrorBoundary inline>
          <BoardHoldContext.Provider value={holdBoard}>
          {renderGame({
            gameId: mp.game?.id,
            // Turn games carry no round data (state comes via `turn`); renderers tolerate [].
            gameData: mp.gameData ?? EMPTY_ROUND,
            pointsPerCorrect: mp.game?.pointsPerCorrect,
            // The renderer's answer snapshot rides along; See answers shows it once you've finished (MP-16).
            onGameEnd: (score, opts) => submitScore(score, startRef.current, opts?.review),
            turn: mp.turnState,
            onTurnAction: sendTurnAction,
            multiplayer: true,
            levelTag: mp.level && <LevelTag level={mp.level} />,
            // Normally unused: the board's chunk is preloaded from the search / VS card on.
            fallback: <CourtLoader label="Loading the game..." scale={0.8} />,
          })}
          </BoardHoldContext.Provider>
          </ErrorBoundary>
        ) : (
          <CourtLoader label="Loading the game..." scale={0.8} />
        )}
        </div>
        <div className="om-playbar" ref={barRef}>
          {/* Time decides nothing in the duel. */}
          {mp.game?.id !== "tictactoe" && <span className="om-time"><SessionTimer startedAt={playStartedAt} stoppedAt={mp.hold?.stoppedAt} /></span>}
          {mp.opponents.map((o, i) => (
            <OpponentChip key={playerKey(o) || i} name={o.username || "Player"} photo={o.profile_photo} state={chipStateOf(mp, o)} />
          ))}
        </div>
        {ExitLink}
      </motion.div>
    );
  } else if (mp.phase === "waiting") {
    body = (
      <motion.div key="waiting" {...swap} className="om-stage">
        <div className="om-playbar">
          {mp.opponents.map((o, i) => (
            <OpponentChip key={playerKey(o) || i} name={o.username || "Player"} photo={o.profile_photo} state={chipStateOf(mp, o)} />
          ))}
        </div>
        <div className="om-yourscore">
          <span className="om-yourscore-lbl">Your score</span>
          <span className="om-yourscore-num tnum font-display">{mp.series && mp.seriesMax ? outOf100(mp.yourScore ?? 0, mp.seriesMax) : mp.yourScore ?? 0}</span>
        </div>
        <CourtLoader label={waitingLabel} scale={0.7} gap={2} />
        {reviewPill && <div className="om-pills">{reviewPill}</div>}
        <div className="om-pills is-quiet">
          {isHost ? (
            <>
              <button type="button" className="om-pill om-exit" onClick={pickGame}>Change game</button>
              <button type="button" className="om-pill om-exit" onClick={stop}>{seriesOn ? "Stop series" : "Stop match"}</button>
            </>
          ) : leavePill}
        </div>
      </motion.div>
    );
  } else if (mp.phase === "results") {
    // A win/loss with the top two scores equal means the clock decided it.
    const timeBrokeTie = !!(
      mp.outcome && mp.outcome !== "tie" && mp.standings && mp.standings.length > 1 &&
      mp.standings[0].score === mp.standings[1].score && mp.standings[0].outcome === "win"
    );
    body = (
      <motion.div key="results" {...swap} className="om-stage om-stage--results">
        {series && <span className="om-eyebrow">{`Game ${playedIn(series)} of ${series.games.length}`}</span>}
        <ResultHeadline outcome={mp.outcome} noResult={noResult} />
        {(noResult || mp.ending === "forfeit") && (
          <p className="om-ended-msg">{noResult ? idleWhy(mp.turnState) : "Your opponent left, so you win."}</p>
        )}
        <RankUpLine />
        {timeBrokeTie && <p className="om-time-note">Same score, faster time wins</p>}
        {mp.roomSize > 2 && mp.standings ? (
          <Standings mp={mp} />
        ) : (
          <Matchup mp={mp} showScores />
        )}
        {!series && resultActions}
        {options}
      </motion.div>
    );
  } else if (mp.phase === "ended") {
    body = (
      <motion.div key="ended" {...swap} className="om-stage">
        <div className="om-ended-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </div>
        <h3 className="font-display om-ended-title">{seriesOn ? "Series ended" : "Match ended"}</h3>
        <p className="om-ended-msg">{seriesOn ? `${mp.opponents[0]?.username || "Your opponent"} left the series.` : mp.ended?.message || "Your opponent left the match."}</p>
        {/* What the player had when it ended: the standings of a series, or the score of a round they had finished. */}
        {seriesOn && series ? <SeriesBoard series={series} opponent={mp.opponents[0]?.username || "Opponent"} over />
          : mp.yourScore != null && (
            <div className="om-yourscore">
              <span className="om-yourscore-lbl">Your score</span>
              <span className="om-yourscore-num tnum font-display">{mp.yourScore}</span>
            </div>
          )}
        {mp.game && mp.roomType !== "friend" && (
          <div className="om-result-actions">
            <button className="om-btn om-btn--primary" onClick={findNew}>Find new match</button>
          </div>
        )}
        <div className="om-pills is-quiet">
          {reviewPill}
          <button type="button" className="om-pill" onClick={leaveMatch}>Close game</button>
        </div>
      </motion.div>
    );
  }

  return (
    <div className="om" ref={omRef}>
      {/* Glides from one screen's height to the next instead of jumping. */}
      <AutoHeight className={`om-body${settled ? " is-settled" : ""}`} duration={settled ? 0 : undefined}>
        <div className="om-bodypad">
          <AnimatePresence mode="wait">{body}</AnimatePresence>
        </div>
      </AutoHeight>
    </div>
  );
}

/* ---------------- Sub-components ---------------- */


/** The seconds before a round in which its level can still change: the choice (for whoever asked for the game)
 *  over a line that runs out. The round starts by itself on what is chosen then. */
function LevelChoice({ pick, level, onPick, opponent }: { pick: LevelPick; level: Difficulty | null; onPick: (level: Difficulty) => void; opponent: string }) {
  return (
    <div className="om-level">
      <span className="om-introline">{pick.mine ? "Pick the level" : `${opponent} picks the level`}</span>
      {pick.mine && (
        <SegmentedTabs<Difficulty>
          kind="radio" className="idle-diff" itemClassName="idle-diff-item" thumbRadius={8}
          options={DIFFICULTY_LEVELS} value={level ?? "easy"}
          onChange={onPick} aria-label="Level"
        />
      )}
      <CountdownBar until={pick.until} />
    </div>
  );
}

function Matchup({ mp, showScores = false }: { mp: Mp; showScores?: boolean }) {
  const { self } = useMultiplayer();
  const myPoints = showScores || !self ? null : pointsLine(self.guest ? readGuestPoints() : self.points);
  const youWin = mp.outcome === "win";
  const oppWin = mp.outcome === "loss";
  const tie = mp.outcome === "tie";
  const opp0 = mp.opponents[0];
  // Results: each player's play time under their own card (bold, no "You · name" line).
  const rowOf = (p?: { id?: string | null; username?: string } | null) =>
    mp.standings?.find((r) => (p?.id ? r.id === p.id : p?.username != null && r.username === p.username));
  const timeOf = (p?: { id?: string | null; username?: string } | null) => {
    const ms = showScores ? rowOf(p)?.elapsedMs : null;
    return ms != null ? fmtElapsed(ms, sameSecond(mp.standings)) : null;
  };

  // Rooms of 3+ (not used by the 2-player friend rooms, kept for flexibility):
  // a row of everyone in the room (scores come via Standings).
  if (mp.opponents.length > 1) {
    return (
      <div className={`om-matchup is-trio${mp.opponents.length > 2 ? " is-quad" : ""}`}>
        <PlayerCard side="You" name={self?.username || "You"} tag={tagOf(self)} points={myPoints} photo={self?.profile_photo} delay={0} />
        {mp.opponents.map((o, i) => (
          <PlayerCard
            key={playerKey(o) || i}
            side="Friend"
            name={o.username}
            tag={tagOf(o)}
            points={showScores ? null : pointsLine(o.points)}
            photo={o.profile_photo}
            action={<FriendButton player={o} />}
            state={chipStateOf(mp, o) === "offline" ? "offline" : undefined}
            delay={0.08 * (i + 1)}
          />
        ))}
      </div>
    );
  }

  // In a series the result shows what the game counts for, the same numbers as the standings.
  const counted = mp.series ? mp.series.games.filter((g) => g.result).at(-1)?.result : null;
  return (
    <div className="om-matchup is-duo">
      <PlayerCard
        side="You"
        name={self?.username || "You"}
        tag={tagOf(self)}
        points={myPoints}
        photo={self?.profile_photo}
        score={showScores ? counted?.you ?? mp.yourScore : null}
        result={showScores ? (youWin ? "win" : tie ? "tie" : null) : null}
        time={timeOf(self)}
        delay={0}
      />
      <span className="om-vs font-display">VS</span>
      <PlayerCard
        side="Opponent"
        name={opp0?.username}
        tag={tagOf(opp0)}
        points={showScores ? null : pointsLine(opp0?.points)}
        photo={opp0?.profile_photo}
        action={<FriendButton player={opp0} />}
        score={showScores ? counted?.them ?? mp.opponentScore : null}
        state={!showScores && chipStateOf(mp, opp0) === "offline" ? "offline" : undefined}
        result={showScores ? (oppWin ? "win" : tie ? "tie" : null) : null}
        time={timeOf(opp0)}
        delay={0.1}
      />
    </div>
  );
}

/** Final scoreboard for 3-player rooms — ranked rows, winner highlighted. */
function Standings({ mp }: { mp: Mp }) {
  const { self } = useMultiplayer();
  if (!mp.standings) return null;
  return (
    <div className="om-standings">
      {mp.standings.map((row, i) => {
        const isYou = row.id ? row.id === self?.id : row.username === self?.username;
        return (
          <motion.div
            key={playerKey(row) || i}
            className={`om-strow${row.outcome === "win" ? " is-win" : ""}${isYou ? " is-you" : ""}`}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: i * 0.1, ease: EASE }}
          >
            <span className="om-st-place tnum font-display">{i + 1}</span>
            <img
              className="om-st-av"
              src={row.profile_photo || defaultAvatar.src}
              alt=""
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }}
            />
            <span className="om-st-name" title={[row.username, tagOf(row)].filter(Boolean).join(" ")}>
              <span className="om-st-namecol">
                <span className="om-st-uname"><PlayerName name={row.username || "Player"} /></span>
                {tagOf(row) && <span className="om-st-id tnum">{tagOf(row)}</span>}
              </span>
              {isYou && <span className="om-st-you">YOU</span>}
            </span>
            {row.outcome === "win" && (
              <span className="om-st-crown" aria-label="Winner">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M5 16l-2-9 5.5 4L12 5l3.5 6L21 7l-2 9H5zm0 2h14v2H5v-2z" /></svg>
              </span>
            )}
            {!isYou && <FriendButton player={row} iconOnly />}
            <span className="om-st-end">
              {row.elapsedMs != null && <span className="om-st-time tnum">{fmtElapsed(row.elapsedMs, sameSecond(mp.standings))}</span>}
              <span className="om-st-score tnum"><AnimatedNumber value={row.counts ?? row.score} /></span>
            </span>
          </motion.div>
        );
      })}
    </div>
  );
}

function ResultHeadline({ outcome, series = false, noResult = false }: { outcome: "win" | "loss" | "tie" | null; series?: boolean; noResult?: boolean }) {
  const map = series ? {
    win: { text: "You win the series!", cls: "is-win" },
    loss: { text: "You lost the series", cls: "is-loss" },
    tie: { text: "The series is a draw", cls: "is-tie" },
  } as const : {
    win: { text: "You win!", cls: "is-win" },
    loss: { text: "You lost", cls: "is-loss" },
    tie: { text: noResult ? "No result" : "It's a draw", cls: "is-tie" },
  } as const;
  const r = outcome ? map[outcome] : null;
  if (!r) return null;
  return (
    <motion.h3
      className={`font-display om-headline ${r.cls}`}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 18, delay: 0.1 }}
    >
      {r.text}
    </motion.h3>
  );
}

function ResultActions({
  mp, isFriend, isHost, againLabel, onAgain, onRespond, onCancel,
}: {
  mp: ReturnType<typeof useMultiplayer>["mp"];
  isFriend: boolean;
  isHost: boolean;
  againLabel: string;
  onAgain: () => void;
  onRespond: (accept: boolean) => void;
  onCancel: () => void;
}) {
  let key: string;
  let content: React.ReactNode;

  if (mp.proposal?.role === "theirs") {
    // Incoming request from the opponent (1v1 only).
    key = "incoming";
    content = (
      <div className="om-prompt">
        <p className="om-prompt-text"><strong>{mp.proposal.fromName || "Opponent"}</strong> {proposalText(mp.proposal)}</p>
        <div className="om-actions">
          <button className="om-btn om-btn--primary" onClick={() => onRespond(true)}>Accept</button>
          <button className="om-btn om-btn--ghost" onClick={() => onRespond(false)}>Decline</button>
        </div>
      </div>
    );
  } else if (mp.proposal?.role === "mine") {
    key = "outgoing";
    content = (
      <div className="om-prompt">
        <p className="om-prompt-text">{sentText(mp.proposal)}. Waiting for your opponent...</p>
        <button className="om-btn om-btn--ghost" onClick={onCancel}>Cancel request</button>
      </div>
    );
  } else if (isFriend && !isHost) {
    // Guests wait for the host's call.
    key = "guest";
    content = (
      <p className="om-prompt-text">Waiting for the host<span className="om-dots"><i /><i /><i /></span></p>
    );
  } else {
    // The host (friend room) or either player (1v1): the same again.
    key = "default";
    content = (
      <div className="om-result-actions">
        <div className="om-actions">
          <button className="om-btn om-btn--primary" onClick={onAgain}>{againLabel}</button>
        </div>
      </div>
    );
  }

  // Crossfade between actions / prompts so rematch + switch + cancel
  // notifications fade in and out smoothly; the box glides between their heights (UI-23).
  return (
    <AutoHeight style={{ width: "100%" }}>
      <AnimatePresence mode="wait">
        <motion.div
          key={key}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: EASE }}
          style={{ width: "100%", display: "flex", justifyContent: "center" }}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    </AutoHeight>
  );
}

function OpponentChip({ name, photo, state }: { name: string; photo?: string | null; state: "playing" | "finished" | "offline" }) {
  const label = state === "offline" ? "Reconnecting" : state === "finished" ? "Finished" : "Playing";
  const reduce = useReducedMotion();
  return (
    // A small pulse the moment they finish: this is what the finished board waits for.
    <motion.div
      className={`om-chip is-${state}`}
      initial={false}
      animate={{ scale: state === "finished" && !reduce ? [1, 1.08, 1] : 1 }}
      transition={{ duration: durations.slow }}
    >
      <img className="om-chip-av" src={photo || defaultAvatar.src} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }} />
      <span className="om-chip-meta">
        <span className="om-chip-name" title={name}>{name}</span>
        <span className="om-chip-state">
          <SwapText swapKey={state}>
            {state === "playing" && <span className="om-dots"><i /><i /><i /></span>}
            {label}
          </SwapText>
        </span>
      </span>
    </motion.div>
  );
}
