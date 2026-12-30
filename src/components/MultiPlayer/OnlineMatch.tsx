import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import "../../styles/Multiplayer.css";
import { playerKey, useMultiplayer, type LevelPick } from "../../context/MultiplayerContext";
import { useModal } from "../../context/ModalContext";
import { renderGame, preloadGameRenderer } from "../../Game Renderers/RenderGame";
import ErrorBoundary from "../ErrorBoundary";
import { fadeIn, popIn, swap as swapVariants } from "../../motion/variants";
import { CourtLoader } from "../ui";
import SessionTimer from "../ui/SessionTimer";
import SwapText from "../motion/SwapText";
import AutoHeight from "../motion/AutoHeight";
import PlayerCard from "./PlayerCard";
import { tagOf } from "./playerTag";
import PlayerName from "./PlayerName";
import RankUpLine from "../RankUpLine";
import SeriesBoard, { NextGame } from "./SeriesBoard";
import LevelTag from "../LevelTag";
import CountdownBar from "./CountdownBar";
import SegmentedTabs from "../motion/SegmentedTabs";
import { DIFFICULTY_LEVELS } from "../../hooks/useDifficulty";
import { SERIES_RESULT_MS, outOf100, playedIn, proposalText, sentText, type SeriesLength, type SeriesLevel } from "../../utils/seriesView";
import AnimatedNumber from "../motion/AnimatedNumber";
import { VS_INTRO_MS } from "../../utils/onlineWire";
import { useStageInView } from "./useInView";
import RoomInvite from "./RoomInvite";
import { ONLINE_PATH } from "../../utils/challenge";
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

/** "All-Star · 740 pts" context line for the VS cards. */
function skillLine(p?: { rank?: string | number; points?: string | number } | null): string | null {
  if (!p) return null;
  const bits = [p.rank, p.points != null ? `${Number(p.points).toLocaleString("en-US")} pts` : null].filter(Boolean);
  return bits.length ? bits.join(" · ") : null;
}

