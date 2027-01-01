// multiplayer_server/src/turnGames.js
//
// Server-authoritative logic for the two TURN-BASED multiplayer games — NBA
// Tic-Tac-Toe ("tictactoe") and NBA Imposter ("imposter"). Everything else in
// the server is "everyone plays the same round, submit a score at the end";
// these two instead take turns, so the server owns a running `state` per room
// and broadcasts it after every action (frozen contract #6).
//
// Public surface (consumed by index.js — the only file allowed to call in):
//   roomConfigFor(gameId)            -> { min, max }        (friend-room sizing)
//   init(room, helpers, isCurrent)   -> start a turn game in a live room (unless isCurrent() went false meanwhile)
//   handleAction(room, uid, action, helpers)  -> apply a client turnAction
//   onDisconnect(room, uid, helpers) -> a dropped player's turn auto-passes
//   resumeFor(room, uid, helpers)    -> re-push the current turnState on reconnect
//   clearTimers(room)                -> cancel the room's pending turn timer
//
// The `helpers` bag is index.js lending us its socket plumbing so we never touch
// its private maps directly:
//   helpers.toUid(uid, event, payload)  emit to one player (no-op if offline)
//   helpers.reject(uid, message)        private "that didn't work" feedback
//   helpers.settleMatch(room)           end the game via the shared scoreboard path
//   helpers.nameOf(uid)                 display name for a uid
//   helpers.isOnline(uid)               is this uid currently connected
//
// State shapes are VERBATIM from contract #6; a handful of clearly-named extra
// fields (turnUid / deadlineTs / youAreImposter / caught / …) are added on top
// so the client can render a countdown and role without re-deriving them. The
// client reads turnState as `any`, so extra fields are harmless.

// questions.deal()/loadNames() read the manifest-v3 data host when it publishes the game
// (tictactoe does; imposter is hidden and stays on the Supabase questions store).
const questions = require("./questions");

// questions.nameLookup builds a ~4,900-name index (~10 ms of blocked event loop); the names array is
// cached by questions.js, so build each index once per array instead of once per match.
const _lookups = new WeakMap();
function lookupFor(names) {
  let lookup = _lookups.get(names);
  if (!lookup) {
    lookup = questions.nameLookup(names);
    _lookups.set(names, lookup);
  }
  return lookup;
}
const { normalizeAnswer } = require("./answerMatch");

// --- Tunables -------------------------------------------------------------
const TTT_TURN_MS = 25000;       // per-turn clock; timeout = pass (contract #6)
const IMPOSTER_STEP_MS = 45000;  // per phase-step clock (clue / vote / guess)
const REVEAL_MS = 6000;          // reveal screen before the results scoreboard
const TTT_STEALS = 3;            // steals each player starts with
// A decided duel's final board (the winning move, the banner) stays on screen this long before the
// results replace it. The SAME hold as src/Game Renderers/TicTacToe.tsx's online terminal state
// (WIN_HOLD_MS / DRAW_HOLD_MS): change both together. A win needs longer: a line is drawn through
// the winning three first, then stands 1.5 s. Settling in the same tick as the
// final board unmounted the board on matchResult, so the loser never saw the move that beat them.
const TTT_END_HOLD_MS = 2500;
const TTT_DRAW_HOLD_MS = 1800;
// Four timeouts in a row (each player let the clock run out twice) end the duel as a draw: nobody is
// playing, and without this a duel nobody can or will finish passed turns forever. This idle draw pays 0.
const TTT_IDLE_TURNS_DRAW = 4;
const IMPOSTER_CLUE_ROUNDS = 2;  // 2 clue rounds, then the vote

// TTT match scoring (fed into room.scores -> the shared rankRoom/settleMatch).
const TTT_WIN_SCORE = 300;       // a finished duel: win / loss / draw (the game's maxPoints is the win)
const TTT_LOSS_SCORE = 45;
const TTT_DRAW_SCORE = 180;
const TTT_IDLE_DRAW_SCORE = 0;   // owner, 2026-12-22: a draw nobody played for pays nothing
const TTT_FORFEIT_SCORE = 0;     // owner, 2027-01-01: who leaves a running duel loses it and gets nothing

