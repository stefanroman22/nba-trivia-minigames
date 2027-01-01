/**
 * Global multiplayer state, mounted once above the routes so a dropped
 * player can reconnect from anywhere and be dropped straight back into their
 * match. All socket wiring lives here; screens consume `useMultiplayer()`.
 *
 * Covers both flavours of online play:
 *   • random 1v1 matchmaking ("Play online")
 *   • private friend rooms — the host generates a 6-digit code, friends join
 *     with it, and the host starts the room from its lobby.
 *
 * The reducer is a small state machine whose `phase` drives the UI:
 *   idle → searching → intro → playing → waiting → results        (matchmaking)
 *   idle → lobby → intro → playing → waiting → results            (friend room)
 * with `ended` (someone left) and per-stage notices/proposals layered on top.
 *
 * Mirrors the event contract in multiplayer_server/src/index.js.
 */
import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState,
  type ReactNode,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import { usePathname } from "next/navigation";
import { friendPhotoUrl } from "../hooks/useFriends";
import { useFriendLinks, type FriendLink } from "../hooks/useFriendLinks";
import { useNavigate } from "../hooks/useNavigate";
import { useAuthStatus } from "../hooks/useAuthStatus";
import socket, { socketConfigured } from "../socket";
import type { AppDispatch, RootState } from "../store";
import { applyAward, clearRankUp, type AwardReceipt } from "../store/userSlice";
import { getAccessToken, refreshSession } from "../utils/Api";
import { BAN_CODE, reportBan } from "../utils/ban";
import { GUEST_NAME_RULES, guestDisplayName, isGuestName, readGuest, setGuestName as keepGuestName, storeGuest } from "../utils/guestIdentity";
import { addGuestPoints, readGuestPoints } from "../utils/guestPoints";
import { BOARD_HOLD_MS, FINISHED_SHOWN_MS, REEL_MS, PLAYERS_FIRST_MS, GAME_REEL_MS, VS_INTRO_MS, rebaseTurnClock, withPhoto } from "../utils/onlineWire";
import { askLeaveRoom, leaveCopy } from "../utils/roomLeave";
import { navHistory } from "../utils/navHistory";
import { isAccessTokenExpired } from "../utils/session";
import { MAX_ROOM_SIZE, NOT_ONLINE } from "../utils/roomSizes";
import { ONLINE_GAMES, onlinePath } from "../utils/onlineAsk";
import { pickRandom } from "../utils/randomGame";
import { ENDED_TEXT, NO_CHALLENGES, ONLINE_PATH, liveChallenge, type Challenges, type ChallengeWhat, type SentChallenge, type SeriesWant, type WireChallenge } from "../utils/challenge";
import type { RoomPlan } from "../utils/roomPlan";
import type { ProposalDetails, SeriesLength, SeriesLevel, SeriesView } from "../utils/seriesView";
import type { Difficulty, Game, GameData, PlayerInfo } from "../types/types";
import type { AnswerReview } from "../types/review";
import { turnReview } from "../utils/turnReview";
import { duelDecided, duelOutcome } from "../utils/tttBoard";
import { TTT_ONLINE } from "../utils/gameScoring";

/** Who "you" are in a turn game's review (the matchResult handler reads it from `self`). */
type ReviewSelf = { uid: string; name: string; photo?: string | null };
import { games, visibleGames } from "../utils/GameUtils";

// ---- When the provider holds a socket. Signed-in visitors do on every page, so a friend's challenge
//      reaches them. On a game page, the Online page, and anywhere they are in a room, a search or a
//      friend-room request, or may still resume one (the resume marker below), it is their seat: the page
//      the relay plays with (seatWanted). Elsewhere it only listens (identify's `watch`) and takes no match
//      away from another tab. Guests connect only for the second part: most of them never play online.
//      readyOnline() still connects on demand for Play 1v1 from anywhere. ----
const GAME_PATHS = new Set([ONLINE_PATH, ...visibleGames.filter((g) => g.id !== "coming-soon").map((g) => g.urlPath)]);
/** A page that only listens and is out of sight this long lets go of its connection until it is back. */
const HIDDEN_LET_GO_MS = 60_000;

// A timestamp in localStorage while a room or match is live (re-stamped when the page is hidden or
// unloaded), removed when the player is back to idle. A reload or a cold start on any page within
// the relay's lobby grace (LOBBY_GRACE_MS, 5 min, MP-7) reconnects so resumeMatch can bring them back.
const RESUME_KEY = "mp:resumeAt";
const RESUME_FRESH_MS = 6 * 60 * 1000;
/** How long a page waits for the room it may come back to before it shows its start screen. */
const RESUME_SHOWN_MS = 2500;

function stampResumeMarker(): void {
  try { localStorage.setItem(RESUME_KEY, String(Date.now())); } catch { /* storage unavailable */ }
}
function clearResumeMarker(): void {
  try { localStorage.removeItem(RESUME_KEY); } catch { /* storage unavailable */ }
}
/** How long the resume marker stays fresh, in ms (0 = none or stale). */
function resumeMarkerLeftMs(): number {
  try {
    const at = Number(localStorage.getItem(RESUME_KEY));
    const left = RESUME_FRESH_MS - (Date.now() - at);
    return at > 0 && left > 0 ? left : 0;
  } catch {
    return 0;
  }
}

/** The one rule for whether this page should be the one the game server plays with. */
function seatWanted({ signedIn, guest, pathname, phase, pending, resumable }: {
  signedIn: boolean;
  /** Known to have no account (not merely "not signed in yet"). */
  guest: boolean;
  pathname: string | null;
  phase: Phase;
  /** A friend-room create/join request, or a challenge to a friend, is out (phase is still idle). */
  pending: boolean;
  /** A fresh resume marker: the player may still have a room to come back to. */
  resumable: boolean;
}): boolean {
  if (signedIn && GAME_PATHS.has(pathname ?? "")) return true;
  return (signedIn || guest) && (phase !== "idle" || pending || resumable);
}

type Phase = "idle" | "searching" | "lobby" | "intro" | "playing" | "waiting" | "results" | "ended";
type Outcome = "win" | "loss" | "tie";
type Ending = "forfeit" | "noResult";
type NoticeKind = "info" | "warn" | "error" | "points";
type RoomType = "match" | "friend";

export interface Notice { kind: NoticeKind; text: string }
export interface Proposal extends ProposalDetails {
  role: "mine" | "theirs";
  gameId?: string;
  fromName?: string;
}
/** The series, with the relay's countdown turned into a time on this device's clock. */
export type LiveSeries = SeriesView & { nextAt: number | null };
/** The seconds before a round in which whoever asked for it sets its level (`until`: on this device's clock). */
export interface LevelPick { mine: boolean; until: number }

/** Live per-opponent presence/progress, keyed by public id (username fallback). */
export interface OppStatus {
  online: boolean;
  done: boolean;
  progress: { round: number; total: number } | null;
}

/** Stable key for a player: public id when present, else display name. */
// eslint-disable-next-line react-refresh/only-export-components
export const playerKey = (p?: { id?: string | null; username?: string } | null): string =>
  p?.id || p?.username || "?";

export interface LobbyMember extends PlayerInfo {
  id: string;
  username: string;
  isHost: boolean;
  online: boolean;
}

export interface FriendLobby {
  code: number;
  game: Game;
  capacity: number;
  min: number;
  max: number;
  hostUid: string;
  members: LobbyMember[];
  /** What it plays next; not sent by a relay from before rooms could play a random game or a series. */
  next?: RoomPlan;
}

/** One row of the final scoreboard (any room size), best score first. */
export interface Standing extends PlayerInfo {
  score: number;
  /** In a series: what the score counts for, out of 100. */
  counts?: number;
  /** Play time in ms — breaks equal-score ties (fastest wins); null if unknown. */
  elapsedMs?: number | null;
  outcome: Outcome;
}

export interface MpState {
  phase: Phase;
  code: number | null;
  game: Game | null;
  /** Searching for an opponent in any game (`game` is then null until one is found). */
  any: boolean;
  /** The level this game is played on; null for games without levels. */
  level: Difficulty | null;
  levelPick: LevelPick | null;
  /** This game was drawn at random for this player: its end offers another random one. */
  random: boolean;
  series: LiveSeries | null;
  roomType: RoomType | null;
  roomSize: number;
  role: "host" | "guest" | null;
  /** Where you stand in the matchmaking queue while searching. */
  queueInfo: { inQueue: number; position: number } | null;
  opponents: PlayerInfo[];
  oppStatus: Record<string, OppStatus>;
  lobby: FriendLobby | null;
  /** Pending friend-room request, so buttons can show progress. */
  friendPending: "create" | "join" | null;
  /** Inline error for the code-entry UI (kept out of the global notice bar). */
  friendJoinError: string | null;
  gameData: GameData[] | null;
  /** Authoritative turn-engine state broadcast by the server (contract #6);
   *  shape is game-specific — renderers cast it. Null outside turn games. */
  turnState: unknown;
  /** Tic-Tac-Toe: the square the opponent is on, and the last wrong answer (`cell` null: this player's own; `n` counts them). */
  turnPick: number | null;
  turnMiss: { cell: number | null; n: number } | null;
  introElapsed: boolean;
  /** When this round's intro has been on screen long enough (this device's clock): its bar and its timer. */
  introUntil: number;
  /** False for the first moments of an intro that brings something new: the players show alone, and the page does not
   *  name the game yet. True from the search on for a game this player asked for. */
  gameShown: boolean;
  /** When the reel of a game nobody knew starts (this device's clock); null for a known one. `gameShown` turns true as it lands. */
  reelAt: number | null;
  /** The round is over for this player and its board still stands, to be read (still "playing").
   *  `stoppedAt`: when its last answer stood there, where the clock stops; `submitted`: the score is in, so the waiting
   *  screen is next. */
  hold: { stoppedAt: number; submitted: boolean } | null;
  yourScore: number | null;
  /** In a series: the most this round pays, to show your score out of 100 like the standings do. */
  seriesMax: number | null;
  /** This round's answer snapshot, handed back by the renderer with your score (MP-16). Set only once
   *  you have finished (SUBMITTED), cleared by every new round, so it can never show answers mid-play. */
  review: AnswerReview | null;
  opponentScore: number | null;
  standings: Standing[] | null;
  outcome: Outcome | null;
  /** A Tic-Tac-Toe duel that did not end on the board: the opponent left it (a win), or nobody played (no result). */
  ending: Ending | null;
  proposal: Proposal | null;
  ended: { reason: string; message: string } | null;
  notice: Notice | null;
  /** Why the match just ended ("The host ended the match."), until the FRIEND_LOBBY behind it opens the room. */
  stopped: string | null;
  /** The current round failed to load (relay roundDataError), while in "intro": OnlineMatch shows it with
   *  an exit. Cleared by the next round (ROUND_DATA / MATCH_RESTART) and by any new room state. */
  error: string | null;
}