/** 83000 -> "1:23" (m:ss, zero-padded seconds) for the results time lines. */
function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The full online-match experience, driven entirely by the multiplayer store. */
export default function OnlineMatch() {
  const { mp, submitScore, sendTurnAction, proposeAgain, respondProposal, cancelProposal, leaveMatch, findMatch, findAnyMatch, clearNotice, stopMatch, restartRoom, proposeSwitch, proposeRandom, proposeSeries, setLevel, canSeries, canRoom, self } = useMultiplayer();
  const { open } = useModal();
  const pathname = usePathname();

  // Wall-clock start of the current round, re-armed on every transition INTO
  // "playing" (a matchRestart re-enters playing, so rematches re-arm too).
  // Feeds the score-then-time tiebreak and the on-screen session timer.
  const startRef = useRef<number>(Date.now());
  const [playStartedAt, setPlayStartedAt] = useState<number>();
  // The match's board is its own chunk: fetch it while the search / VS card is on screen (and again for a
  // switched game), so the round never waits on it.
  const matchGameId = mp.game?.id;
  useEffect(() => { void preloadGameRenderer(matchGameId); }, [matchGameId]);
  useEffect(() => {
    if (mp.phase === "playing") {
      startRef.current = Date.now();
      setPlayStartedAt(startRef.current);
    }
  }, [mp.phase]);

  // Each new screen of the match is brought into view (MP-17): the lobby had the page scrolled down to the
  // Multiplayer card. A restarted round passes through "intro", so it counts as new too.
  const omRef = useRef<HTMLDivElement>(null);
  // Who searched for any game does so again from "Find new match".
  const wasAny = useRef(false);
  useEffect(() => { if (mp.phase === "searching") wasAny.current = mp.any; }, [mp.phase, mp.any]);
  // "+N pts" has its own pill on the results; every other notice shows under the stage (MP-18).
  const notice = mp.notice?.kind === "points" ? null : mp.notice;
  // In a series a game's own result gives way to the standings by itself.
  const [standingsUp, setStandingsUp] = useState(false);
  const { phase, series } = mp;
  useEffect(() => {
    if (phase !== "results" || !series) return setStandingsUp(false);
    // Back from a reload with little time left before the next game: the standings straight away.
    const left = series.nextAt === null ? SERIES_RESULT_MS : Math.min(SERIES_RESULT_MS, series.nextAt - Date.now() - 4000);
    const id = window.setTimeout(() => setStandingsUp(true), Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [phase, series]);
  const screen = mp.phase === "idle" || mp.phase === "lobby" ? null : `${mp.phase}:${mp.game?.id ?? ""}${standingsUp ? ":standings" : ""}`;
  useStageInView(
    omRef,
    screen,
    mp.phase === "playing",
    notice && notice.text,
    notice?.kind === "error",
  );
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
  const pickGame = () => open("gamePicker", {
    currentId: mp.game?.id,
    seated: mp.roomSize,
    onPick: (g: Game) => (isFriend ? restartRoom(g) : proposeSwitch(g)),
    onRandom: more ? nextRandom : undefined,
  });
  const pickSeries = () => open("matchOptions", { title: "Play series", room: isFriend, onPick: nextSeries });
  // Friend rooms: the host can switch everyone to another game mid-round (no handshake) or stop the
  // match (everyone back to the lobby); a guest leaves the room. One line of quiet links while the round
  // is on (intro, playing); once you're done the same actions are pills.
  const ExitLink = isHost
    ? (
      <div className="om-exitrow">
        <button className="om-exit" onClick={pickGame}>Change game</button>
        <button className="om-exit" onClick={stopMatch}>{seriesOn ? "Stop series" : "Stop match"}</button>
      </div>
    )
    : <button className="om-exit" onClick={leaveMatch}>{isFriend ? "Leave room" : seriesOn ? "Leave series" : "Close game"}</button>;

  // The after-play screens (waiting, results, ended) end in one row of equal pills (MP-19). See answers comes
  // first: the round's answers, once YOU have finished it (the store holds a review only from your own submit
  // until the next round starts).
  const reviewPill = mp.review ? (
    <button type="button" className="om-pill om-review" onClick={() => open("answerReview")}>See answers</button>
  ) : null;
  const leavePill = (
    <button type="button" className="om-pill om-exit" onClick={leaveMatch}>
      {isHost ? "Close room" : isFriend ? "Leave room" : seriesOn ? "Leave series" : "Close game"}
    </button>
  );

  // After a random game the first button is the next random one (owner, 2026-12-29).
  const randomAgain = more && mp.random && !series;
  const resultActions = (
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
  const changePill = (!isFriend || isHost) && !mp.proposal && (
    <button type="button" className="om-pill" onClick={pickGame}>Change game</button>
  );
  const roomInvite = isFriend && canRoom && pathname === ONLINE_PATH && <RoomInvite code={mp.code} seated={mp.roomSize} />;
  const seriesPill = more && !mp.proposal && (
    <button type="button" className="om-pill" onClick={pickSeries}>
      Play series
    </button>
  );

  // ---- Per-phase body ----
  let body: React.ReactNode = null;

  if (mp.phase === "searching") {
    body = (
      <motion.div key="searching" {...swap} className="om-stage om-stage--compact">
        <CourtLoader label={self?.guest ? "Finding an opponent..." : "Finding an opponent near your rank..."} scale={0.8} />
        {mp.queueInfo && mp.queueInfo.inQueue > 1 && (
          <p className="om-queue-note">{`#${mp.queueInfo.position} in queue · the match widens the longer you wait`}</p>
        )}
        <button className="om-btn om-btn--ghost" onClick={leaveMatch} style={{ marginTop: 6 }}>Cancel</button>
      </motion.div>
    );
  } else if (mp.phase === "intro") {
    // A random game, or the first of a series: the players first, then what they play (gameHidden).
    const late = mp.introMs > VS_INTRO_MS;
    const ready = mp.gameData || mp.turnState || mp.levelPick || (late && !mp.introElapsed);
    body = (
      <motion.div key="intro" {...swap} className={`om-stage${late ? " om-stage--reveal" : ""}`}>
        <span className="om-eyebrow">
          {series ? (late ? `Series, ${series.games.length} games` : `Series, game ${series.at + 1} of ${series.games.length}`) : isFriend ? "Private match" : "Match found"}
        </span>
        {!late && <p className="om-gameline">{mp.game?.name}{!mp.levelPick?.mine && <LevelTag level={mp.level} />}</p>}
        {/* Above the cards, so it is on screen for all of its few seconds on a phone held sideways too. */}
        {mp.levelPick && <LevelChoice pick={mp.levelPick} level={mp.level} onPick={setLevel} opponent={isFriend ? "The host" : mp.opponents[0]?.username || "Your opponent"} />}
        {late ? (
          <div className="om-reveal">
            <Matchup mp={mp} />
            <AutoHeight>
              <AnimatePresence initial={false}>
                {!mp.gameHidden && mp.game && (
                  <motion.div key="game" className="om-reveal-game" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    <NextGame label={series ? `Game ${series.at + 1} of ${series.games.length}` : "You will play"} name={mp.game.name} level={mp.level} />
                  </motion.div>
                )}
              </AnimatePresence>
            </AutoHeight>
          </div>
        ) : <Matchup mp={mp} />}
        {/* A round that failed to load: the line swaps to the error and the phase's own exit control
            fades in under it (the box glides to fit), so nobody is stuck on the VS card. */}
        <AutoHeight style={{ width: "100%" }}>
          <p className="om-introline">
            <SwapText swapKey={mp.error ? "error" : ready ? "ready" : "loading"}>
              {mp.error ? mp.error : ready ? "Get ready..." : "Loading the game..."}
            </SwapText>
          </p>
          <AnimatePresence initial={false}>
            {mp.error && (
              <motion.div key="intro-exit" variants={swapVariants} initial="hidden" animate="visible" exit="exit">
                {ExitLink}
              </motion.div>
            )}
          </AnimatePresence>
        </AutoHeight>
      </motion.div>
    );
  } else if (mp.phase === "playing") {
    body = (
      <motion.div key="playing" {...swap} className="om-stage om-stage--play">
        {mp.gameData || mp.turnState ? (
          // A renderer that throws is replaced by a short notice; the match controls below still lead out.
          <ErrorBoundary inline>
          {renderGame({
            gameId: mp.game?.id,
            // Turn games carry no round data (state comes via `turn`); renderers tolerate [].
            gameData: mp.gameData ?? EMPTY_ROUND,
            pointsPerCorrect: mp.game?.pointsPerCorrect,
            // The renderer's answer snapshot rides along; See answers shows it once you've finished (MP-16).
            onGameEnd: (score, opts) => submitScore(score, Date.now() - startRef.current, opts?.review),
            turn: mp.turnState,
            onTurnAction: sendTurnAction,
            multiplayer: true,
            levelTag: mp.level && <LevelTag level={mp.level} />,
            // Normally unused: the board's chunk is preloaded from the search / VS card on.
            fallback: <CourtLoader label="Loading the game..." scale={0.8} />,
          })}
          </ErrorBoundary>
        ) : (
          <CourtLoader label="Loading the game..." scale={0.8} />
        )}
        <div className="om-playbar">
          <SessionTimer startedAt={playStartedAt} />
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
              <button type="button" className="om-pill om-exit" onClick={stopMatch}>{seriesOn ? "Stop series" : "Stop match"}</button>
            </>
          ) : leavePill}
        </div>
      </motion.div>
    );
  } else if (mp.phase === "results" && series && standingsUp) {
    body = (
      <motion.div key="series" {...swap} className="om-stage om-stage--results">
        {series.done
          ? <ResultHeadline outcome={series.outcome} series />
          : <span className="om-eyebrow">{`Standings, ${playedIn(series)} of ${series.games.length} games played`}</span>}
        {series.done && series.outcome !== "tie" && series.you.points === series.them.points && (
          <p className="om-time-note">{series.you.wins === series.them.wins ? "Same points, faster time wins" : "Same points, more games won"}</p>
        )}
        <SeriesBoard series={series} opponent={mp.opponents[0]?.username || "Opponent"} />
        {series.done && resultActions}
        <MoreOptions>
          {series.done && (changePill || seriesPill) && <div className="om-pills">{changePill}{seriesPill}</div>}
          <div className="om-pills is-quiet">
            {series.done && reviewPill}
            {isHost && <button type="button" className="om-pill om-link" onClick={stopMatch}>{series.done ? "Back to lobby" : "Stop series"}</button>}
            {leavePill}
          </div>
          {series.done && roomInvite}
        </MoreOptions>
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
        {/* "+N pts" toast: an overlay in the card's top-right corner (absolute, so its arrival and
            departure never move the layout); the "added to your profile" tail is hidden below 820px. */}
        <AnimatePresence>
          {mp.notice?.kind === "points" && (
            <motion.span key="pts" className="om-points" role="status" variants={popIn} initial="hidden" animate="visible" exit="exit">
              {mp.notice.text.split(/(?= added)/).map((part, i) => <span key={i} className={i ? "om-points-tail" : undefined}>{part}</span>)}
            </motion.span>
          )}
        </AnimatePresence>
        {series && <span className="om-eyebrow">{`Game ${playedIn(series)} of ${series.games.length}`}</span>}
        <ResultHeadline outcome={mp.outcome} />
        <RankUpLine />
        {timeBrokeTie && <p className="om-time-note">Same score, faster time wins</p>}
        {mp.roomSize > 2 && mp.standings ? (
          <Standings mp={mp} />
        ) : (
          <Matchup mp={mp} showScores />
        )}
        {!series && resultActions}
        <MoreOptions>
          {!series && (changePill || seriesPill) && <div className="om-pills">{changePill}{seriesPill}</div>}
          <div className="om-pills is-quiet">
            {reviewPill}
            {isHost && <button type="button" className="om-pill om-link" onClick={stopMatch}>Back to lobby</button>}
            {leavePill}
          </div>
          {!series && roomInvite}
        </MoreOptions>
      </motion.div>
    );
  } else if (mp.phase === "ended") {
    body = (
      <motion.div key="ended" {...swap} className="om-stage">
        <div className="om-ended-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </div>
        <h3 className="font-display om-ended-title">Match ended</h3>
        <p className="om-ended-msg">{mp.ended?.message || "Your opponent left the match."}</p>
        {mp.game && mp.roomType !== "friend" && (
          <div className="om-result-actions">
            <button className="om-btn om-btn--primary" onClick={() => (wasAny.current ? findAnyMatch() : findMatch(mp.game as Game, mp.level ?? undefined))}>Find new match</button>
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
      {/* Glides from one screen's height to the next, so the notice under it rides along instead of jumping. */}
      <AutoHeight className={`om-body${settled ? " is-settled" : ""}`} duration={settled ? 0 : undefined}>
        <div className="om-bodypad">
          <AnimatePresence mode="wait">{body}</AnimatePresence>
        </div>
      </AutoHeight>
      {/* Back to the room or the idle screen, the Multiplayer card shows it: opening here too would push that card
          down while this screen fades out. */}
      <NoticeSlot notice={screen ? notice : null} onClose={clearNotice} />
    </div>
  );
}

/* ---------------- Sub-components ---------------- */


/** After a game one button goes on with the same setup; everything else waits behind this one (owner, 2026-12-30). */
function MoreOptions({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="om-more">
      <button type="button" className="om-pill om-more-btn" aria-expanded={shown} onClick={() => setShown(!shown)}>
        More options
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <AutoHeight style={{ width: "100%" }}>
        <AnimatePresence initial={false}>
          {shown && <motion.div key="more" className="om-more-in" variants={fadeIn} initial="hidden" animate="visible" exit="exit">{children}</motion.div>}
        </AnimatePresence>
      </AutoHeight>
    </div>
  );
}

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
  const youWin = mp.outcome === "win";
  const oppWin = mp.outcome === "loss";
  const tie = mp.outcome === "tie";
  const opp0 = mp.opponents[0];
  // Results: each player's play time under their own card (bold, no "You · name" line).
  const rowOf = (p?: { id?: string | null; username?: string } | null) =>
    mp.standings?.find((r) => (p?.id ? r.id === p.id : p?.username != null && r.username === p.username));
  const timeOf = (p?: { id?: string | null; username?: string } | null) => {
    const ms = showScores ? rowOf(p)?.elapsedMs : null;
    return ms != null ? fmtElapsed(ms) : null;
  };

  // Rooms of 3+ (not used by the 2-player friend rooms, kept for flexibility):
  // a row of everyone in the room (scores come via Standings).
  if (mp.opponents.length > 1) {
    return (
      <div className={`om-matchup is-trio${mp.opponents.length > 2 ? " is-quad" : ""}`}>
        <PlayerCard side="You" name={self?.username || "You"} tag={tagOf(self)} photo={self?.profile_photo} delay={0} />
        {mp.opponents.map((o, i) => (
          <PlayerCard
            key={playerKey(o) || i}
            side="Friend"
            name={o.username}
            tag={tagOf(o)}
            photo={o.profile_photo}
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
    <div className="om-matchup">
      <PlayerCard
        side="You"
        name={self?.username || "You"}
        tag={tagOf(self)}
        sub={showScores ? null : skillLine(self)}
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
        sub={showScores ? null : skillLine(opp0)}
        photo={opp0?.profile_photo}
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
            <span className="om-st-end">
              {row.elapsedMs != null && <span className="om-st-time tnum">{fmtElapsed(row.elapsedMs)}</span>}
              <span className="om-st-score tnum"><AnimatedNumber value={row.counts ?? row.score} /></span>
            </span>
          </motion.div>
        );
      })}
    </div>
  );
}

function ResultHeadline({ outcome, series = false }: { outcome: "win" | "loss" | "tie" | null; series?: boolean }) {
  const map = series ? {
    win: { text: "You win the series!", cls: "is-win" },
    loss: { text: "You lost the series", cls: "is-loss" },
    tie: { text: "The series is a draw", cls: "is-tie" },
  } as const : {
    win: { text: "You win!", cls: "is-win" },
    loss: { text: "You lost", cls: "is-loss" },
    tie: { text: "It's a draw", cls: "is-tie" },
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
  return (
    <div className={`om-chip is-${state}`}>
      <img className="om-chip-av" src={photo || defaultAvatar.src} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).src = defaultAvatar.src; }} />
      <span className="om-chip-meta">
        <span className="om-chip-name" title={name}>{name}</span>
        <span className="om-chip-state">
          {state === "playing" && <span className="om-dots"><i /><i /><i /></span>}
          <SwapText>{label}</SwapText>
        </span>
      </span>
    </div>
  );
}

/** The match's notices (a refused move, a player who dropped, a declined rematch), under the stage on every
 *  screen: in the flow, so nothing is covered and nothing in the stage moves; only the card's bottom edge glides.
 *  Empty, the slot has no height. A notice that follows another swaps its text in the same box, which glides to
 *  the new line count. Errors never clear by themselves, only by their X. */
function NoticeSlot({ notice, onClose }: { notice: { kind: string; text: string } | null; onClose: () => void }) {
  return (
    <AutoHeight className="om-noticeslot">
      <AnimatePresence initial={false}>
        {notice && (
          <motion.div key="notice" className="om-notice-row" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
            <div role={notice.kind === "error" ? "alert" : "status"} className={`om-notice is-${notice.kind}`}>
              <AutoHeight className="om-notice-text"><SwapText>{notice.text}</SwapText></AutoHeight>
              <AnimatePresence initial={false}>
                {notice.kind === "error" && (
                  <motion.button key="x" type="button" className="om-notice-x" onClick={onClose} aria-label="Dismiss" variants={fadeIn} initial="hidden" animate="visible" exit="exit">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </AutoHeight>
  );
}