// Friend-room sizing per game: how many players a room may hold. The host picks a size within these
// bounds (index.js createFriendRoom / setRoomSize); the default lets 2-4 friends in. Turn games have
// fixed casts. The site mirrors this table in src/utils/roomSizes.ts for its stepper; this is the truth.
const MAX_ROOM_SIZE = 4;
const ROOM_CONFIGS = { tictactoe: { min: 2, max: 2 }, imposter: { min: 3, max: 4 } };
const DEFAULT_ROOM_CONFIG = { min: 2, max: MAX_ROOM_SIZE };

/** Friend-room { min, max } player bounds for a game id. */
function roomConfigFor(gameId) {
  return ROOM_CONFIGS[gameId] || DEFAULT_ROOM_CONFIG;
}

// =========================================================================
//  Small utilities
// =========================================================================
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The member whose turn comes after `uid` (rotates through room.members). */
function nextMember(room, uid) {
  const i = room.members.indexOf(uid);
  return room.members[(i + 1) % room.members.length];
}

// =========================================================================
//  Turn timers — one handle per room (room.turnTimer). index.js clears it in
//  destroyRoom too; we always clear before re-arming so there is never a leak.
// =========================================================================
function clearTimers(room) {
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
}

function armTurnTimer(room, helpers) {
  clearTimers(room);
  const ms = room.turn && room.turn.game === "imposter" ? IMPOSTER_STEP_MS : TTT_TURN_MS;
  room.turnTimer = setTimeout(() => {
    try {
      onTimeout(room, helpers);
    } catch (e) {
      console.error(`[turnGames] timeout handler failed for room ${room.code}:`, e);
    }
  }, ms);
  if (room.turnTimer.unref) room.turnTimer.unref();
}

function onTimeout(room, helpers) {
  if (!room.turn) return;
  if (room.turn.game === "tictactoe") return tttTimeout(room, helpers);
  return imposterTimeout(room, helpers);
}

// =========================================================================
//  Broadcast — full authoritative state after every change (per-uid redaction
//  for imposter so the imposter never receives the mystery player / their role
//  is only their own to see).
// =========================================================================
/** A turn state as it goes on the wire: plus `remainingMs`, the time left on the turn clock measured
 *  on the relay's clock at send. Clients count down from it; `deadlineTs` stays for clients that
 *  predate it. Computed here, per send, so a resume mid-turn gets the time left now. */
function wireState(state) {
  return { ...state, remainingMs: state.deadlineTs != null ? Math.max(0, state.deadlineTs - Date.now()) : null };
}

function broadcastTurnState(room, helpers) {
  const t = room.turn;
  if (!t) return;
  t.pick = null; // whatever was picked is settled (Tic-Tac-Toe)
  room.members.forEach((uid) => {
    const state = t.game === "imposter" ? imposterStateFor(room, uid) : t.state;
    helpers.toUid(uid, "turnState", { code: room.code, game: t.game, state: wireState(state) });
  });
}

/** Re-send the current turnState to a single (reconnecting) player. */
function resumeFor(room, uid, helpers) {
  const t = room.turn;
  if (!t) return;
  const state = t.game === "imposter" ? imposterStateFor(room, uid) : t.state;
  helpers.toUid(uid, "turnState", { code: room.code, game: t.game, state: wireState(state) });
  if (t.pick != null && t.state.turnUid !== uid) helpers.toUid(uid, "turnPick", { code: room.code, cell: t.pick });
}

// =========================================================================
//  Dispatch
// =========================================================================
async function init(room, helpers, isCurrent = () => true) {
  // Turn games reset the shared score/time maps themselves (they never go
  // through dealRound's reset) and mark the room live before the first broadcast.
  // `isCurrent()` turns false once the room moved on while the question loaded (back to the lobby,
  // destroyed, a newer deal): the stale deal then sets up nothing — no turn state, timer or broadcast.
  room.scores = Object.fromEntries(room.members.map((m) => [m, null]));
  room.times = Object.fromEntries(room.members.map((m) => [m, null]));
  room.phase = "playing";
  if (room.gameId === "tictactoe") return initTTT(room, helpers, isCurrent);
  if (room.gameId === "imposter") return initImposter(room, helpers, isCurrent);
}

