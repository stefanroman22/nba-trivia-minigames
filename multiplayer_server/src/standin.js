// multiplayer_server/src/standin.js
//
// Guest9917, the player who takes the other seat when nobody is waiting for a 1v1 (index.js seatStandin).
// The multiplayer info window and the Terms say that this happens; the match itself does not.
//
// It is an ordinary member of the room without a socket: everything the relay sends it (toUid) lands in on(),
// and it answers through the same functions a player's events reach. It never proposes, never leaves, is never
// sent to Django, and so is in no standings.
//
// It plays fair: its score and its time are drawn when the round starts, from the settings below and the
// person's last results, never from how this round is going. The only thing it reacts to is that the person has
// finished: it then finishes soon too (still after them), so nobody waits on it.

const crypto = require("crypto");
const { hasLevels, roundMax } = require("./onlineGames");
const { SERIES_POINTS, seriesDifficulty } = require("./seriesDifficulty");

/** Every number that decides how strong, how fast and how available it is. Where they come from:
 *  docs/product/online-standin.md. `atShare` pairs are [when the person should win 70%, ... 55%]; other shares
 *  are read off the same line. */
const SETTINGS = {
  name: "Guest9917",
  // How often the person should win.
  winShare: { first: 0.7, later: 0.55, afterLosses: 0.7, afterWins: 0.45 },
  lossesInARow: 2,
  winsInARow: 3,
  // A right answer is likelier on an easy board, less likely on a hard one.
  levelShift: { easy: 0.08, medium: 0, hard: -0.15 },
  // Its time: the usual time of our visitors on that game (`usualMs`, median of finished games), this much longer.
  pace: [1.1, 1.3],
  // Once the person has finished it needs at most this long.
  afterPersonMs: [2500, 6000],
  // How long it takes to say yes to another game.
  acceptMs: [600, 1300],
  games: {
    "series-winner": { usualMs: 25000, right: [0.6, 0.75] },
    "name-logo": { usualMs: 33000, right: [0.85, 0.93] },
    "guess-mvps": { usualMs: 71000, right: [0.1, 0.25] },
    "starting-five": { usualMs: 60000, right: [0.2, 0.4] },
    "fan-favorites": { usualMs: 83000, typical: [140, 180], spread: 30 },
    // One hard puzzle: most visitors fail it, so it does too. Tune `solved` again when the words or puzzles change.
    wordle: { usualMs: 60000, solved: [0.06, 0.1], scores: [40, 40, 80, 80, 120] },
    "career-path": { usualMs: 45000, solved: [0.06, 0.1], scores: [120, 160] },
    "who-are-ya": { usualMs: 136000, solved: [0.06, 0.1], scores: [40, 70, 100, 130] },
    contexto: { usualMs: 82000, solved: [0.06, 0.1], scores: [100, 100, 140, 190] },
    // Per turn: names a fitting player, takes the winning or blocking square, steals (never in a first match).
    tictactoe: { right: [0.44, 0.48], sharp: [0.15, 0.2], steal: 0.25, thinkMs: [4000, 10000], passMs: [8000, 14000],
      // Inside those times: it picks its square this long before it answers, and a wrong answer shows this long before it passes.
      pickMs: [1000, 2000], missMs: [1100, 1600] },
  },
};

const FORM_TTL_MS = 15 * 60000;
const INTRO_MS = 3200; // the VS card on the player's screen; nobody plays before it is over
const RANDOM_REEL_MS = 1400; // that much longer for a random game or the first of a series: its name rolls in (GAME_REEL_MS on the site)
// Tests only: divides every wait.
const SPEED = Math.max(1, Number(process.env.STANDIN_SPEED) || 1);

const between = ([lo, hi], rand) => lo + (hi - lo) * rand();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** The setting for this win share, on the line through its values at 70% and 55%. */
const at = ([easy, even], share) => easy + ((0.7 - share) / 0.15) * (even - easy);

// ---------------------------------------------------------------- how the person has been doing
// uid -> { at, played, wins, losses (both in a row), recent } of the online 1v1s of the last quarter of an hour.
const form = new Map();

function formOf(uid) {
  const f = form.get(uid);
  return f && Date.now() - f.at < FORM_TTL_MS ? f : null;
}
function noteGame(uid, gameId) {
  const f = formOf(uid) ?? { played: 0, wins: 0, losses: 0, recent: [] };
  form.set(uid, { ...f, at: Date.now(), recent: f.recent[0] === gameId ? f.recent : [gameId, ...f.recent].slice(0, 2) });
}
function noteResult(uid, outcome) {
  const f = formOf(uid) ?? { played: 0, wins: 0, losses: 0, recent: [] };
  form.set(uid, {
    ...f, at: Date.now(), played: f.played + 1,
    wins: outcome === "win" ? f.wins + 1 : 0,
    losses: outcome === "loss" ? f.losses + 1 : 0,
  });
}
setInterval(() => { for (const uid of [...form.keys()]) if (!formOf(uid)) form.delete(uid); }, 60000).unref();

