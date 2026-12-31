// Round data of an online match, for the game adapters (spec §7: "Multiplayer reuses the same adapters (round data
// arrives over the socket)"). Single player reads a game's rows from captured HTTP JSON (games/helpers.mjs capPool);
// online, the relay deals ONE round per room and sends it to every member as the socket.io event
//   roundData { gameData: [...rows | one question payload], game }        (pool and question games)
//   turnState { code, game, state: { board, criteria: { rows, cols }, turnUid, deadlineTs, stealsLeft, … } }  (turn games)
// which the `cap` fixture records per page (lib/capture.mjs frames()).
//
//   framePool(cap) → (key, ctx) => rows       pass as newCtx(fx, scenario, { online: true, pool: framePool(cap) })
//     • a round game's pool key (playoff, name-logo, mvps, starting-five, fan-favorites, career-path, who-are-ya,
//       contexto, wordle) → the newest roundData's gameData (the rows of THIS round, already expanded by the relay:
//       multiplayer_server/src/gameData.js deal / questions.js deal / the Django endpoint);
//     • 'tictactoe' → [the question payload] whose criteria labels equal the newest turnState's: the relay keeps
//       `valid[cell]` server-side (turnGames.js), so it is read from the file the relay itself read
//       (lib/stack.mjs relayDealtFile), fetched once per worker;
//     • anything else (fan-favorites' `all-players` list) → what the page fetched itself over HTTP (capPool).
import { existsSync, readFileSync } from 'node:fs';
import { capPool } from '../games/helpers.mjs';
import { relayDealtFile } from './stack.mjs';
import { activePorts } from '../../check-core/lib/ports.mjs';

const ROUND_KEYS = new Set(['playoff', 'name-logo', 'mvps', 'starting-five', 'fan-favorites', 'career-path', 'who-are-ya', 'contexto', 'wordle']);

/** The rows of the newest `roundData` this page received ([] before the first). */
export function roundRows(cap) {
  const f = cap.frames('roundData', { dir: 'in' });
  const last = f[f.length - 1];
  return last && Array.isArray(last.gameData) ? last.gameData : [];
}

/** The newest turn-game state this page received, or null. */
export function lastTurnState(cap) {
  const f = cap.frames('turnState', { dir: 'in' });
  const last = f[f.length - 1];
  return last && last.state ? last.state : null;
}

const tttCache = new Map(); // file URL → Promise<question>

/**
 * The Tic-Tac-Toe questions our relay read since it started, newest first. Never the whole published set: that is
 * thousands of files on a host with a monthly limit (check-core/lib/relay-dealt.mjs).
 */
async function tttDealt() {
  const file = relayDealtFile(activePorts().socket);
  if (!existsSync(file)) throw new Error(`${file} is missing: the relay was not started by the checks, so the board's answers are unknown. Stop it and let the checks start their own.`);
  const urls = [...new Set(readFileSync(file, 'utf8').split('\n').filter(Boolean).reverse())];
  const get = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); };
  return urls.map((u) => () => {
    if (!tttCache.has(u)) tttCache.set(u, get(u).catch((e) => { tttCache.delete(u); throw e; }));
    return tttCache.get(u);
  });
}

const labels = (list) => (list || []).map((c) => (c && typeof c === 'object' ? c.label : c)).join('|');

/** The dealt question whose row and column criteria equal the board's (turnState.criteria). */
export async function tttQuestionFor(criteria) {
  if (!criteria) return null;
  for (const load of await tttDealt()) {
    const q = await load();
    if (labels(q.rows) === labels(criteria.rows) && labels(q.cols) === labels(criteria.cols)) return q;
  }
  return null;
}

/** ctx.pool for an online match (see the header). */
export function framePool(cap) {
  return async (key, ctx) => {
    if (key === 'tictactoe') {
      const s = lastTurnState(cap);
      const q = s ? await tttQuestionFor(s.criteria) : null;
      return q ? [{ game: 'tictactoe', ...q }] : [];
    }
    if (ROUND_KEYS.has(key)) return roundRows(cap);
    return capPool(ctx, key);
  };
}