function handleAction(room, uid, action, helpers) {
  if (!room.turn || !action || typeof action !== "object") return;
  if (room.turn.game === "tictactoe") return handleTTT(room, uid, action, helpers);
  if (room.turn.game === "imposter") return handleImposter(room, uid, action, helpers);
}

function onDisconnect(room, uid, helpers) {
  const t = room.turn;
  if (!t) return;
  const s = t.state;
  if (t.game === "tictactoe") {
    // A dropped player keeps the turn (owner, 2027-01-01): a reload or a short loss of connection is no
    // move. The turn clock runs on and passes the turn as for anyone who is there and does not answer.
    return;
  }
  // imposter: only auto-advance the step actually blocked on this player.
  if (s.phase === "clue" && s.turnUid === uid) {
    s.clues.push({ uid, text: "—" });
    afterClue(room, helpers);
  } else if (s.phase === "vote") {
    if (voteComplete(room, helpers)) resolveVote(room, helpers);
  } else if (s.phase === "reveal" && t.awaitingGuess && uid === t.imposterUid) {
    t.awaitingGuess = false;
    finalizeImposter(room, helpers);
  }
}

// =========================================================================
//  NBA TIC-TAC-TOE
// =========================================================================
/** The three winning cell-lines of a 3x3 board. */
const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

/** ownerUid of a completed line, or null. */
function tttWinner(board) {
  for (const [a, b, c] of TTT_LINES) {
    const o = board[a] && board[a].ownerUid;
    if (o && board[b] && board[b].ownerUid === o && board[c] && board[c].ownerUid === o) {
      return o;
    }
  }
  return null;
}

async function initTTT(room, helpers, isCurrent) {
  const [question, names] = await Promise.all([questions.deal("tictactoe", room.level), questions.loadNames()]);
  if (!isCurrent()) return;
  // Who moves first (owner, 2027-01-01): by chance in a room's first duel, after that the loser of the
  // duel before (after a draw: whoever did not start it). endTTT and forfeit leave it in room.tttNextStarter.
  const starterUid = room.members.includes(room.tttNextStarter)
    ? room.tttNextStarter
    : room.members[Math.floor(Math.random() * room.members.length)];
  const state = {
    board: Array(9).fill(null),
    criteria: { rows: question.rows, cols: question.cols },
    starterUid, // plays X
    turnUid: starterUid,
    deadlineTs: Date.now() + TTT_TURN_MS,
    stealsLeft: Object.fromEntries(room.members.map((m) => [m, TTT_STEALS])),
    winnerUid: null,
    draw: false,
    timedOutUid: null, // whose clock ran out on the turn before this one (null after a move)
    idle: false,       // the draw of a duel nobody played (TTT_IDLE_TURNS_DRAW): no result, no points
    forfeitUid: null,  // who left the running duel; winnerUid is the other player
  };
  room.turn = { game: "tictactoe", state, valid: question.valid, lookup: lookupFor(names), trustClient: false };
  armTurnTimer(room, helpers);
  broadcastTurnState(room, helpers);
}

/** What `uid` could play now: every open square, and every steal, with the players who fit and are not on the board. */
function legalMoves(room, uid) {
  const t = room.turn;
  const s = t.state;
  const onBoard = new Set(s.board.filter(Boolean).map((occ) => occ.playerId));
  return s.board.flatMap((occ, cell) => {
    if (occ && (occ.ownerUid === uid || (s.stealsLeft[uid] || 0) <= 0)) return [];
    const ids = (t.valid[cell] || []).filter((id) => !onBoard.has(id));
    return ids.length ? [{ type: occ ? "steal" : "claim", cell, ids }] : [];
  });
}

/** True when nobody can move any more: no square has a valid player who is not on the board yet
 *  (a claim needs one on an empty square, a steal one on an opponent's square), so every turn would
 *  only run out the clock. */
function tttStuck(room) {
  return room.members.every((uid) => legalMoves(room, uid).length === 0);
}