const isNewcomer = (uid) => !formOf(uid)?.played;
const recentGames = (uid) => formOf(uid)?.recent ?? [];

function winShareFor(uid) {
  const f = formOf(uid);
  const s = SETTINGS.winShare;
  if (!f?.played) return s.first;
  if (f.losses >= SETTINGS.lossesInARow) return s.afterLosses;
  if (f.wins >= SETTINGS.winsInARow) return s.afterWins;
  return s.later;
}

// ---------------------------------------------------------------- one round, drawn up front
/** { score, ms } for a round game. A game without settings: it does not score. */
function drawRound(gameId, gameData, share, rand = Math.random) {
  const g = SETTINGS.games[gameId];
  if (!g?.usualMs) return { score: 0, ms: 30000 };
  const ms = Math.round(g.usualMs * between(SETTINGS.pace, rand));
  const hit = (level) => rand() < clamp(at(g.right, share) + (SETTINGS.levelShift[level] ?? 0), 0.03, 0.95);
  let score = 0;
  if (gameId === "series-winner") {
    for (const row of gameData ?? []) {
      const level = row?.match_id && row?.round ? seriesDifficulty(row) : "medium";
      if (hit(level)) score += SERIES_POINTS[level];
    }
  } else if (g.right) {
    const each = roundMax(gameId, gameData) / 5;
    for (let i = 0; i < 5; i++) if (hit()) score += each;
  } else if (g.typical) {
    // The board has N answers and pays its share of 200, so only whole answers are possible scores.
    const answers = gameData?.[0]?.answers?.length || 8;
    const wanted = at(g.typical, share) + (rand() * 2 - 1) * g.spread;
    score = Math.round((200 * clamp(Math.round((answers * wanted) / 200), 0, answers)) / answers);
  } else if (rand() < clamp(at(g.solved, share), 0.02, 0.95)) {
    score = g.scores[Math.floor(rand() * g.scores.length)];
  }
  return { score, ms };
}

// ---------------------------------------------------------------- Tic-Tac-Toe
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const completes = (board, cell, owner) => LINES.some((l) => l.includes(cell) && l.every((c) => c === cell || board[c]?.ownerUid === owner));

/** Of the players who fit, one a fan would think of: a high draft pick of the last decades, not an unknown. */
function knownPlayer(ids, lookup, rand) {
  const fame = (id) => {
    const p = lookup.infoOf?.(id);
    const year = p?.birth_year ?? 1950;
    return (p?.draft?.pick ? Math.max(0, 40 - p.draft.pick) : 0) + (year >= 1984 ? 25 : year >= 1970 ? 18 : year >= 1955 ? 8 : 0);
  };
  const best = [...ids].sort((a, b) => fame(b) - fame(a)).slice(0, 6);
  return best[Math.floor(rand() * best.length)];
}

/** Its turn: a move ({ type, cell, playerName }) or null to let the turn go. `moves`: turnGames.legalMoves. */
function drawTurn({ board, moves, me, share, level, first, lookup }, rand = Math.random) {
  const g = SETTINGS.games.tictactoe;
  if (rand() >= clamp(at(g.right, share) + (SETTINGS.levelShift[level] ?? 0), 0.05, 0.9)) return null;
  const claims = moves.filter((m) => m.type === "claim");
  const steals = first ? [] : moves.filter((m) => m.type === "steal");
  let options = claims.length && !(steals.length && rand() < g.steal) ? claims : steals;
  if (!options.length) return null;
  if (rand() < clamp(at(g.sharp, share), 0.05, 0.9)) {
    const them = board.find((o) => o && o.ownerUid !== me)?.ownerUid;
    const all = [...claims, ...steals];
    const winning = all.filter((m) => completes(board, m.cell, me));
    const blocking = them ? claims.filter((m) => completes(board, m.cell, them)) : [];
    if (winning.length) options = winning;
    else if (blocking.length) options = blocking;
  }
  const move = options[Math.floor(rand() * options.length)];
  return { type: move.type, cell: move.cell, playerName: lookup.nameOf(knownPlayer(move.ids, lookup, rand)) };
}

