import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fill, mirror, safePath, serve } from './data-mirror.mjs';

const named = (name, value) => { const b = JSON.stringify(value); return [`${name}.${createHash('sha256').update(b).digest('hex').slice(0, 12)}.json`, b]; };
const [q1, q1b] = named('quiz/q1', { a: 1 });
const [index, indexB] = named('quiz/index', { game: 'quiz', files: { q1: q1.split('.')[1] } });
const [one, oneB] = named('one/data', [1]);
const [names, namesB] = named('shared/names', ['A']);
const FILES = { [q1]: q1b, [index]: indexB, [one]: oneB, [names]: namesB };
FILES['manifest.json'] = JSON.stringify({ schema: 3, version: 'v1', names, games: { quiz: { kind: 'questions', index }, one: { kind: 'single', file: one } } });

const host = (files, asked = []) => async (url) => {
  const p = url.replace('http://host/', '');
  asked.push(p);
  return p in files ? new Response(files[p]) : new Response('', { status: 404 });
};
const make = (get, dir = mkdtempSync(path.join(os.tmpdir(), 'mirror-'))) => ({ dir, m: mirror({ dir, from: 'http://host', get }) });

test('fill saves every published file once; a second fill asks for the manifest only', async () => {
  const asked = [];
  const { dir, m } = make(host(FILES, asked));
  assert.deepEqual(await fill(m), { version: 'v1', files: 4, asked: 5 });
  assert.equal(new Set(asked).size, asked.length);
  assert.equal((await fill(make(host(FILES), dir).m)).asked, 1);
});

test('a damaged saved file is fetched again', async () => {
  const { dir, m } = make(host(FILES));
  await fill(m);
  writeFileSync(path.join(dir, one), '[2]');
  assert.equal((await fill(make(host(FILES), dir).m)).asked, 2);
});

test('a host that is down: the saved copy still works', async () => {
  const { dir, m } = make(host(FILES));
  await fill(m);
  const down = make(async () => { throw new Error('down'); }, dir).m;
  assert.equal((await fill(down)).files, 4);
});

test('bytes that are not what the name promises are refused', async () => {
  const { m } = make(host({ ...FILES, [one]: '[9]' }));
  await assert.rejects(fill(m), /not the published file/);
});

test('serve: a saved file without a request, 404 for an unknown one, nothing outside the folder', async () => {
  const asked = [];
  const { m } = make(host(FILES, asked));
  await fill(m);
  const before = asked.length;
  const server = await serve(m, 0);
  const at = (p) => fetch(`http://localhost:${server.address().port}/${p}`);
  const r = await at(q1);
  assert.equal(await r.text(), q1b);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal((await at('manifest.json')).status, 200);
  assert.equal(asked.length, before);
  assert.equal((await at('package.json')).status, 404);
  assert.equal((await at('quiz/q9.0123456789ab.json')).status, 404);
  server.close();
  for (const p of ['../x.0123456789ab.json', '/etc/passwd', 'a/../../b.0123456789ab.json']) assert.equal(safePath(p), null);
});