function tttTimeout(room, helpers) {
  const t = room.turn;
  const s = t.state;
  if (s.winnerUid || s.draw) return;
  t.idleTurns = (t.idleTurns || 0) + 1;
  if (t.idleTurns >= TTT_IDLE_TURNS_DRAW) {
    s.draw = true;
    s.idle = true;
    endTTT(room, helpers, TTT_IDLE_DRAW_SCORE);
    return;
  }
  passTurn(room, helpers, s.turnUid);
}

/** The turn goes to the other player without a move. `timedOutUid`: the player whose clock ran out. */
function passTurn(room, helpers, timedOutUid = null) {
  const s = room.turn.state;
  s.timedOutUid = timedOutUid;
  s.turnUid = nextMember(room, s.turnUid);
  s.deadlineTs = Date.now() + TTT_TURN_MS;
  armTurnTimer(room, helpers);
  broadcastTurnState(room, helpers);
}

const tellOthers = (room, uid, event, cell, helpers) =>
  room.members.forEach((m) => { if (m !== uid) helpers.toUid(m, event, { code: room.code, cell }); });

/** The square the player on turn is looking at, shown live to the other one. It is no move: anything that is not
 *  theirs to pick is dropped without an answer, and the turn, its clock and the idle count stay as they are. */
function pickTTT(room, uid, action, helpers) {
  const t = room.turn;
  const s = t.state;
  if (uid !== s.turnUid) return;
  const cell = action.cell ?? null;
  if (cell !== null) {
    if (!Number.isInteger(cell) || cell < 0 || cell > 8) return;
    const existing = s.board[cell];
    const legal = action.steal === true
      ? existing && existing.ownerUid !== uid && (s.stealsLeft[uid] || 0) > 0
      : !existing;
    if (!legal) return;
  }
  if (cell === (t.pick ?? null)) return;
  t.pick = cell;
  tellOthers(room, uid, "turnPick", cell, helpers);
}

/** The other player sees that an answer on `cell` was wrong, never which name it was. */
function tellMiss(room, uid, cell, helpers) {
  tellOthers(room, uid, "turnMiss", cell, helpers);
}

function handleTTT(room, uid, action, helpers) {
  const t = room.turn;
  const s = t.state;
  if (s.winnerUid || s.draw) return; // game already over
  if (action.type === "select") return pickTTT(room, uid, action, helpers);
  if (uid !== s.turnUid) return helpers.reject(uid, "It isn't your turn.");

  const cell = Number(action.cell);
  if (!Number.isInteger(cell) || cell < 0 || cell > 8) {
    return helpers.reject(uid, "Pick a square on the board.");
  }
  const name = String(action.playerName || "").slice(0, 80).trim();
  if (!name) return helpers.reject(uid, "Type a player's name.");

  const existing = s.board[cell];

  // --- claim / steal legality (before we validate the name) ---
  if (action.type === "claim") {
    if (existing) {
      return helpers.reject(
        uid,
        existing.ownerUid === uid ? "You already own that square." : "Taken — steal it instead.",
      );
    }
  } else if (action.type === "steal") {
    if (!existing) return helpers.reject(uid, "Nothing to steal there — claim it.");
    if (existing.ownerUid === uid) return helpers.reject(uid, "You already own that square.");
    if ((s.stealsLeft[uid] || 0) <= 0) return helpers.reject(uid, "No steals left.");
  } else {
    return helpers.reject(uid, "Unknown move.");
  }

  // --- answer validation (id lookup against the pre-generated question's valid[cell]) ---
  // Exact names first, as the site's resolveIds (src/utils/questions.ts): "Gary Payton" is Gary
  // Payton, never Gary Payton II. Of the players the name means (two Eddie Johnsons), the one who
  // fits this square and is not on the board yet counts.
  const fits = t.lookup.resolveIds(name).filter((x) => t.valid[cell].includes(x));
  const onBoard = (x) => s.board.some((occ) => occ && occ.playerId === x);
  const id = fits.find((x) => !onBoard(x)) ?? fits[0] ?? null;
  if (id === null) {
    tellMiss(room, uid, cell, helpers);
    return helpers.reject(uid, `${name} doesn't fit that square.`);
  }
  const displayName = t.lookup.nameOf(id); // canonicalise (handles aliases / casing)
  if (action.type === "steal" && existing.playerId === id) {
    tellMiss(room, uid, cell, helpers);
    return helpers.reject(uid, "Name a different player to steal it.");
  }

  // --- used-player check (mirrors solo mode: a real player fills at most one
  // cell on the board, even across the two duelling players). By id, so the
  // other Eddie Johnson is still free. ---
  const usedElsewhere = s.board.some((occ, idx) => idx !== cell && occ && occ.playerId === id);
  if (usedElsewhere) {
    tellMiss(room, uid, cell, helpers);
    return helpers.reject(uid, `${displayName} is already on the board.`);
  }

  // --- apply the move ---
  s.board[cell] = { ownerUid: uid, playerName: displayName, playerId: id };
  if (action.type === "steal") s.stealsLeft[uid] -= 1;
  t.idleTurns = 0;
  s.timedOutUid = null;

  const winner = tttWinner(s.board);
  if (winner) {
    s.winnerUid = winner;
  } else if (s.board.every(Boolean) || tttStuck(room)) {
    s.draw = true;
  } else {
    s.turnUid = nextMember(room, uid);
    s.deadlineTs = Date.now() + TTT_TURN_MS;
  }

  if (s.winnerUid || s.draw) {
    endTTT(room, helpers);
  } else {
    armTurnTimer(room, helpers);
    broadcastTurnState(room, helpers);
  }
}