const initial: MpState = {
  phase: "idle", code: null, game: null, any: false, level: null, levelPick: null, random: false, series: null, roomType: null, roomSize: 2, role: null,
  queueInfo: null, opponents: [], oppStatus: {}, lobby: null, friendPending: null,
  friendJoinError: null, gameData: null, turnState: null, turnPick: null, turnMiss: null, introElapsed: false, introUntil: 0, gameShown: false, reelAt: null, hold: null, yourScore: null, seriesMax: null, review: null,
  opponentScore: null, standings: null, outcome: null, ending: null, proposal: null, ended: null,
  notice: null, stopped: null, error: null,
};

interface LobbySnapshot {
  code: number;
  game: Game;
  capacity: number;
  min: number;
  max: number;
  hostUid: string;
  members: LobbyMember[];
  /** Not sent by a relay from before rooms could play a random game or a series. */
  next?: RoomPlan;
}

type Action =
  | { t: "FIND"; game: Game | null; level?: Difficulty; /** Drawn here, not picked. */ random?: boolean }
  | { t: "SEARCHING"; inQueue?: number; position?: number }
  | { t: "NO_OPPONENT" }
  | { t: "GAME_SHOWN" }
  | { t: "HOLD"; stoppedAt: number }
  | { t: "HOLD_OVER" }
  | { t: "ALL_FINISHED" }
  | { t: "MATCH_FOUND"; code: number; role: "host" | "guest"; opponents: PlayerInfo[]; game: Game; level: Difficulty | null; random: boolean; roomType: RoomType; roomSize: number; series: LiveSeries | null; introUntil: number; /** The room or the challenge named this game. */ named: boolean }
  | { t: "LEVEL"; level: Difficulty | null }
  | { t: "ROUND_DATA"; gameData: GameData[]; game?: Game; seriesMax?: number | null }
  | { t: "TURN_STATE"; state: unknown }
  | { t: "TURN_PICK"; cell: number | null }
  | { t: "TURN_MISS"; cell: number | null }
  | { t: "ROUND_ERROR"; message: string }
  | { t: "INTRO_ELAPSED" }
  | { t: "SUBMITTED"; score: number; review?: AnswerReview }
  | { t: "MATCH_RESULT"; yourScore: number; opponentScore: number; outcome: Outcome; ending: Ending | null; standings: Standing[] | null; series: LiveSeries | null; self?: ReviewSelf }
  | { t: "MATCH_RESTART"; game?: Game; level: Difficulty | null; levelPick: LevelPick | null; random: boolean; series: LiveSeries | null; message?: string; introUntil: number; players?: PlayerInfo[] }
  | { t: "FRIEND_CREATE" }
  | { t: "FRIEND_JOIN" }
  | { t: "FRIEND_LOBBY"; lobby: LobbySnapshot }
  | { t: "FRIEND_CANCELLED"; message: string }
  | { t: "FRIEND_ERROR"; message: string }
  | { t: "FRIEND_JOIN_ERROR"; message: string }
  | { t: "FRIEND_JOIN_RESET" }
  | { t: "OPP_PROGRESS"; id?: string | null; username?: string; round: number; total: number }
  | { t: "RENAMED"; id: string; username: string }
  | { t: "OPP_FINISHED"; id?: string | null; username?: string }
  | { t: "OPP_DISCONNECTED"; id?: string | null; username?: string }
  | { t: "OPP_RECONNECTED"; id?: string | null; username?: string }
  | { t: "OPP_LEFT"; message: string; forfeit: boolean }
  | { t: "ROOM_LEFT"; message: string }
  | { t: "MATCH_STOPPED"; message: string }
  | { t: "MEMBER_JOINED"; player: PlayerInfo; message: string }
  | { t: "MEMBER_LEFT"; id?: string | null; username?: string; message: string }
  | { t: "PROPOSAL"; proposal: Proposal }
  | { t: "PROPOSAL_PROGRESS"; username?: string }
  | { t: "PROPOSAL_DECLINED"; username?: string }
  | { t: "PROPOSAL_CANCELLED" }
  | { t: "PROPOSAL_WITHDRAWN" }
  | { t: "PROPOSAL_TIMEOUT" }
  | { t: "RESUME"; snapshot: ResumeSnapshot; introUntil: number; outcome?: Outcome }
  | { t: "NOTICE"; notice: Notice }
  | { t: "MATCH_ERROR"; message: string }
  | { t: "CLEAR_NOTICE" }
  | { t: "RESET" };

interface ResumeSnapshot {
  code: number;
  game: Game;
  phase: "lobby" | "intro" | "playing" | "waiting" | "results";
  roomType: RoomType;
  roomSize: number;
  role: "host" | "guest";
  opponents: (PlayerInfo & { online?: boolean; finished?: boolean })[];
  gameData: GameData[] | null;
  yourScore: number | null;
  opponentScore: number | null;
  standings: Standing[] | null;
  lobby: LobbySnapshot | null;
  proposal: Proposal | null;
  /** Not sent by a relay from before levels and series. */
  level?: Difficulty | null;
  levelPick?: LevelPick | null;
  random?: boolean;
  series?: LiveSeries | null;
  seriesMax?: number | null;
}

/** A match is on screen: what the relay still sends about one that was just left is not for this page any more. */
const inMatch = (s: MpState) => s.phase !== "idle" && s.phase !== "searching" && s.phase !== "lobby";

const firstOppName = (s: MpState) => s.opponents[0]?.username || "Opponent";

/** Fresh presence map for a set of opponents (everyone online, nobody done). */
function freshStatus(opponents: PlayerInfo[]): Record<string, OppStatus> {
  return Object.fromEntries(
    opponents.map((o) => [playerKey(o), { online: true, done: false, progress: null }])
  );
}

const allDone = (status: Record<string, OppStatus>): Record<string, OppStatus> =>
  Object.fromEntries(Object.entries(status).map(([key, s]) => [key, { ...s, online: true, done: true }]));

function patchStatus(
  state: MpState, who: { id?: string | null; username?: string }, patch: Partial<OppStatus>
): Record<string, OppStatus> {
  // Older servers may omit the id — fall back to name, then the single opponent.
  const key = who.id || who.username || playerKey(state.opponents[0]);
  if (key === "?") return state.oppStatus;
  const prev = state.oppStatus[key] || { online: true, done: false, progress: null };
  return { ...state.oppStatus, [key]: { ...prev, ...patch } };
}

/** From the second game of a series on, the standings are the way in: they stay up until the round is there, with no
 *  players' cards in between (Stefan, 2026-12-31). The phase is "intro" for that moment. */
// eslint-disable-next-line react-refresh/only-export-components
export const followsStandings = (series?: { at: number; done: boolean } | null): boolean => Boolean(series && !series.done && series.at > 0);

/** Whether the players of a round that starts now know what it is. Only a random game and the first of a series are
 *  news; a request, the room, the standings, a message or the choice of its level named any other. */
const gameKnown = (state: MpState, a: Extract<Action, { t: "MATCH_RESTART" }>): boolean =>
  Boolean(a.levelPick) || (a.series ? followsStandings(a.series) : Boolean(a.message) || !a.random || a.game?.id === state.game?.id);

/** The intro of a round: a game nobody knows rolls in after the players, and its line runs out after that. */
const introOf = (known: boolean, until: number) => (known
  ? { gameShown: true, introUntil: until, reelAt: null }
  : { gameShown: false, introUntil: until + GAME_REEL_MS, reelAt: until - VS_INTRO_MS + PLAYERS_FIRST_MS });

/** The round is on screen; the last one's answers, open until now on the standings, are gone (MP-16). */
const PLAY = { phase: "playing", gameShown: true, review: null } as const;

