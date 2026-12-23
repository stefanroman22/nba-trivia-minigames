import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialsJson, serverEnv } from './gsc-mcp.mjs';

const key = { type: 'service_account', client_email: 'seo@example.iam.gserviceaccount.com', private_key: 'line1\nline2\n' };
const pretty = JSON.stringify(key, null, 2);

test('credentialsJson: raw JSON and base64 (with or without a BOM) give the same one-line key', () => {
  for (const v of [pretty, Buffer.from(pretty).toString('base64'), ` ${Buffer.from(`\uFEFF${pretty}`).toString('base64')}\n`]) {
    assert.deepEqual(JSON.parse(credentialsJson(v)), key);
    assert.ok(!credentialsJson(v).includes('\n'));
  }
  assert.equal(credentialsJson(undefined), null);
  assert.equal(credentialsJson('  '), null);
});

test('credentialsJson: a bad value is refused without being quoted', () => {
  for (const v of ['{secret-text', 'secret-text', JSON.stringify({ type: 'authorized_user', refresh_token: 'secret-text' })]) {
    assert.throws(() => credentialsJson(v), (e) => /GSC_CREDENTIALS/.test(e.message) && !e.message.includes('secret-text'));
  }
});

test('serverEnv: read-only whatever the env says, and no key when none is set', () => {
  const env = serverEnv({ PATH: '/bin', GSC_ALLOW_WRITE: 'true', GSC_ALLOW_DESTRUCTIVE: 'true', GSC_CREDENTIALS: pretty });
  assert.equal(env.GSC_ALLOW_WRITE, undefined);
  assert.equal(env.GSC_ALLOW_DESTRUCTIVE, undefined);
  assert.equal(env.GSC_SKIP_OAUTH, 'true');
  assert.deepEqual(JSON.parse(env.GSC_CREDENTIALS), key);
  assert.ok(!('GSC_CREDENTIALS' in serverEnv({ PATH: '/bin' })));
});