/** `uid` left a running duel (index.js removeMember, a 1v1 match): the other player wins it, at once and
 *  without a final-board hold, since the room closes behind the leaver. True when it ended the duel. */
function forfeit(room, uid, helpers) {
  const t = room.turn;
  if (!t || t.game !== "tictactoe" || room.members.length !== 2 || !room.members.includes(uid)) return false;
  const s = t.state;
  if (s.winnerUid || s.draw) return false;
  clearTimers(room);
  s.winnerUid = nextMember(room, uid);
  s.forfeitUid = uid;
  room.scores[s.winnerUid] = TTT_WIN_SCORE;
  room.scores[uid] = TTT_FORFEIT_SCORE;
  room.tttNextStarter = uid;
  broadcastTurnState(room, helpers);
  helpers.settleMatch(room);
  return true;
}

function endTTT(room, helpers, drawScore = TTT_DRAW_SCORE) {
  clearTimers(room);
  const s = room.turn.state;
  room.tttNextStarter = nextMember(room, s.winnerUid || s.starterUid); // the loser; after a draw, the other one
  if (s.draw) {
    room.members.forEach((m) => { room.scores[m] = drawScore; });
  } else {
    room.members.forEach((m) => {
      room.scores[m] = m === s.winnerUid ? TTT_WIN_SCORE : TTT_LOSS_SCORE;
    });
  }
  broadcastTurnState(room, helpers); // final board with winnerUid/draw set
  // The results follow once the final board has had its hold (TTT_END_HOLD_MS). index.js settles a
  // held result at once if the room ends first (settleHeld), and refuses a rematch until it is out.
  room.turn.settling = true;
  room.turnTimer = setTimeout(() => {
    room.turnTimer = null;
    try {
      helpers.settleMatch(room);
    } catch (e) {
      console.error(`[turnGames] settle failed for room ${room.code}:`, e);
    }
  }, s.draw ? TTT_DRAW_HOLD_MS : TTT_END_HOLD_MS);
  if (room.turnTimer.unref) room.turnTimer.unref();
}

// =========================================================================
//  NBA IMPOSTER
// =========================================================================
/** Pick a random mystery player from the pre-generated imposter question's name pool. */
async function pickMystery() {
  const q = await questions.deal("imposter");
  const pool = q.names;
  const name = pool[Math.floor(Math.random() * pool.length)];
  return { full_name: name, aliases: [], person_id: null };
}

/** True if a free-text guess names the mystery player (by name or alias). */
function matchesMystery(mystery, guess) {
  const n = normalizeAnswer(guess);
  if (!n) return false;
  if (normalizeAnswer(mystery.full_name) === n) return true;
  return (mystery.aliases || []).some((a) => normalizeAnswer(a) === n);
}

/** Per-uid imposter state: redacts the mystery player from the imposter and the
 *  imposter's identity from everyone until the reveal. */