function reducer(state: MpState, a: Action): MpState {
  switch (a.t) {
    case "FIND":
      return { ...initial, phase: "searching", game: a.game, any: a.game === null, level: a.level ?? null, random: a.random === true, gameShown: a.game !== null && !a.random };
    case "SEARCHING": {
      const queueInfo = a.inQueue != null && a.position != null ? { inQueue: a.inQueue, position: a.position } : state.queueInfo;
      if (state.phase === "searching" && queueInfo === state.queueInfo) return state;
      return { ...state, phase: "searching", queueInfo };
    }
    case "NO_OPPONENT":
      return { ...initial, notice: { kind: "warn", text: "No opponent found. Please try again." } };
    case "MATCH_FOUND":
      return {
        ...initial, phase: "intro", code: a.code, role: a.role, opponents: a.opponents,
        oppStatus: freshStatus(a.opponents), game: a.game, level: a.level, random: a.random, series: a.series, roomType: a.roomType,
        roomSize: a.roomSize,
        // The very game this player searched for, or was asked to play: nothing to reveal.
        ...introOf(!a.series && (a.named || (state.phase === "searching" && state.gameShown && state.game?.id === a.game.id)), a.introUntil),
      };
    case "LEVEL":
      return { ...state, level: a.level };
    case "ROUND_DATA": {
      const play = state.phase === "intro" && state.introElapsed;
      return { ...state, gameData: a.gameData, seriesMax: a.seriesMax ?? null, game: a.game ?? state.game, levelPick: null, error: null, ...(play ? PLAY : null) };
    }
    case "TURN_STATE": {
      if (!inMatch(state)) return state;
      // Turn games never get a roundData (relay sends turnState instead), so
      // the first turnState is their "round is ready" signal — mirror ROUND_DATA.
      const play = state.phase === "intro" && state.introElapsed && a.state != null;
      return { ...state, turnState: a.state, turnPick: null, levelPick: null, ...(play ? PLAY : null) };
    }
    case "TURN_PICK":
      return { ...state, turnPick: a.cell };
    case "TURN_MISS":
      return { ...state, turnMiss: { cell: a.cell, n: (state.turnMiss?.n ?? 0) + 1 } };
    case "ROUND_ERROR":
      // The round failed to load. The phase stays "intro" (MP-5): the intro reads `error` and swaps its
      // line to the message plus the phase's exit control, so the player is never stuck on the VS card.
      // The relay also resets the room (friend room -> lobby, 1v1 ended). A late error after we left
      // the intro (lobby, idle) is stale.
      if (state.phase !== "intro") return state;
      return { ...state, error: a.message };
    case "GAME_SHOWN":
      return { ...state, gameShown: true };
    case "INTRO_ELAPSED":
      if (state.phase !== "intro") return state;
      return state.gameData || state.turnState ? { ...state, ...PLAY } : { ...state, introElapsed: true, gameShown: true };
    case "SUBMITTED":
      // Only a live game can move to waiting — a stale onGameEnd (e.g. a
      // renderer's delayed end firing after leave/opponent-left) is ignored.
      if (state.phase !== "playing") return state;
      return {
        ...state, yourScore: a.score, review: a.review ?? null,
        ...(state.hold ? { hold: { ...state.hold, submitted: true } } : { phase: "waiting" as const }),
      };
    case "HOLD":
      if (state.phase !== "playing") return state;
      // A turn game is over for everyone at the same moment.
      return { ...state, hold: { stoppedAt: a.stoppedAt, submitted: false }, oppStatus: state.turnState ? allDone(state.oppStatus) : state.oppStatus };
    case "HOLD_OVER":
      return state.hold ? { ...state, hold: null, phase: state.hold.submitted ? "waiting" : state.phase } : state;
    case "ALL_FINISHED":
      return { ...state, oppStatus: allDone(state.oppStatus) };
    case "MATCH_RESULT":
      // A result sent as this player left: the match is no longer on screen.
      if (!inMatch(state)) return state;
      return {
        ...state, phase: "results", hold: null, yourScore: a.yourScore, opponentScore: a.opponentScore, outcome: a.outcome, ending: a.ending, standings: a.standings, series: a.series,
        // A turn game's relay settles without a submit (Tic-Tac-Toe after its TTT_END_HOLD_MS board hold,
        // Imposter at once), so the result can land before the renderer's delayed end call (which carries
        // the review) fires: build that round's review from the final state.
        review: state.review ?? (a.self ? turnReview(state.game?.id, state.turnState, a.self, state.opponents) : null),
      };
    case "MATCH_RESTART":
      return {
        ...state, opponents: withPoints(state.opponents, a.players), phase: "intro", hold: null, introElapsed: false, ...introOf(gameKnown(state, a), a.introUntil), gameData: null, turnState: null,
        game: a.game ?? state.game, level: a.level, levelPick: a.levelPick, random: a.random,
        // The standings that stay up keep their run-out line.
        series: a.series && followsStandings(a.series) ? { ...a.series, nextAt: state.series?.nextAt ?? 0 } : a.series,
        yourScore: null, review: followsStandings(a.series) ? state.review : null, opponentScore: null, outcome: null, ending: null, standings: null, proposal: null,
        // A guest whose round the host switched mid-play is told why the game changed under them.
        notice: a.message ? { kind: "info", text: a.message } : state.notice?.kind === "points" ? null : state.notice,
        ended: null, oppStatus: freshStatus(state.opponents), error: null,
      };
    case "FRIEND_CREATE":
      return { ...state, friendPending: "create", friendJoinError: null, notice: null };
    case "FRIEND_JOIN":
      return { ...state, friendPending: "join", friendJoinError: null, notice: null };
    case "FRIEND_LOBBY": {
      // Covers created / joined / lobby-changed — the snapshot is authoritative.
      // Screens derive "am I the host?" by comparing hostUid to their own user.
      const l = a.lobby;
      return {
        ...initial, phase: "lobby", code: l.code, game: l.game,
        roomType: "friend", roomSize: l.members.length,
        lobby: { code: l.code, game: l.game, capacity: l.capacity, min: l.min, max: l.max, hostUid: l.hostUid, members: l.members, next: l.next },
        // An error (a refused start, a game too big for the room) is about the lobby as it was.
        notice: state.stopped ? { kind: "info", text: state.stopped }
          : state.notice?.kind === "points" || state.notice?.kind === "error" ? null : state.notice,
      };
    }
    case "FRIEND_CANCELLED":
      return { ...initial, notice: { kind: "warn", text: a.message } };
    case "MATCH_STOPPED":
      // The host ended the match (or too few players remain): a FRIEND_LOBBY follows and shows this as its notice.
      // Shown here too, it would open under the match screen for the moment that is left of it (MP-18).
      return { ...state, stopped: a.message };
    case "MEMBER_JOINED": {
      // Someone came in while the result is up: they play from the next game on.
      const opponents = [...state.opponents.filter((o) => playerKey(o) !== playerKey(a.player)), a.player];
      return {
        ...state, opponents, roomSize: opponents.length + 1, notice: { kind: "info", text: a.message },
        oppStatus: { ...state.oppStatus, [playerKey(a.player)]: { online: true, done: false, progress: null } },
      };
    }
    case "MEMBER_LEFT": {
      // A guest left mid-round; the rest of us keep playing.
      const key = a.id || a.username;
      const opponents = state.opponents.filter((o) => playerKey(o) !== key);
      const oppStatus = { ...state.oppStatus };
      if (key) delete oppStatus[key];
      const roomSize = opponents.length < state.opponents.length ? Math.max(2, state.roomSize - 1) : state.roomSize;
      return { ...state, opponents, oppStatus, roomSize, notice: { kind: "warn", text: a.message } };
    }
    case "FRIEND_ERROR":
      return { ...state, friendPending: null, notice: { kind: "error", text: a.message } };
    case "FRIEND_JOIN_ERROR":
      return { ...state, friendPending: null, friendJoinError: a.message };
    case "FRIEND_JOIN_RESET":
      return state.friendJoinError ? { ...state, friendJoinError: null } : state;
    case "OPP_PROGRESS":
      return { ...state, oppStatus: patchStatus(state, a, { progress: { round: a.round, total: a.total } }) };
    case "RENAMED": {
      // A guest took another name between two games (an opponent, or this player in the standings).
      const named = <T extends PlayerInfo>(p: T): T => (p.id === a.id ? { ...p, username: a.username } : p);
      const theirs = state.proposal?.role === "theirs" && state.opponents.some((o) => o.id === a.id);
      return {
        ...state, opponents: state.opponents.map(named), standings: state.standings?.map(named) ?? null,
        proposal: theirs && state.proposal ? { ...state.proposal, fromName: a.username } : state.proposal,
      };
    }
    case "OPP_FINISHED":
      return { ...state, oppStatus: patchStatus(state, a, { done: true }) };
    case "OPP_DISCONNECTED": {
      const name = a.username || firstOppName(state);
      return {
        ...state,
        oppStatus: patchStatus(state, a, { online: false }),
        notice: { kind: "warn", text: `${name} disconnected. Trying to reconnect...` },
      };
    }
    case "OPP_RECONNECTED": {
      const name = a.username || firstOppName(state);
      return {
        ...state,
        oppStatus: patchStatus(state, a, { online: true }),
        notice: { kind: "info", text: `${name} reconnected.` },
      };
    }
    case "OPP_LEFT":
      // A game that is over keeps its result on screen (a 1v1, or a finished series): only the ways to go on change.
      if (state.phase === "results" && state.roomType !== "friend" && (!state.series || state.series.done)) {
        if (state.ended) return state;
        return {
          ...state, proposal: null, ended: { reason: "left", message: a.message },
          // A duel won because they left says so on the result.
          notice: a.forfeit ? state.notice : { kind: "info", text: `${firstOppName(state)} left.` },
        };
      }
      return { ...state, phase: "ended", hold: null, proposal: null, ended: { reason: "left", message: a.message } };
    case "ROOM_LEFT":
      // The relay removed us while we were away: a lobby closes like a cancelled room, a match
      // ends like an opponent leaving. Nothing to end when we aren't in a room.
      if (state.phase === "idle" || state.phase === "searching") return state;
      if (state.phase === "lobby") return { ...initial, notice: { kind: "warn", text: a.message } };
      if (state.phase === "results" && state.ended) return state; // the result of a match the opponent already left
      return { ...state, phase: "ended", hold: null, proposal: null, ended: { reason: "left", message: a.message } };
    case "PROPOSAL":
      return { ...state, proposal: a.proposal };
    case "PROPOSAL_PROGRESS":
      return { ...state, notice: { kind: "info", text: `${a.username || "A player"} is in.` } };
    case "PROPOSAL_DECLINED":
      return { ...state, proposal: null, notice: { kind: "warn", text: `${a.username || firstOppName(state)} declined.` } };
    case "PROPOSAL_CANCELLED":
      return { ...state, proposal: null, notice: { kind: "info", text: "The request was withdrawn." } };
    case "PROPOSAL_WITHDRAWN":
      // We cancelled our own request: the relay only tells the others, so clear it here.
      return { ...state, proposal: null };
    case "PROPOSAL_TIMEOUT":
      return { ...state, proposal: null, notice: { kind: "warn", text: "No response in time." } };
    case "NOTICE":
      // A round's points landing after the room went back to the lobby must not replace the
      // lobby's own notice ("The host ended the match."); the points still reach the profile.
      if (a.notice.kind === "points" && state.phase === "lobby") return state;
      return { ...state, notice: a.notice };
    case "MATCH_ERROR":
      // Refused before a room existed (not signed in, already in a match, game not available):
      // drop back to idle so the player can try again, and say why.
      return state.phase === "searching"
        ? { ...initial, notice: { kind: "error", text: a.message } }
        : { ...state, notice: { kind: "error", text: a.message } };
    case "CLEAR_NOTICE":
      return { ...state, notice: null };
    case "RESUME": {
      const s = a.snapshot;
      const phase: Phase = s.phase;
      if (phase === "lobby" && s.lobby) {
        return {
          ...initial, phase: "lobby", code: s.code, game: s.game, roomType: "friend",
          roomSize: s.lobby.members.length, role: s.role, lobby: s.lobby,
        };
      }
      // The standings know who won on time; without them, the scores do.
      const outcome: Outcome | null = phase !== "results" ? null : a.outcome
        ?? (s.yourScore != null && s.opponentScore != null
          ? (s.yourScore > s.opponentScore ? "win" : s.yourScore < s.opponentScore ? "loss" : "tie")
          : null);
      const anyOffline = s.opponents.some((o) => o.online === false);
      return {
        ...initial, phase, code: s.code, game: s.game, level: s.level ?? null, levelPick: s.levelPick ?? null, random: s.random === true, series: s.series && phase === "intro" && followsStandings(s.series) ? { ...s.series, nextAt: 0 } : s.series ?? null, roomType: s.roomType ?? "match",
        roomSize: s.roomSize ?? 2, role: s.role,
        opponents: s.opponents.map((o) => ({
          id: o.id, masked: o.masked, guest: o.guest, username: o.username, profile_photo: o.profile_photo, rank: o.rank, points: o.points,
        })),
        oppStatus: Object.fromEntries(s.opponents.map((o) => [
          playerKey(o),
          { online: o.online !== false, done: !!o.finished, progress: null },
        ])),
        // A reconnect into the same room keeps the round already on screen: a new gameData
        // object would make the game renderers restart it from the first question.
        gameData: state.code === s.code && state.gameData ? state.gameData : s.gameData, introElapsed: false, introUntil: a.introUntil, gameShown: true,
        // The answer review lives only on this client: keep it across a reconnect into the same finished round.
        review: state.code === s.code && (phase === "waiting" || phase === "results") ? state.review : null,
        yourScore: s.yourScore, seriesMax: s.seriesMax ?? null, opponentScore: s.opponentScore,
        standings: s.standings ?? null, outcome,
        proposal: s.proposal ? { ...s.proposal } : null,
        notice: anyOffline ? { kind: "warn", text: "A player disconnected. Trying to reconnect..." } : null,
      };
    }
    case "RESET":
      return initial;
    default:
      return state;
  }
}

/** The relay echoes games back to every player in a room. Use this app's own definition of the
 *  game with that id (it carries the real urlPath, points and functions), never the received
 *  object: another player could have forged its urlPath to send us to a different site. */
const localGame = (g?: { id?: string } | null): Game | null => games.find((x) => x.id === g?.id) ?? null;
/** The same opponents with their totals as they are now (a relay from before it sends none: they stay). */
const withPoints = (opponents: PlayerInfo[], fresh?: PlayerInfo[]) =>
  fresh ? opponents.map((o) => ({ ...o, points: fresh.find((f) => playerKey(f) === playerKey(o))?.points ?? o.points })) : opponents;
/** The relay sends a player's photo_version, not the image: every screen reads profile_photo, so fill it here. */
const photo = <T extends PlayerInfo>(p: T): T => withPhoto(p, friendPhotoUrl);
const withLocalGame = (l: LobbySnapshot): LobbySnapshot => ({ ...l, game: localGame(l.game) as Game, members: l.members.map(photo) });