// ---------------------------------------------------------------- in a room
function newPlayer() {
  const uid = `guest-${crypto.randomBytes(10).toString("hex")}`;
  return {
    uid,
    player: {
      socketId: null, standin: true, roomCode: null, address: null, caps: null,
      user: { id: uid, guest: true, username: SETTINGS.name, photo_version: 0, rank: null, points: null },
    },
  };
}

function clearTimers(room) {
  Object.values(room.standinTimers ?? {}).forEach(clearTimeout);
  room.standinTimers = {};
}

/** Do `act` in `ms`, unless the room has moved on to another round by then. */
function later(room, name, ms, act) {
  room.standinTimers ??= {};
  clearTimeout(room.standinTimers[name]);
  const gen = room.dealGen;
  room.standinTimers[name] = setTimeout(() => {
    if (room.dealGen !== gen) return;
    try { act(); } catch (err) { console.error(`Stand-in failed in room ${room.code}:`, err.message); }
  }, Math.max(0, ms));
  room.standinTimers[name].unref?.();
}

/** Something the relay sent to seat `uid`. `relay`: { recordScore, accept, legalMoves, pick, miss, play, pass, floorMs }. */
function on(room, uid, event, payload, relay) {
  if (!room) return;
  const person = room.members.find((m) => m !== uid);
  // From the second game of a series on, the standings lead straight into the game (no intro).
  const introEnds = (room.dealtAt || 0) + (room.series?.at > 0 ? 0 : (INTRO_MS + (room.series || room.randomFor.length ? RANDOM_REEL_MS : 0)) / SPEED);
  if (event === "roundData") {
    const plan = drawRound(room.gameId, room.gameData, winShareFor(person));
    const from = Math.max(room.roundAt, introEnds);
    const earliest = from + relay.floorMs(room.gameId) / SPEED; // nobody finishes this game sooner (index.js)
    const finish = () => {
      if (room.scores[uid] == null) relay.recordScore(room, uid, plan.score, Math.max(0, Date.now() - from));
    };
    room.standinPlan = { finish, earliest };
    later(room, "finish", Math.max(earliest, from + plan.ms / SPEED) - Date.now(), finish);
  } else if (event === "opponentFinished" && room.standinPlan) {
    const { finish, earliest } = room.standinPlan;
    // Whichever timer comes first ends its round.
    later(room, "hurry", Math.max(earliest - Date.now(), between(SETTINGS.afterPersonMs, Math.random) / SPEED), finish);
  } else if (event === "proposalReceived") {
    later(room, "accept", between(SETTINGS.acceptMs, Math.random) / SPEED, () => relay.accept(room, uid));
  } else if (event === "turnState" && payload?.state?.turnUid === uid && !payload.state.winnerUid && !payload.state.draw) {
    const g = SETTINGS.games[payload.game];
    if (!g?.thinkMs) return;
    const s = room.turn.state;
    const moves = relay.legalMoves(room, uid);
    const first = isNewcomer(person);
    const move = drawTurn({
      board: s.board, moves, me: uid, share: winShareFor(person),
      level: hasLevels(room.gameId) ? room.level : null, first, lookup: room.turn.lookup,
    });
    // It lets a turn go the way a person does: a square, a wrong answer there, and no better one in time.
    const claims = moves.filter((m) => m.type === "claim");
    const tries = claims.length || first ? claims : moves;
    const aim = move ?? tries[Math.floor(Math.random() * tries.length)];
    const { deadlineTs } = s; // of this very turn
    const act = (name, ms, run) => later(room, name, ms, () => {
      if (room.turn?.state === s && s.turnUid === uid && s.deadlineTs === deadlineTs && !s.winnerUid && !s.draw) run();
    });
    const end = Math.max(0, introEnds - Date.now()) + between(move ? g.thinkMs : g.passMs, Math.random) / SPEED;
    const answer = move ? end : end - between(g.missMs, Math.random) / SPEED;
    if (aim) {
      act("pick", answer - between(g.pickMs, Math.random) / SPEED, () => relay.pick(room, uid, aim.cell, aim.type === "steal"));
      if (!move) act("miss", answer, () => relay.miss(room, uid, aim.cell));
    }
    act("turn", end, () => {
      if (move) relay.play(room, uid, move);
      // Not taken after all: let the turn go rather than run the clock out.
      if (s.turnUid === uid && !s.winnerUid && !s.draw) relay.pass(room, uid);
    });
  }
}

module.exports = {
  SETTINGS, newPlayer, on, clearTimers, drawRound, drawTurn, winShareFor, noteGame, noteResult, isNewcomer, recentGames,
};
