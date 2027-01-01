// Which question files did the checks' own relay read? Loaded into that relay with `node --import` (stack.mjs startSocket),
// so the relay's code stays as it ships. It writes the URL of each file it read, one per line, to RELAY_DEALT_FILE.
// The online Tic-Tac-Toe checks need the answers of the ONE board being played (ui-check lib/mp-pool.mjs). They used to
// find it by downloading every published board: 2,898 files, five times per full run, which used up the free hosting limit.
import { appendFileSync } from 'node:fs';

const file = process.env.RELAY_DEALT_FILE;
if (file) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await real(input, init);
    const url = String(input?.url || input);
    // Written before the relay gets the answer, so the line is there before any page sees the board.
    if (res.ok && /\/tictactoe\/[^/]+\.[0-9a-f]+\.json$/.test(url)) appendFileSync(file, `${url}\n`);
    return res;
  };
}