/** nextInMs, measured on the relay, as a moment on this device's clock. */
const liveSeries = (v?: SeriesView | null): LiveSeries | null =>
  v ? { ...v, nextAt: v.nextInMs == null ? null : Date.now() + v.nextInMs } : null;

type WirePick = { mine: boolean; inMs: number };
const livePick = (v?: WirePick | null): LevelPick | null => (v ? { mine: v.mine, until: Date.now() + v.inMs } : null);
/** When an intro that starts now ends. The seconds to pick a level run inside it, so the round comes after those. */
const introEnd = (pick: LevelPick | null): number => Math.max(Date.now() + VS_INTRO_MS, pick?.until ?? 0);

/** Strip non-serializable fields (functions) before sending a game over the socket. */
function serializeGame(g: Game) {
  return {
    id: g.id, name: g.name, tag: g.tag, urlPath: g.urlPath,
    pointsPerCorrect: g.pointsPerCorrect, maxPoints: g.maxPoints, backgroundImage: g.backgroundImage,
  };
}

/** "You" in a room or match: the signed-in account, or the guest as the relay knows them. */
export type OnlineSelf = PlayerInfo & { id: string; username: string };

interface MultiplayerContextValue {
  mp: MpState;
  self: OnlineSelf | null;
  /** The match's game while its page is still being opened from another one (MatchVeil), else null. */
  movingTo: Game | null;
  /** The name a visitor without an account types ("" = they play under `fallback`); null when signed in. */
  guest: { name: string; fallback: string } | null;
  /** Keep a typed name; in a lobby or on a result everyone in the room sees it at once. Resolves to why it was refused, or null. */
  setGuestName: (name: string) => Promise<string | null>;
  /** Why the game server refused the guest's name when they went online (shown at the name), or null. */
  guestNameProblem: string | null;
  /** The game server takes no guests (an older one, or guest play is switched off): offer to log in instead. */
  guestRefused: boolean;
  /** `level`: the match is played on it (games with levels); left out, a random one. */
  findMatch: (game: Game, level?: Difficulty) => void;
  /** 1v1 against anyone, in whatever game: a random one, on a random level where it has levels. */
  findAnyMatch: () => void;
  /** A series against anyone who wants one as long. */
  findSeries: (want: SeriesWant) => void;
  /** Challenges between friends, as they stand. */
  challenges: Challenges;
  sendChallenge: (to: { id: string; username: string }, what: ChallengeWhat) => void;
  cancelChallenge: () => void;
  answerChallenge: (id: string, accept: boolean) => void;
  clearChallengeNote: () => void;
  /** Which friends are on the site, and which of those are in a match; null when the game server can't say. */
  friendsOnline: () => Promise<{ online: string[]; busy: string[] } | null>;
  /** The game server knows levels, random games and series (one from before them does not). */
  canSeries: boolean;
  /** Just reloaded with a room or match still open, and it is not back yet. */
  resuming: boolean;
  cancelFind: () => void;
  /** The game server's private rooms can play a random game or a series, and take friends between two games. */
  canRoom: boolean;
  /** The game server passes on the square a Tic-Tac-Toe player is on (relay feature "duelMoves"). */
  duelMoves: boolean;
  /** A room for `game` (on `level`), or for a random game, with a seat for everyone the game allows. */
  createFriendRoom: (game?: Game, level?: Difficulty) => void;
  joinFriendRoom: (code: string) => void;
  /** Host (lobby): what the room plays; `plan` for a random game, a series or the game's level. */
  changeFriendGame: (game: Game, plan?: RoomPlan) => void;
  /** Host (lobby): start the match for everyone seated. */
  startRoom: () => void;
  /** Host (in a match): end it and return the room to its lobby. */
  stopMatch: () => void;
  /** Host (mid-match or results): play again, or switch to `game` or `plan`, for everyone at once. */
  restartRoom: (game?: Game, plan?: RoomPlan) => void;
  resetFriendJoinError: () => void;
  /** review: the round's answer snapshot (the renderer's onGameEnd opts), kept client-side for See answers. */
  submitScore: (score: number, startedAt: number, review?: AnswerReview) => void;
  /** The last answer stands on the board (BoardHoldContext): the clock stops and its reading time starts. */
  holdBoard: (ms?: number, readOn?: boolean) => void;
  /** Turn-engine games: send a player action to the authoritative server. */
  sendTurnAction: (action: unknown) => void;
  proposeAgain: () => void;
  proposeSwitch: (game: Game) => void;
  proposeRandom: () => void;
  /** While levelPick is mine: the level of the round about to start. */
  setLevel: (level: Difficulty) => void;
  proposeSeries: (games: SeriesLength, level: SeriesLevel) => void;
  respondProposal: (accept: boolean) => void;
  cancelProposal: () => void;
  leaveMatch: () => void;
  reportProgress: (round: number, total: number) => void;
  clearNotice: () => void;
  /** What you are to each player in the room, by id; absent while unknown and for whoever can't be a friend. */
  friendLinks: Record<string, FriendLink>;
  addFriend: (player: PlayerInfo) => void;
}

/** What this version can show, told to the relay: it never sends a series to a page that can't. */
const CAPS = ["series", "challenge"];
/** How close together a refused invite and the resumed room must be to belong together. */
const INVITE_CLASH_MS = 4000;

/** For a relay without random games: we draw one, not one of the hard single puzzles. */
const HARD_PUZZLES = new Set(["wordle", "career-path", "who-are-ya", "contexto"]);
function drawGame(): Game {
  const pool = visibleGames.filter((g) => !NOT_ONLINE.has(g.id) && !HARD_PUZZLES.has(g.id));
  return pool[Math.floor(Math.random() * pool.length)];
}

const UNREACHABLE = "Can't reach the game server. Please try again.";
const OLD_SERVER = "The game server is being updated. Please try again in a few minutes.";

const Ctx = createContext<MultiplayerContextValue | null>(null);

