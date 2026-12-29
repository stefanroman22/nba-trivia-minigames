// How often does a visitor beat Guest9917? Plays the stand-in's own draws (src/standin.js) against the scores our
// visitors really had (how often each score came up, in rough shares of 100; read 2026-12-28).
//   node multiplayer_server/scripts/tune_standin.js
// A visitor's time is taken as the usual one for that game, so on equal scores the visitor, who is faster, wins.
// Tic-Tac-Toe is played out turn by turn against a model of a visitor, which is a guess.
const { SETTINGS, drawRound, drawTurn } = require("../src/standin");

const VISITORS = {
  "series-winner": { 20: 6, 40: 12, 60: 19, 80: 44, 100: 19 }, // paid 20 a pick then
  "name-logo": { 30: 10, 40: 40, 50: 50 },
  "guess-mvps": { 0: 30, 20: 20, 40: 20, 60: 30 },
  "starting-five": { 0: 25, 60: 20, 120: 21, 180: 18, 240: 11, 300: 5 },
  "fan-favorites": { 0: 2, 22: 2, 36: 2, 80: 3, 86: 2, 91: 2, 100: 5, 107: 3, 111: 3, 127: 2, 133: 2, 143: 2, 150: 2, 156: 2, 160: 2, 164: 2, 167: 2, 173: 2, 182: 2, 183: 2, 188: 2, 200: 59 },
};
const ROUNDS = 20000;
const draw = (counts) => {
  let at = Math.random() * Object.values(counts).reduce((a, b) => a + b, 0);
  for (const [score, n] of Object.entries(counts)) if ((at -= n) <= 0) return Number(score);
  return 0;
};
const pct = (n) => `${Math.round((100 * n) / ROUNDS)}%`.padStart(5);

function round(game, share) {
  let [win, tie] = [0, 0];
  for (let i = 0; i < ROUNDS; i++) {
    const rows = game === "fan-favorites" ? [{ answers: Array(8) }] : Array.from({ length: 5 }, () => ({}));
    let { score } = drawRound(game, rows, share);
    const mine = draw(VISITORS[game]);
    if (mine > score || (mine === score && mine > 0)) win++;
    else if (mine === score) tie++;
  }
  return { win, tie };
}

const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
/** One duel; the visitor starts, names a fitting player on 55% of their turns and sees a line half the time. */
function duel(share, first) {
  const board = Array(9).fill(null);
  const steals = { you: 3, bot: 3 };
  let used = 0;
  for (let turn = 0; turn < 120; turn++) {
    const me = turn % 2 ? "bot" : "you";
    const moves = board.flatMap((o, cell) => (!o ? [{ type: "claim", cell, ids: [++used] }]
      : o.ownerUid !== me && steals[me] > 0 ? [{ type: "steal", cell, ids: [++used] }] : []));
    let move = null;
    if (me === "bot") move = drawTurn({ board, moves, me, share, level: null, first, lookup: { nameOf: String } });
    else if (Math.random() < 0.55) {
      const claims = moves.filter((m) => m.type === "claim");
      const done = (cell, who) => LINES.some((l) => l.includes(cell) && l.every((c) => c === cell || board[c]?.ownerUid === who));
      const seen = Math.random() < 0.5 ? claims.filter((m) => done(m.cell, "you")).concat(claims.filter((m) => done(m.cell, "bot"))) : [];
      const from = seen.length ? seen.slice(0, 1) : claims.length ? claims : moves;
      move = from[Math.floor(Math.random() * from.length)];
    }
    if (!move) continue;
    if (move.type === "steal") steals[me]--;
    board[move.cell] = { ownerUid: me };
    if (LINES.some((l) => l.every((c) => board[c]?.ownerUid === me))) return { who: me, turn };
    if (board.every(Boolean)) return { who: null, turn };
  }
  return { who: null, turn: 120 };
}

const { first, later, afterWins } = SETTINGS.winShare;
console.log("visitor wins / draws when it should be", [first, later, afterWins].map((s) => `${Math.round(s * 100)}%`).join(", "));
for (const game of Object.keys(VISITORS)) {
  console.log(game.padEnd(16), [first, later, afterWins].map((s) => { const r = round(game, s); return `${pct(r.win)} /${pct(r.tie)}`; }).join("   "));
}
console.log("tictactoe".padEnd(16), [first, later, afterWins].map((s) => {
  let [win, tie, turns] = [0, 0, 0];
  for (let i = 0; i < ROUNDS; i++) { const d = duel(s, s === first); if (d.who === "you") win++; else if (!d.who) tie++; turns += d.turn; }
  return `${pct(win)} /${pct(tie)} (${(turns / ROUNDS).toFixed(0)} turns)`;
}).join("   "));