function imposterStateFor(room, uid) {
  const t = room.turn;
  const s = t.state;
  const reveal = s.phase === "reveal";
  const isImposter = uid === t.imposterUid;
  return {
    // --- contract #6 fields (verbatim) ---
    phase: s.phase,
    round: s.round,
    order: s.order,
    clues: s.clues,
    votes: s.votes,
    mysteryPlayer: reveal || !isImposter ? s.mysteryPlayer : null,
    imposterUid: reveal ? t.imposterUid : null,
    scores: s.scores,
    // --- convenience extras (per-uid safe; client reads state as any) ---
    turnUid: s.turnUid ?? null,
    deadlineTs: s.deadlineTs ?? null,
    youAreImposter: isImposter,
    caught: reveal ? !!t.caught : null,
    awaitingGuess: reveal ? !!t.awaitingGuess : false,
    imposterGuess: reveal ? t.imposterGuess ?? null : null,
    guessCorrect: reveal ? t.guessCorrect ?? null : null,
  };
}

async function initImposter(room, helpers, isCurrent) {
  const mystery = await pickMystery();
  if (!isCurrent()) return;
  const members = [...room.members];
  const imposterUid = members[Math.floor(Math.random() * members.length)];
  const order = shuffle(members); // clue-speaking order
  const state = {
    phase: "clue",
    round: 1,
    order,
    clues: [],
    votes: {},
    mysteryPlayer: { full_name: mystery.full_name, person_id: mystery.person_id },
    scores: Object.fromEntries(members.map((m) => [m, 0])),
    turnUid: order[0],
    deadlineTs: Date.now() + IMPOSTER_STEP_MS,
  };
  room.turn = {
    game: "imposter",
    state,
    imposterUid,
    mystery,
    caught: false,
    awaitingGuess: false,
    imposterGuess: null,
    guessCorrect: null,
    finalized: false,
  };
  armTurnTimer(room, helpers);
  broadcastTurnState(room, helpers);
}

/** After a clue is recorded: advance to the next speaker, next round, or the vote. */
function afterClue(room, helpers) {
  const s = room.turn.state;
  const n = s.order.length;
  const given = s.clues.length;
  if (given >= IMPOSTER_CLUE_ROUNDS * n) {
    s.phase = "vote";
    s.round = IMPOSTER_CLUE_ROUNDS;
    s.turnUid = null;
    s.deadlineTs = Date.now() + IMPOSTER_STEP_MS;
  } else {
    s.round = Math.floor(given / n) + 1;
    s.turnUid = s.order[given % n];
    s.deadlineTs = Date.now() + IMPOSTER_STEP_MS;
  }
  armTurnTimer(room, helpers);
  broadcastTurnState(room, helpers);
}

/** Vote step is done once every still-connected member has cast a vote. */
function voteComplete(room, helpers) {
  const votes = room.turn.state.votes;
  return room.members.every((m) => votes[m] != null || !helpers.isOnline(m));
}

function handleImposter(room, uid, action, helpers) {
  const t = room.turn;
  const s = t.state;

  if (action.type === "clue") {
    if (s.phase !== "clue") return helpers.reject(uid, "Not the clue phase.");
    if (uid !== s.turnUid) return helpers.reject(uid, "Wait for your turn to give a clue.");
    const text = String(action.text || "").trim().slice(0, 30);
    if (!text) return helpers.reject(uid, "Type a one-word clue.");
    s.clues.push({ uid, text });
    afterClue(room, helpers);
    return;
  }

  if (action.type === "vote") {
    if (s.phase !== "vote") return helpers.reject(uid, "Not the voting phase.");
    if (s.votes[uid] != null) return helpers.reject(uid, "You already voted.");
    const target = action.targetUid;
    if (!room.members.includes(target)) return helpers.reject(uid, "Pick a player to vote for.");
    if (target === uid) return helpers.reject(uid, "You can't vote for yourself.");
    s.votes[uid] = target;
    broadcastTurnState(room, helpers);
    if (voteComplete(room, helpers)) resolveVote(room, helpers);
    return;
  }

  if (action.type === "guess") {
    if (s.phase !== "reveal" || !t.awaitingGuess) return helpers.reject(uid, "No guess to make.");
    if (uid !== t.imposterUid) return helpers.reject(uid, "Only the imposter guesses.");
    const guess = String(action.playerName || "").slice(0, 80).trim();
    if (!guess) return helpers.reject(uid, "Name the mystery player.");
    const right = matchesMystery(t.mystery, guess);
    if (right) s.scores[t.imposterUid] += 3; // caught but nailed the reveal
    t.imposterGuess = guess;
    t.guessCorrect = right;
    t.awaitingGuess = false;
    finalizeImposter(room, helpers);
    return;
  }

  helpers.reject(uid, "Unknown move.");
}