export function MultiplayerProvider({ children }: { children: ReactNode }) {
  const [mp, dispatch] = useReducer(reducer, initial);
  const { user } = useSelector((state: RootState) => state.user);
  const isGuest = useAuthStatus() === "guest";
  const [guest, setGuest] = useState<{ name: string; fallback: string } | null>(null);
  const [guestSelf, setGuestSelf] = useState<OnlineSelf | null>(null);
  const [guestRefused, setGuestRefused] = useState(false);
  const [guestNameProblem, setGuestNameProblem] = useState<string | null>(null);
  // What the game server can do (relayInfo, sent on every connect; one from before random games sends nothing).
  const [features, setFeatures] = useState<string[]>([]);
  const featuresRef = useRef(features);
  const self = useMemo<OnlineSelf | null>(() => user ?? guestSelf, [user, guestSelf]);
  const reduxDispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const pathname = usePathname();

  // Keep the latest values reachable from socket handlers without re-binding them.
  const codeRef = useRef<number | null>(null);
  const userRef = useRef(user);
  codeRef.current = mp.code;
  // The match this page last closed, told to the relay with the next identify: a "leave" can be lost with the
  // connection, and the seat kept for a return would put the player straight back into that match.
  const closedRef = useRef<number | null>(null);
  userRef.current = user;
  const isGuestRef = useRef(isGuest);
  isGuestRef.current = isGuest;
  const selfRef = useRef(self);
  selfRef.current = self;
  // The room code last asked for, and one that was just refused (see the invite effect below).
  const wantedRoom = useRef<string | null>(null);
  const refusedRoom = useRef<{ code: string; at: number } | null>(null);
  // The UI flips to busy on click and the request goes out once the connection is ready; a cancel /
  // leave in between bumps this, so the stale request is dropped instead of sent.
  const actionSeq = useRef(0);
  // The search request (by actionSeq id) that reached the server, so a reconnect can re-send it.
  const searchSent = useRef(0);
  const searchLevel = useRef<Difficulty | undefined>(undefined);
  const mpRef = useRef(mp);
  mpRef.current = mp;
  // ---- A pause before what comes next: the finished board is read, and later the last opponent's "Finished" is seen. What
  //      the relay says meanwhile waits in `queue`. ----
  const holdRef = useRef<{ timer: number; queue: (() => void)[]; result: boolean } | null>(null);
  /** When this round's board was finished (one hold a round: a score that comes in after it goes straight on), else 0. */
  const heldAtRef = useRef(0);
  useEffect(() => { if (mp.phase !== "playing") heldAtRef.current = 0; }, [mp.phase]);
  /** The pause is over (its time, or something that wins over it): what waited happens now, in its order. */
  const releaseHold = useCallback(() => {
    const hold = holdRef.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    if (mpRef.current.phase === "playing" || mpRef.current.phase === "waiting") { // else the match was left (logged out, banned) meanwhile
      dispatch({ t: "HOLD_OVER" });
      hold.queue.forEach((run) => run());
    }
    holdRef.current = null;
  }, []);
  const pause = useCallback((ms: number) => {
    holdRef.current = { timer: window.setTimeout(releaseHold, ms), queue: [], result: false };
  }, [releaseHold]);
  const holdBoard = useCallback((ms = BOARD_HOLD_MS, readOn = false) => {
    if (readOn) {
      const hold = holdRef.current;
      if (!hold || !mpRef.current.hold || mpRef.current.series) return;
      window.clearTimeout(hold.timer);
      hold.timer = window.setTimeout(releaseHold, ms);
      return;
    }
    if (heldAtRef.current || mpRef.current.phase !== "playing") return;
    heldAtRef.current = Date.now();
    pause(ms);
    dispatch({ t: "HOLD", stoppedAt: heldAtRef.current });
  }, [pause, releaseHold]);
  /** Every score is in. On the waiting screen whoever was still playing is seen to finish first. */
  const resultIn = useCallback((players: PlayerInfo[]) => {
    const { phase, oppStatus } = mpRef.current;
    if (!holdRef.current && phase === "waiting" && players.some((p) => oppStatus[playerKey(p)]?.done === false)) pause(FINISHED_SHOWN_MS);
    if (!holdRef.current) return;
    holdRef.current.result = true;
    dispatch({ t: "ALL_FINISHED" });
  }, [pause]);
  useEffect(() => () => window.clearTimeout(holdRef.current?.timer), []);
  // Smallest device-minus-relay clock offset seen in this match (rebaseTurnClock). Reset by matchFound, which
  // starts every match, 1v1 or friend room. A rematch (matchRestart) or a resume keeps it: same two clocks, and
  // an earlier, faster sample is what corrects a state delivered late. A reload starts empty.
  const clockOffsetRef = useRef<number | null>(null);
  // Tic-Tac-Toe: whose turn the last state gave.
  const lastTurnUid = useRef<string | null>(null);

  // ---- Identity: (re)announce ourselves on every connect so the server can
  //      resume an in-flight match. The relay trusts only the access token: it
  //      asks Django's /api/me/ who we are (multiplayer_server/src/identity.js),
  //      so an expired token is refreshed first. ----
  const [challenges, setChallenges] = useState<Challenges>(NO_CHALLENGES);
  const challengesRef = useRef(challenges);
  challengesRef.current = challenges;
  // The challenge has gone out to the game server / was taken back before it answered.
  const challengeOut = useRef(false);
  const tookBack = useRef(false);
  const searchSeries = useRef<SeriesWant | null>(null);
  // The connection on which this page last asked for the seat.
  const seatedOn = useRef<string | undefined>(undefined);

  const roomOnScreen = () => {
    const s = mpRef.current;
    return s.code != null && s.phase !== "idle" && s.phase !== "searching" && s.phase !== "ended" && !s.ended ? s.code : undefined;
  };

  // A guest: the relay answers `identified` (or identifyError), and only then is there a player to act for.
  // Calls for a name that is already known on this connection, or on its way, share that one answer.
  const guestKnown = useRef<{ socketId?: string; name: string } | null>(null);
  /** The guest's total as the relay last heard it on this connection: their opponent's card shows it. */
  const guestTold = useRef(0);
  const tellGuestPoints = useCallback(() => {
    const points = readGuestPoints();
    if (guestKnown.current?.socketId !== socket.id || guestTold.current === points || !featuresRef.current.includes("guestPoints")) return;
    guestTold.current = points;
    socket.emit("guestPoints", { points });
  }, []);
  const guestAsking = useRef<{ name: string; answer: Promise<string | null> } | null>(null);
  const identifyGuest = useCallback((): Promise<string | null> => {
    const g = readGuest();
    const name = guestDisplayName(g);
    if (!isGuestName(name)) return Promise.resolve(GUEST_NAME_RULES);
    if (guestKnown.current?.socketId === socket.id && guestKnown.current?.name === name) {
      tellGuestPoints(); // a solo game may have been played since
      return Promise.resolve(null);
    }
    if (guestAsking.current?.name === name) return guestAsking.current.answer;
    storeGuest();
    const answer = new Promise<string | null>((resolve) => {
      const finish = (problem: string | null) => {
        window.clearTimeout(timer);
        socket.off("identified", onIdentified);
        socket.off("identifyError", onRefused);
        socket.off("disconnect", onLost);
        if (guestAsking.current?.name === name) guestAsking.current = null;
        resolve(problem);
      };
      const onIdentified = (d: { username?: string; nameError?: string } = {}) => {
        if (!d.nameError) guestKnown.current = { socketId: socket.id, name };
        // In a room the guest's own seat shows it (setGuestName's answer).
        if (["idle", "searching"].includes(mpRef.current.phase)) setGuestNameProblem(d.nameError ?? null);
        finish(d.nameError ?? null);
      };
      const onRefused = (d: { message?: string } = {}) => finish(d.message || "Log in to play online.");
      const onLost = () => finish(UNREACHABLE);
      const timer = window.setTimeout(onLost, 7000);
      socket.on("identified", onIdentified);
      socket.on("identifyError", onRefused);
      socket.on("disconnect", onLost);
      const points = readGuestPoints();
      guestTold.current = points;
      socket.emit("identify", { guest: { key: g.key, name, points }, code: roomOnScreen(), left: closedRef.current, caps: CAPS });
    });
    guestAsking.current = { name, answer };
    return answer;
  }, [tellGuestPoints]);

  /** Resolves to why this visitor can't act online, or null. (An account is answered later, by identifyError.) */
  const identifyNow = useCallback(async (watch = false): Promise<string | null> => {
    const current = userRef.current;
    if (!current) return isGuestRef.current ? identifyGuest() : null;
    if (!watch) seatedOn.current = socket.id;
    let token = getAccessToken();
    if (!token || isAccessTokenExpired(token)) {
      try {
        token = (await refreshSession()).access;
      } catch {
        // Refresh failed: send what we have; the relay answers identifyError.
        token = getAccessToken();
      }
    }
    // Only the token: the relay never reads a client's user object, and sending it (a profile photo
    // can be a large data URL) pushed the packet past the relay's 16 KB limit, which drops the socket.
    // The room code the screen shows goes along, so a relay that restarted can say the room is gone.
    if (watch) {
      if (seatedOn.current !== socket.id) socket.emit("identify", { token, left: closedRef.current, caps: CAPS, watch: true });
      return null;
    }
    const code = roomOnScreen();
    socket.emit("identify", { token, code: code ?? undefined, left: closedRef.current, caps: CAPS });
    return null;
  }, [identifyGuest]);

  // Read at call time (effects and event listeners), so the rule sees the latest route and phase.
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const isSeatWanted = useCallback((): boolean => seatWanted({
    signedIn: Boolean(userRef.current?.id),
    guest: isGuestRef.current,
    pathname: pathRef.current,
    phase: mpRef.current.phase,
    pending: mpRef.current.friendPending !== null || challengesRef.current.sent !== null,
    resumable: resumeMarkerLeftMs() > 0,
  }), []);
  const isSocketWanted = useCallback((): boolean => Boolean(userRef.current?.id) || isSeatWanted(), [isSeatWanted]);

  // ---- Logging in or out is becoming another player: the room or match belongs to the old one, so it is
  //      left first (this effect runs before the new identity is announced below). ----
  const identity = user?.id ?? (isGuest ? "guest" : null);
  const identityRef = useRef(identity);
  useEffect(() => {
    const before = identityRef.current;
    identityRef.current = identity;
    if (!before || before === identity) return;
    guestKnown.current = null;
    setGuestSelf(null);
    seatedOn.current = undefined;
    setChallenges(NO_CHALLENGES);
    const left = mpRef.current.phase;
    if (left === "idle") return;
    actionSeq.current++;
    socket.emit("leaveMatch", { code: codeRef.current });
    dispatch({ t: "RESET" });
    dispatch({ t: "NOTICE", notice: { kind: "warn", text: `You logged ${user ? "in" : "out"}, so you left the ${left === "lobby" ? "room" : "match"}.` } });
  }, [identity, user]);

  // The browser's guest, once it is known that there is no account (it lives in localStorage: never on the server).
  useEffect(() => {
    if (!isGuest) return setGuest(null);
    const g = readGuest();
    setGuest({ name: g.name, fallback: g.fallback });
  }, [isGuest]);

  useEffect(() => {
    // A page that only listens waits for relayInfo: a game server from before challenges would give it the seat.
    const identify = () => {
      if (isSeatWanted() || (socket.connected && seatedOn.current === socket.id)) void identifyNow();
      else if (socket.connected && userRef.current && featuresRef.current.includes("challenge")) void identifyNow(true);
    };
    // Announce now only on a live connection: an emit on a closed socket is buffered and would go
    // out again next to the `connect` listener's own identify. (A guest is announced when they act.)
    if (socket.connected && userRef.current) identify();
    socket.on("connect", identify);
    return () => { socket.off("connect", identify); };
  }, [user?.id, identifyNow, isSeatWanted]);

  // ---- Resume marker: stamped while a room or match is live (and when the page is hidden or
  //      unloaded), cleared when the player returns to idle. Initial state is idle, so only a
  //      return from a live phase clears it: a reload mid-match keeps it for the reconnect. ----
  // Back from a reload with a room or match still open: until the game server brings it back (or a moment has passed
  // without one), Play online shows a loader, not its start screen with a second Play button.
  const [resuming, setResuming] = useState(false);
  useLayoutEffect(() => {
    if (!resumeMarkerLeftMs()) return;
    setResuming(true);
    const id = window.setTimeout(() => setResuming(false), RESUME_SHOWN_MS);
    return () => window.clearTimeout(id);
  }, []);
  if (resuming && mp.phase !== "idle") setResuming(false);

  const prevPhaseRef = useRef<Phase>(mp.phase);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = mp.phase;
    if (mp.phase === "idle") {
      if (prev !== "idle") clearResumeMarker();
      return;
    }
    stampResumeMarker();
    const onHide = () => { if (document.visibilityState === "hidden") stampResumeMarker(); };
    window.addEventListener("pagehide", stampResumeMarker);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", stampResumeMarker);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [mp.phase]);

  // ---- Connection: held only where it is needed (seatWanted above). ----
  useEffect(() => {
    if (!socketConfigured) return;
    const check = () => {
      if (isSocketWanted()) {
        if (!socket.connected) socket.connect();
        else if (userRef.current && isSeatWanted() && seatedOn.current !== socket.id) void identifyNow();
      } else if (socket.active) {
        socket.disconnect(); // connected, connecting or reconnecting: close it
      }
    };
    check();
    // Look again once the resume marker goes stale, so a room the relay already closed does not
    // keep the socket open on a page that otherwise needs none.
    const left = resumeMarkerLeftMs();
    if (!left) return;
    const timer = window.setTimeout(check, left + 1000);
    return () => window.clearTimeout(timer);
  }, [user?.id, isGuest, pathname, mp.phase, mp.friendPending, challenges.sent, isSocketWanted, isSeatWanted, identifyNow]);

  // A tab the browser froze or throttled while hidden (Memory/Energy Saver, extensions) misses the
  // server's heartbeat and gets dropped. Reconnect as soon as the player is back (tab shown, window
  // focused, network restored), so a click normally finds a live connection instead of waiting on one.
  useEffect(() => {
    if (!socketConfigured || !identity) return;
    let letGo: number | undefined;
    const revive = () => {
      window.clearTimeout(letGo);
      if (document.visibilityState === "hidden") {
        letGo = window.setTimeout(() => { if (!isSeatWanted() && socket.active) socket.disconnect(); }, HIDDEN_LET_GO_MS);
        return;
      }
      if (document.visibilityState === "visible" && !socket.connected && isSocketWanted()) socket.connect();
    };
    document.addEventListener("visibilitychange", revive);
    window.addEventListener("focus", revive);
    window.addEventListener("online", revive);
    return () => {
      window.clearTimeout(letGo);
      document.removeEventListener("visibilitychange", revive);
      window.removeEventListener("focus", revive);
      window.removeEventListener("online", revive);
    };
  }, [identity, isSocketWanted, isSeatWanted]);

  // ---- Back online while searching: the server dropped us from the queue when the connection
  //      went (a frozen background tab, a network blip) but the screen still says "searching", so
  //      join the queue again. Only for a search that had already been sent (not the first connect). ----
  useEffect(() => {
    const requeue = () => {
      const s = mpRef.current;
      if (s.phase !== "searching" || !(s.game || s.any) || searchSent.current !== actionSeq.current) return;
      const game = s.game;
      void identifyNow().then((problem) => {
        if (problem) return dispatch({ t: "MATCH_ERROR", message: problem });
        socket.emit("findMatch", game ? { game: serializeGame(game), level: searchLevel.current } : searchSeries.current ? { series: searchSeries.current } : { any: true });
      });
    };
    socket.on("connect", requeue);
    return () => { socket.off("connect", requeue); };
  }, [identifyNow]);

  // ---- Socket event wiring ----
  useEffect(() => {
    /** Runs now, or once the finished board has been read. */
    const afterHold = (run: () => void) => { if (holdRef.current) holdRef.current.queue.push(run); else run(); };
    /** A stop by the host sends the others to the lobby: after their board. The host asked for it, so there it is at once. */
    const lobby = (d: LobbySnapshot) => {
      if (mpRef.current.role === "host") releaseHold();
      afterHold(() => dispatch({ t: "FRIEND_LOBBY", lobby: withLocalGame(d) }));
    };
    const on = {
      relayInfo: (d: { features?: string[] } = {}) => {
        featuresRef.current = Array.isArray(d.features) ? d.features : [];
        setFeatures(featuresRef.current);
        if (!userRef.current || isSeatWanted() || seatedOn.current === socket.id) return;
        if (featuresRef.current.includes("challenge")) void identifyNow(true);
        else socket.disconnect(); // it knows no challenges: nothing to listen for on this page
      },
      searching: (d: { inQueue?: number; position?: number } = {}) =>
        dispatch({ t: "SEARCHING", inQueue: d?.inQueue, position: d?.position }),
      noOpponent: () => dispatch({ t: "NO_OPPONENT" }),
      matchFound: (d: { code: number; role: "host" | "guest"; opponent: PlayerInfo; opponents?: PlayerInfo[]; game: Game; level?: Difficulty | null; random?: boolean; roomType?: RoomType; roomSize?: number; series?: SeriesView | null; challenge?: boolean }) => {
        // An accepted challenge starts on whatever page the player is; anything still connecting gives way.
        if (d.challenge) actionSeq.current++;
        // The search was cancelled while this was on its way: give the seat back.
        else if ((d.roomType ?? "match") === "match" && mpRef.current.phase !== "searching") {
          socket.emit("leaveMatch", { code: d.code });
          return;
        }
        clockOffsetRef.current = null;
        dispatch({
          t: "MATCH_FOUND", code: d.code, role: d.role, game: localGame(d.game) as Game, level: d.level ?? null, random: d.random === true,
          opponents: (d.opponents ?? [d.opponent]).map(photo),
          roomType: d.roomType ?? "match", roomSize: d.roomSize ?? 2, series: liveSeries(d.series), introUntil: introEnd(null),
          named: (d.roomType === "friend" || d.challenge === true) && d.random !== true,
        });
      },
      roundData: (d: { gameData: GameData[]; game?: Game; seriesMax?: number | null }) =>
        dispatch({ t: "ROUND_DATA", gameData: d.gameData, game: localGame(d.game) ?? undefined, seriesMax: d.seriesMax }),
      turnState: (d: { code: number; game?: string; state: unknown }) => {
        const turn = rebaseTurnClock(d?.state ?? null, clockOffsetRef.current);
        clockOffsetRef.current = turn.offset;
        dispatch({ t: "TURN_STATE", state: turn.state });
        // Tic-Tac-Toe: this player's clock ran out. Said once, as the turn goes over (a state sent again says nothing).
        const { turnUid, timedOutUid, winnerUid, draw } = (turn.state ?? {}) as { turnUid?: string; timedOutUid?: string | null; winnerUid?: string | null; draw?: boolean };
        const me = playerKey(selfRef.current);
        if (timedOutUid === me && lastTurnUid.current === me && turnUid !== me && !winnerUid && !draw) {
          dispatch({ t: "NOTICE", notice: { kind: "warn", text: "Time's up. Your turn passed." } });
        }
        lastTurnUid.current = turnUid ?? null;
      },
      turnPick: (d: { code: number; cell: number | null }) => {
        if (d?.code === codeRef.current) dispatch({ t: "TURN_PICK", cell: d.cell ?? null });
      },
      turnMiss: (d: { code: number; cell: number }) => {
        if (d?.code === codeRef.current) dispatch({ t: "TURN_MISS", cell: d.cell });
      },
      roundDataError: (d: { message: string }) => dispatch({ t: "ROUND_ERROR", message: d.message }),
      waitingForOpponent: () => {/* local SUBMITTED already moved us to waiting */},
      // A guest's name was taken, kept or refused (identifyGuest reads the refusal); this is who they are now.
      identified: (d: { id?: string; username?: string } = {}) => {
        if (userRef.current || !d.id || !d.username) return;
        setGuestRefused(false);
        setGuestSelf({ id: d.id, username: d.username, guest: true });
        dispatch({ t: "RENAMED", id: d.id, username: d.username });
      },
      matchResult: (d: { yourScore: number; opponentScore: number; outcome: Outcome; standings?: Standing[]; series?: SeriesView | null; noResult?: boolean; forfeit?: boolean }) => {
        const result: Action = {
          t: "MATCH_RESULT", yourScore: d.yourScore, opponentScore: d.opponentScore, outcome: d.outcome, ending: d.noResult ? "noResult" : d.forfeit ? "forfeit" : null, standings: d.standings?.map(photo) ?? null, series: liveSeries(d.series),
          self: selfRef.current
            ? { uid: playerKey(selfRef.current), name: selfRef.current.username || "You", photo: selfRef.current.profile_photo }
            : undefined,
        };
        resultIn(d.standings ?? mpRef.current.opponents);
        afterHold(() => {
          dispatch(result);
          // A guest's 1v1 counts like their solo games: towards the total a new account starts with.
          if (selfRef.current?.guest && mpRef.current.roomType === "match" && d.yourScore > 0) {
            addGuestPoints(d.yourScore);
            tellGuestPoints();
            dispatch({ t: "NOTICE", notice: { kind: "points", text: `+${d.yourScore} pts added to your guest total` } });
          }
        });
      },
      levelChanged: (d: { level: Difficulty | null }) => dispatch({ t: "LEVEL", level: d.level }),
      matchRestart: (d: { game?: Game; level?: Difficulty | null; levelPick?: WirePick | null; random?: boolean; series?: SeriesView | null; message?: string; opponents?: PlayerInfo[] }) => {
        const levelPick = livePick(d.levelPick);
        releaseHold(); // a new round wins
        dispatch({ t: "MATCH_RESTART", game: localGame(d.game) ?? undefined, level: d.level ?? null, levelPick, random: d.random === true, series: liveSeries(d.series), message: typeof d?.message === "string" ? d.message : undefined, players: d.opponents, introUntil: followsStandings(d.series) ? 0 : introEnd(levelPick) });
      },
      friendRoomCreated: (d: LobbySnapshot) => {
        closedRef.current = null; // entered (again) on purpose
        dispatch({ t: "FRIEND_LOBBY", lobby: withLocalGame(d) });
      },
      friendRoomJoined: (d: LobbySnapshot) => {
        closedRef.current = null; // entered (again) on purpose
        dispatch({ t: "FRIEND_LOBBY", lobby: withLocalGame(d) });
      },
      friendLobbyUpdate: lobby,
      friendRoomCancelled: (d: { message: string }) => {
        releaseHold(); // a closed room wins
        dispatch({ t: "FRIEND_CANCELLED", message: d?.message || "The room was closed." });
      },
      matchStopped: (d: { message?: string } = {}) =>
        afterHold(() => dispatch({ t: "MATCH_STOPPED", message: d?.message || "The match ended." })),
      memberJoined: (d: { player?: PlayerInfo; message?: string } = {}) => {
        if (d.player) dispatch({ t: "MEMBER_JOINED", player: photo(d.player), message: d.message || "A player joined the room." });
      },
      memberLeft: (d: { id?: string | null; username?: string; message?: string } = {}) =>
        dispatch({ t: "MEMBER_LEFT", id: d?.id, username: d?.username, message: d?.message || "A player left the match." }),
      friendError: (d: { message: string }) =>
        dispatch({ t: "FRIEND_ERROR", message: d?.message || "Something went wrong. Please try again." }),
      friendJoinError: (d: { message: string }) => {
        dispatch({ t: "FRIEND_JOIN_ERROR", message: d?.message || "Couldn't join that room." });
        refusedRoom.current = wantedRoom.current ? { code: wantedRoom.current, at: Date.now() } : null;
      },
      opponentProgress: (d: { id?: string | null; username?: string; round: number; total: number }) =>
        dispatch({ t: "OPP_PROGRESS", id: d.id, username: d.username, round: d.round, total: d.total }),
      opponentRenamed: (d: { id?: string; username?: string } = {}) => {
        if (d.id && d.username) dispatch({ t: "RENAMED", id: d.id, username: d.username });
      },
      opponentFinished: (d: { id?: string | null; username?: string } = {}) => dispatch({ t: "OPP_FINISHED", id: d?.id, username: d?.username }),
      opponentDisconnected: (d: { id?: string | null; username?: string } = {}) => dispatch({ t: "OPP_DISCONNECTED", id: d?.id, username: d?.username }),
      opponentReconnected: (d: { id?: string | null; username?: string } = {}) => dispatch({ t: "OPP_RECONNECTED", id: d?.id, username: d?.username }),
      opponentLeft: (d: { message: string; forfeit?: boolean }) => afterHold(() => dispatch({ t: "OPP_LEFT", message: d?.message || "Your opponent left.", forfeit: d?.forfeit === true })),
      roomLeft: (d: { message?: string } = {}) => {
        releaseHold();
        dispatch({ t: "ROOM_LEFT", message: d?.message || "You were away too long and left the room." });
      },
      proposalPending: (d: Omit<Proposal, "role">) => afterHold(() => dispatch({ t: "PROPOSAL", proposal: { ...d, role: "mine" } })),
      proposalReceived: (d: Omit<Proposal, "role">) => afterHold(() => dispatch({ t: "PROPOSAL", proposal: { ...d, role: "theirs" } })),
      proposalProgress: (d: { username?: string } = {}) => afterHold(() => dispatch({ t: "PROPOSAL_PROGRESS", username: d?.username })),
      proposalDeclined: (d: { username?: string } = {}) => afterHold(() => dispatch({ t: "PROPOSAL_DECLINED", username: d?.username })),
      proposalCancelled: () => afterHold(() => dispatch({ t: "PROPOSAL_CANCELLED" })),
      proposalTimeout: () => afterHold(() => dispatch({ t: "PROPOSAL_TIMEOUT" })),
      resumeMatch: (snapshot: Omit<ResumeSnapshot, "levelPick"> & { levelPick?: WirePick | null }) => {
        // Closed here while this was on its way: that match is over.
        if (snapshot.code === closedRef.current && codeRef.current === null) {
          socket.emit("leaveMatch", { code: snapshot.code });
          return;
        }
        const levelPick = livePick(snapshot.levelPick);
        releaseHold();
        dispatch({
          t: "RESUME", introUntil: followsStandings(snapshot.series) ? 0 : introEnd(levelPick),
          outcome: snapshot.standings?.find((row) => row.id != null && row.id === selfRef.current?.id)?.outcome,
          snapshot: {
            ...snapshot, series: liveSeries(snapshot.series), levelPick, game: localGame(snapshot.game) as Game, lobby: snapshot.lobby ? withLocalGame(snapshot.lobby) : snapshot.lobby,
            opponents: snapshot.opponents.map(photo),
            standings: snapshot.standings?.map(photo) ?? null,
          },
        });
      },
      matchError: (d: { message: string }) => dispatch({ t: "MATCH_ERROR", message: d?.message || "Couldn't start online play. Please try again." }),
      // The relay credited this match to the account (Django already saved it); the receipt carries the totals.
      pointsAwarded: (d: AwardReceipt) => {
        if (!d || typeof d.awarded !== "number" || d.awarded <= 0) return;
        // The rank-up line belongs to this match's results: once those are left, only the totals count.
        afterHold(() => {
          reduxDispatch(applyAward(mpRef.current.phase === "results" || holdRef.current?.result ? d : { ...d, rank_up: null, streak_bonus: 0 }));
          dispatch({ t: "NOTICE", notice: { kind: "points", text: `+${d.awarded} pts added to your profile` } });
        });
      },
      // The match paid this account nothing, and why (its opponent was a guest on the same network).
      pointsWithheld: (d: { message?: string } = {}) => {
        const text = d?.message;
        if (text) afterHold(() => dispatch({ t: "NOTICE", notice: { kind: "info", text } }));
      },
      challengeReceived: (d: WireChallenge & { from: PlayerInfo }) => setChallenges((c) => ({
        ...c, received: [...c.received.filter((x) => x.id !== d.id), { ...liveChallenge(d), from: photo(d.from) }],
      })),
      challengeClosed: (d: { id: string }) => setChallenges((c) => ({ ...c, received: c.received.filter((x) => x.id !== d.id) })),
      challengeSent: (d: WireChallenge & { to: { id: string; username: string } }) => {
        if (tookBack.current) { // Cancel was pressed before the game server had it
          tookBack.current = false;
          socket.emit("cancelChallenge", { id: d.id });
          return;
        }
        setChallenges((c) => ({ ...c, sent: { ...liveChallenge(d), to: d.to } }));
      },
      challengeEnded: (d: { id: string; reason: keyof typeof ENDED_TEXT | null; name: string }) => setChallenges((c) => ({
        ...c, sent: c.sent?.id === d.id ? null : c.sent, note: d.reason ? ENDED_TEXT[d.reason](d.name) : c.note,
      })),
      challengeError: (d: { message?: string } = {}) => {
        tookBack.current = false;
        setChallenges((c) => ({
          ...c, sent: c.sent?.id ? c.sent : null, received: c.received.map((x) => ({ ...x, answering: false })), note: d.message || UNREACHABLE,
        }));
      },
      // The game server says again what is open as soon as we are back.
      disconnect: () => setChallenges((c) => (c.sent || c.received.length ? { ...c, sent: null, received: [] } : c)),
      // The relay refused our token. A ban ends the session app-wide (BanNotice); the relay
      // has already dropped the socket. Anything else is a transient notice.
      identifyError: (d: { code?: string; message?: string } = {}) => {
        // A guest: whoever asked shows the message (identifyGuest). A relay from before guest play reads the
        // missing token as "invalid_token".
        if (!userRef.current) {
          if (d?.code === "invalid_token" || d?.code === "guests_off") setGuestRefused(true);
          return;
        }
        if (d?.code === BAN_CODE) {
          dispatch({ t: "RESET" });
          reportBan({
            code: BAN_CODE,
            error: d.message || "This account has been banned.",
            public_id: userRef.current?.id ?? "",
            strikes: 3,
            reason: "",
            banned_at: null,
          });
          return;
        }
        dispatch({ t: "NOTICE", notice: { kind: "warn", text: d?.message || "Sign in again to play online." } });
      },
      // Illegal turn move: transient feedback (warn auto-clears), shown by Notifications.
      turnReject: (d: { message?: string } = {}) => {
        dispatch({ t: "TURN_MISS", cell: null });
        dispatch({ t: "NOTICE", notice: { kind: "warn", text: d?.message || "That move isn't allowed right now." } });
      },
    };
    (Object.entries(on)).forEach(([evt, fn]) => socket.on(evt, fn as (...args: unknown[]) => void));
    return () => { Object.entries(on).forEach(([evt, fn]) => socket.off(evt, fn as (...args: unknown[]) => void)); };
  }, [reduxDispatch, isSeatWanted, identifyNow, releaseHold, resultIn, tellGuestPoints]);

  // ---- A rank up shows on the result that earned it (RankUpLine), never on a later one. ----
  useEffect(() => {
    if (mp.phase !== "results") reduxDispatch(clearRankUp());
  }, [mp.phase, reduxDispatch]);

  // ---- VS intro timer: hold the matchup card briefly, then start once data is in. ----
  useEffect(() => {
    if (mp.phase !== "intro" || mp.introElapsed) return;
    const id = setTimeout(() => dispatch({ t: "INTRO_ELAPSED" }), Math.max(0, mp.introUntil - Date.now()));
    return () => clearTimeout(id);
  }, [mp.phase, mp.introElapsed, mp.introUntil]);

  // ---- A new match: its game comes in under the players a moment after them, and is known once its reel has landed. ----
  useEffect(() => {
    if (mp.phase !== "intro" || mp.gameShown) return;
    const id = setTimeout(() => dispatch({ t: "GAME_SHOWN" }), Math.max(0, (mp.reelAt ?? 0) + REEL_MS - Date.now()));
    return () => clearTimeout(id);
  }, [mp.phase, mp.gameShown, mp.reelAt]);

  // ---- Auto-clear transient info/warn/points notices. ----
  useEffect(() => {
    // Errors wait for a dismiss; everything else is a passing toast ("+N pts" is a quick 1.7 s one).
    if (!mp.notice || mp.notice.kind === "error") return;
    const id = setTimeout(() => dispatch({ t: "CLEAR_NOTICE" }), mp.notice.kind === "points" ? 1700 : 3200);
    return () => clearTimeout(id);
  }, [mp.notice]);

  // Before any online action: someone to act for, and a live connection. A socket the server dropped (or a
  // network blip after which socket.io gave up) is reconnected here rather than failing silently.
  // Callers switch the UI to its busy state FIRST and await this behind it: a click must answer
  // instantly even when the connection needs a second to come back. Returns why it can't go, or null.
  const readyOnline = useCallback(async (): Promise<string | null> => {
    // Neither yet: a stored session is still being restored.
    if (!userRef.current && !isGuestRef.current) return "Still signing you in. Try again.";
    if (!socket.connected && socketConfigured) {
      socket.connect();
      await new Promise<void>((resolve) => {
        const done = () => { window.clearTimeout(timer); socket.off("connect", done); socket.off("connect_error", done); resolve(); };
        const timer = window.setTimeout(done, 6000);
        socket.once("connect", done);
        socket.once("connect_error", done);
      });
    }
    return socket.connected ? null : UNREACHABLE;
  }, []);

  const findMatch = useCallback(async (game: Game, level?: Difficulty) => {
    const id = ++actionSeq.current;
    searchLevel.current = level;
    dispatch({ t: "FIND", game, level }); // instant: the button reads "Cancel" / searching straight away
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (actionSeq.current !== id) return; // cancelled while connecting
    if (problem) return dispatch({ t: "MATCH_ERROR", message: problem });
    socket.emit("findMatch", { game: serializeGame(game), level });
    searchSent.current = id;
  }, [readyOnline, identifyNow]);

  const findAnyMatch = useCallback(async () => {
    const id = ++actionSeq.current;
    searchLevel.current = undefined;
    searchSeries.current = null;
    dispatch({ t: "FIND", game: null });
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (actionSeq.current !== id) return; // cancelled while connecting
    if (problem) return dispatch({ t: "MATCH_ERROR", message: problem });
    if (featuresRef.current.includes("anyGame")) {
      socket.emit("findMatch", { any: true });
    } else {
      const game = drawGame();
      dispatch({ t: "FIND", game, random: true });
      socket.emit("findMatch", { game: serializeGame(game) });
    }
    searchSent.current = id;
  }, [readyOnline, identifyNow]);

  const findSeries = useCallback(async (want: SeriesWant) => {
    const id = ++actionSeq.current;
    searchLevel.current = undefined;
    searchSeries.current = want;
    dispatch({ t: "FIND", game: null });
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (actionSeq.current !== id) return; // cancelled while connecting
    if (problem || !featuresRef.current.includes("challenge")) return dispatch({ t: "MATCH_ERROR", message: problem ?? OLD_SERVER });
    socket.emit("findMatch", { series: want });
    searchSent.current = id;
  }, [readyOnline, identifyNow]);

  const challengeProblem = (note: string) => setChallenges((c) => ({ ...c, sent: null, note }));
  const sendChallenge = useCallback(async (to: { id: string; username: string }, what: ChallengeWhat) => {
    if (challengesRef.current.sent) return;
    challengeOut.current = tookBack.current = false;
    const sent: SentChallenge = { id: null, to, gameName: what.game?.name ?? null, games: what.series?.games ?? null, level: what.series?.level ?? what.level ?? null, until: null };
    challengesRef.current = { ...challengesRef.current, sent, note: null };
    setChallenges(challengesRef.current); // instant: the button answers before the connection does
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (challengesRef.current.sent !== sent) return; // taken back meanwhile
    if (problem || !featuresRef.current.includes("challenge")) return challengeProblem(problem ?? OLD_SERVER);
    challengeOut.current = true;
    socket.emit("challengeFriend", { to: to.id, ...(what.series ? { series: what.series } : what.game ? { game: serializeGame(what.game), level: what.level } : { any: true }) });
  }, [readyOnline, identifyNow]);
  const cancelChallenge = useCallback(() => {
    const id = challengesRef.current.sent?.id;
    if (id) socket.emit("cancelChallenge", { id });
    else tookBack.current = challengeOut.current;
    challengeOut.current = false;
    setChallenges((c) => ({ ...c, sent: null }));
  }, []);
  const answerChallenge = useCallback(async (id: string, accept: boolean) => {
    if (!accept) {
      socket.emit("answerChallenge", { id, accept: false });
      setChallenges((c) => ({ ...c, received: c.received.filter((x) => x.id !== id) }));
      return;
    }
    setChallenges((c) => ({ ...c, note: null, received: c.received.map((x) => (x.id === id ? { ...x, answering: true } : x)) }));
    const problem = (await readyOnline()) ?? (await identifyNow()); // this page takes the seat
    if (problem) return setChallenges((c) => ({ ...c, note: problem, received: c.received.map((x) => ({ ...x, answering: false })) }));
    socket.emit("answerChallenge", { id, accept: true });
  }, [readyOnline, identifyNow]);
  const clearChallengeNote = useCallback(() => setChallenges((c) => ({ ...c, note: null })), []);
  const friendsOnline = useCallback((): Promise<{ online: string[]; busy: string[] } | null> => new Promise((resolve) => {
    if (!socket.connected || !featuresRef.current.includes("challenge")) return resolve(null);
    socket.timeout(6000).emit("friendsOnline", {}, (err: Error | null, d: { online: string[]; busy: string[] } | null) => resolve(err ? null : d));
  }), []);

  const createFriendRoom = useCallback(async (game?: Game, level?: Difficulty) => {
    const first = game ?? pickRandom(ONLINE_GAMES);
    if (!first) return;
    const plan: RoomPlan = { any: !game, series: null, level: level ?? null };
    const id = ++actionSeq.current;
    dispatch({ t: "FRIEND_CREATE" }); // instant "Creating…"
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (actionSeq.current !== id) return; // left the friend flow meanwhile
    if (problem) return dispatch({ t: "FRIEND_ERROR", message: problem });
    socket.emit("createFriendRoom", { game: serializeGame(first), size: MAX_ROOM_SIZE, ...plan, open: true });
  }, [readyOnline, identifyNow]);

  const joinFriendRoom = useCallback(async (code: string) => {
    wantedRoom.current = code;
    refusedRoom.current = null;
    const id = ++actionSeq.current;
    dispatch({ t: "FRIEND_JOIN" }); // instant "Joining…"
    const problem = (await readyOnline()) ?? (await identifyNow());
    if (actionSeq.current !== id) return; // left the friend flow meanwhile
    if (problem) return dispatch({ t: "FRIEND_JOIN_ERROR", message: problem });
    socket.emit("joinFriendRoom", { code });
  }, [readyOnline, identifyNow]);

  // Idle: only kept (also over a reload), the relay checks it when the player goes online. In a lobby it is asked for at once, and a
  // refused name leaves the old one in place.
  const setGuestName = useCallback(async (name: string): Promise<string | null> => {
    const before = readGuest().name;
    const show = () => { const g = readGuest(); setGuest({ name: g.name, fallback: g.fallback }); };
    keepGuestName(name);
    storeGuest();
    setGuestNameProblem(null);
    show();
    // In a room that is between games the others see it at once, so the game server is asked now.
    if (mpRef.current.phase !== "lobby" && mpRef.current.phase !== "results") return null;
    const problem = await identifyGuest();
    if (problem) { keepGuestName(before); storeGuest(); show(); }
    return problem;
  }, [identifyGuest]);

  const changeFriendGame = useCallback((game: Game, plan?: RoomPlan) => {
    socket.emit("changeFriendGame", { code: codeRef.current, game: serializeGame(game), ...plan });
  }, []);
  const startRoom = useCallback(() => socket.emit("startRoomNow", { code: codeRef.current }), []);
  const stopMatch = useCallback(() => socket.emit("stopMatch", { code: codeRef.current }), []);
  const restartRoom = useCallback((game?: Game, plan?: RoomPlan) =>
    socket.emit("restartRoom", { code: codeRef.current, game: game ? serializeGame(game) : undefined, ...plan }), []);

  const resetFriendJoinError = useCallback(() => dispatch({ t: "FRIEND_JOIN_RESET" }), []);
  const cancelFind = useCallback(() => { actionSeq.current++; socket.emit("cancelFind"); dispatch({ t: "RESET" }); }, []);
  const submitScore = useCallback((score: number, startedAt: number, review?: AnswerReview) => {
    if (codeRef.current == null) return; // no live room — stale end-call, drop it
    // The score goes in at once; the screen stays on the board until its hold is over. Its time is the one the clock
    // stopped on.
    holdBoard();
    const elapsedMs = (heldAtRef.current || Date.now()) - startedAt;
    dispatch({ t: "SUBMITTED", score, review });
    socket.emit("submitScore", { code: codeRef.current, score, elapsedMs });
  }, [holdBoard]);
  const sendTurnAction = useCallback((action: unknown) => {
    if (codeRef.current == null) return; // no live room — drop the action
    socket.emit("turnAction", { code: codeRef.current, action });
  }, []);
  const proposeAgain = useCallback(() => socket.emit("proposeAgain", { code: codeRef.current }), []);
  const proposeSwitch = useCallback((game: Game) =>
    socket.emit("proposeSwitch", { code: codeRef.current, game: serializeGame(game) }), []);
  const proposeRandom = useCallback(() => socket.emit("proposeRandom", { code: codeRef.current }), []);
  const setLevel = useCallback((level: Difficulty) => {
    dispatch({ t: "LEVEL", level });
    socket.emit("setLevel", { code: codeRef.current, level });
  }, []);
  const proposeSeries = useCallback((count: SeriesLength, level: SeriesLevel) =>
    socket.emit("proposeSeries", { code: codeRef.current, games: count, level }), []);
  const respondProposal = useCallback((accept: boolean) => {
    socket.emit("respondProposal", { code: codeRef.current, accept });
    // The relay tells only the OTHER side about a decline, so clear our own pending request here.
    if (!accept) dispatch({ t: "PROPOSAL_WITHDRAWN" });
  }, []);
  const cancelProposal = useCallback(() => {
    socket.emit("cancelProposal", { code: codeRef.current });
    dispatch({ t: "PROPOSAL_WITHDRAWN" });
  }, []);
  const reportProgress = useCallback((round: number, total: number) => socket.emit("reportProgress", { code: codeRef.current, round, total }), []);
  // Set while leaving the page asks first (below); the page is free the moment the room is left.
  const unguardRef = useRef<(() => void) | null>(null);
  const leaveMatch = useCallback(() => {
    const resultIsIn = holdRef.current?.result === true;
    releaseHold(); // points that came in meanwhile still count
    unguardRef.current?.();
    actionSeq.current++;
    closedRef.current = codeRef.current;
    const { roomType, phase, game, turnState } = mpRef.current;
    // A guest leaving while the decided board stands: their points count, and the connection may be gone before the result.
    if (selfRef.current?.guest && !resultIsIn && roomType === "match" && phase === "playing" && game?.id === "tictactoe" && duelDecided(turnState)) {
      const outcome = duelOutcome(turnState, playerKey(selfRef.current));
      if (outcome) addGuestPoints(TTT_ONLINE[outcome]);
    }
    socket.emit("leaveMatch", { code: codeRef.current });
    dispatch({ t: "RESET" });
  }, [releaseHold]);
  const clearNotice = useCallback(() => dispatch({ t: "CLEAR_NOTICE" }), []);

  // ---- Every search, room and match is on Play online (Stefan, 2026-12-30): one that starts or comes back on another
  //      page moves the player there. A page the player left on their own is not undone: a search or a match that is over
  //      simply leaves. A live room or match has asked by then (below); where that was not possible (the browser jumped
  //      several pages back, or skipped ours) it asks here, and only "Stay" returns to it. ----
  const roomPageRef = useRef<{ code: number | null; path: string } | null>(null);
  const askingLeaveRef = useRef(false);
  // The game whose match is starting on another page: MatchVeil covers the way there.
  const [movingTo, setMovingTo] = useState<Game | null>(null);
  useEffect(() => {
    if (mp.phase === "idle") { roomPageRef.current = null; setMovingTo(null); return; }
    if (askingLeaveRef.current) return; // the leave question is open: its answer decides
    const prev = roomPageRef.current;
    roomPageRef.current = { code: mp.code, path: pathname };
    if (pathname === ONLINE_PATH) { setMovingTo(null); return; }
    // Same room, and the player was with it a moment ago: they left the page themselves.
    if (prev?.code !== mp.code || prev.path !== ONLINE_PATH) {
      setMovingTo(mp.phase === "searching" || mp.phase === "lobby" ? null : mp.game);
      const level = mp.phase === "searching" ? searchLevel.current : mp.level;
      navigate(mp.game && !mp.random && !mp.series && mp.phase !== "lobby" ? onlinePath(mp.game, level ?? undefined) : ONLINE_PATH);
      return;
    }
    askingLeaveRef.current = true;
    void askLeaveRoom(mpRef.current, selfRef.current).then((ok) => {
      askingLeaveRef.current = false;
      if (ok) { leaveMatch(); return; }
      if (mpRef.current.phase !== "idle") navigate(ONLINE_PATH);
    });
  }, [mp.code, mp.phase, mp.game, mp.level, mp.random, mp.series, pathname, navigate, leaveMatch]);

  // ---- While leaving would end a room or match, the page stays put until the player has answered (Stefan, 2026-12-30):
  //      Back (navHistory), every link that goes through navigate(), and a plain <a> that would load another page. ----
  const askLeaving = useCallback((leave: () => void) => {
    if (askingLeaveRef.current) return;
    askingLeaveRef.current = true;
    void askLeaveRoom(mpRef.current, selfRef.current).then((ok) => {
      askingLeaveRef.current = false;
      if (!ok) return;
      leaveMatch();
      leave();
    });
  }, [leaveMatch]);
  const guarded = pathname === ONLINE_PATH && leaveCopy(mp, self) !== null;
  // Before paint, and before navHistory looks at a page that has just opened.
  useLayoutEffect(() => {
    if (!guarded) return;
    const unguard = navHistory.guardPage(ONLINE_PATH, askLeaving);
    unguardRef.current = unguard;
    // On the window: React's own handlers have run, and an in-app link has prevented the click by then.
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !/^https?:$/.test(a.protocol)) return;
      if (a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
      if (a.origin === window.location.origin && a.pathname === window.location.pathname) return;
      e.preventDefault();
      askLeaving(() => navHistory.whenSettled(() => window.location.assign(a.href)));
    };
    window.addEventListener("click", onClick);
    return () => { unguard(); window.removeEventListener("click", onClick); };
  }, [guarded, askLeaving]);

  // ---- An invite link opened while seated elsewhere: the relay refuses it and hands the old room or match back
  //      (resumeMatch, in either order). Ask which of the two it is. ----
  useEffect(() => {
    const refused = refusedRoom.current;
    if (!refused || mp.code == null || mp.phase === "idle") return;
    refusedRoom.current = null;
    if (Date.now() - refused.at > INVITE_CLASH_MS || String(mp.code) === refused.code) return;
    void askLeaveRoom(mp, selfRef.current).then((ok) => {
      if (!ok) return;
      leaveMatch();
      void joinFriendRoom(refused.code);
    });
  }, [mp, leaveMatch, joinFriendRoom]);

  // ---- Friend requests to the players in the room: asked once per player, kept until the room is left. ----
  const { friendLinks, addFriend } = useFriendLinks(
    user?.id, mp.phase === "lobby" ? mp.lobby?.members : mp.opponents,
    useCallback((kind: "info" | "warn", text: string) => dispatch({ t: "NOTICE", notice: { kind, text } }), []),
  );

  const canSeries = features.includes("series");
  const canRoom = features.includes("rooms");
  const duelMoves = features.includes("duelMoves");
  const value = useMemo<MultiplayerContextValue>(() => ({
    mp, resuming, self, movingTo, guest, setGuestName, guestNameProblem, guestRefused, findAnyMatch, findSeries, challenges, sendChallenge, cancelChallenge, answerChallenge, clearChallengeNote, friendsOnline, canSeries, canRoom, duelMoves, proposeRandom, setLevel, proposeSeries, findMatch, cancelFind, createFriendRoom, joinFriendRoom, changeFriendGame,
    startRoom, stopMatch, restartRoom,
    resetFriendJoinError, submitScore, holdBoard, sendTurnAction, proposeAgain, proposeSwitch,
    respondProposal, cancelProposal, leaveMatch, reportProgress, clearNotice, friendLinks, addFriend,
  }), [mp, resuming, self, movingTo, guest, setGuestName, guestNameProblem, guestRefused, findAnyMatch, findSeries, challenges, sendChallenge, cancelChallenge, answerChallenge, clearChallengeNote, friendsOnline, canSeries, canRoom, duelMoves, proposeRandom, setLevel, proposeSeries, findMatch, cancelFind, createFriendRoom, joinFriendRoom, changeFriendGame, startRoom, stopMatch, restartRoom, resetFriendJoinError, submitScore, holdBoard, sendTurnAction, proposeAgain, proposeSwitch, respondProposal, cancelProposal, leaveMatch, reportProgress, clearNotice, friendLinks, addFriend]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useMultiplayer must be used within MultiplayerProvider");
  return ctx;
}
