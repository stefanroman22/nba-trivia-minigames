// A relay that does not speak the site's language: it accepts every connection and answers nothing. It stands in for "a
// relay version that does not accept the site's messages" when the live match check (MP-LIVE-01) is proven to fail.
//   node scripts/ui-check/fixtures/stub-relay.mjs [port=4100] [web origin=http://localhost:5273]
import { createRequire } from 'node:module';
import http from 'node:http';
import path from 'node:path';
import { REPO_ROOT } from '../lib/run-id.mjs';

const { Server } = createRequire(path.join(REPO_ROOT, 'multiplayer_server', 'package.json'))('socket.io');
const [port = '4100', origin = 'http://localhost:5273'] = process.argv.slice(2);
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ ok: true, rooms: 0 }));
});
const io = new Server(server, { cors: { origin } });
io.on('connection', (socket) => {
  console.log('stub relay: a client connected');
  socket.onAny((event) => console.log(`stub relay: ignored "${event}"`));
});
server.listen(Number(port), () => console.log(`stub relay on ${port}: accepts connections, answers nothing`));