/** Tally the vote, score it, and move into the reveal. */
function resolveVote(room, helpers) {
  if (room.turn.state.phase !== "vote") return;
  clearTimers(room);
  const t = room.turn;
  const s = t.state;
  const imposter = t.imposterUid;

  const tally = Object.fromEntries(room.members.map((m) => [m, 0]));
  for (const target of Object.values(s.votes)) {
    if (tally[target] != null) tally[target] += 1;
  }
  const maxVotes = Math.max(0, ...room.members.map((m) => tally[m]));
  const imposterVotes = tally[imposter] || 0;
  const caught = imposterVotes > 0 && imposterVotes === maxVotes; // ties count as caught

  // Every non-imposter who fingered the imposter scores +1.
  room.members.forEach((m) => {
    if (m !== imposter && s.votes[m] === imposter) s.scores[m] += 1;
  });

  t.caught = caught;
  s.phase = "reveal";
  s.round = IMPOSTER_CLUE_ROUNDS;
  s.turnUid = null;

  if (caught) {
    // The imposter gets one shot at naming the mystery player for redemption.
    t.awaitingGuess = true;
    s.deadlineTs = Date.now() + IMPOSTER_STEP_MS;
    armTurnTimer(room, helpers);
    broadcastTurnState(room, helpers);
  } else {
    // Survived: +1 for every non-imposter who failed to catch them.
    const wrong = room.members.filter((m) => m !== imposter && s.votes[m] !== imposter).length;
    s.scores[imposter] += wrong;
    t.awaitingGuess = false;
    s.deadlineTs = Date.now() + REVEAL_MS;
    broadcastTurnState(room, helpers);
    room.turnTimer = setTimeout(() => {
      try {
        finalizeImposter(room, helpers);
      } catch (e) {
        console.error(`[turnGames] reveal settle failed for room ${room.code}:`, e);
      }
    }, REVEAL_MS);
    if (room.turnTimer.unref) room.turnTimer.unref();
  }
}

function finalizeImposter(room, helpers) {
  const t = room.turn;
  if (!t || t.game !== "imposter" || t.finalized) return;
  t.finalized = true;
  clearTimers(room);
  const s = t.state;
  room.members.forEach((m) => { room.scores[m] = s.scores[m] ?? 0; });
  broadcastTurnState(room, helpers); // final reveal (with the guess result)
  helpers.settleMatch(room);
}

function imposterTimeout(room, helpers) {
  const t = room.turn;
  const s = t.state;
  if (s.phase === "clue") {
    if (s.turnUid) s.clues.push({ uid: s.turnUid, text: "—" });
    afterClue(room, helpers);
  } else if (s.phase === "vote") {
    resolveVote(room, helpers);
  } else if (s.phase === "reveal" && t.awaitingGuess) {
    t.awaitingGuess = false;
    finalizeImposter(room, helpers);
  }
}

module.exports = {
  roomConfigFor,
  init,
  handleAction,
  onDisconnect,
  resumeFor,
  clearTimers,
  legalMoves,
  forfeit,
  passTurn,
  tellMiss,
  // test seams (used by scripts/sim_turngames.js — no network in the sim)
  _setQuestionsForTest: questions._setForTest,
  _test: {
    normalizeAnswer, matchesMystery, tttWinner, onTimeout, finalizeImposter,
    TTT_END_HOLD_MS, TTT_IDLE_TURNS_DRAW, TTT_DRAW_SCORE, TTT_IDLE_DRAW_SCORE,
  },
};
