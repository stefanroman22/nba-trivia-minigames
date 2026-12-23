// node --test scripts/check-core/google-standin.test.mjs — the check stack's stand-in for Google (djsettings/google_standin.py):
// it refuses anything but a local sqlite stack, verify_google_code really verifies what it answers, and nothing under
// backend/ or src/ knows about it. Needs the backend's python packages (the venv the check stack uses); no network, no DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './lib/home.mjs';
import { djangoEnv, venvPython } from './lib/stack.mjs';
import { standInCode } from './lib/google-standin.mjs';

const python = (code, extra = {}) => spawnSync(venvPython(ROOT), ['-c', code], {
  cwd: path.join(ROOT, 'backend'), env: djangoEnv(extra), encoding: 'utf8', windowsHide: true, timeout: 60_000,
});

for (const [label, extra] of [
  ['a DATABASE_URL', { DATABASE_URL: 'postgres://u:p@db.invalid:5432/x' }],
  ['VERCEL_ENV=production', { VERCEL_ENV: 'production', DJANGO_SECRET_KEY: 'x'.repeat(50) }],
  ['VERCEL_ENV=preview', { VERCEL_ENV: 'preview' }],
  ['VERCEL', { VERCEL: '1' }],
  ['RENDER_EXTERNAL_HOSTNAME', { RENDER_EXTERNAL_HOSTNAME: 'x.invalid' }],
]) {
  test(`check_settings refuses to load with ${label}`, () => {
    const r = python('import check_settings', extra);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ImproperlyConfigured: google_standin: local check stack/);
  });
}

test('verify_google_code accepts the ok code and refuses every other case for its own reason', () => {
  const who = { sub: 'standin-1', email: 'lgc0001@uicheck.test', name: 'Stand In' };
  const codes = {
    ...Object.fromEntries(['ok', 'expired', 'wrong_audience', 'wrong_key', 'down'].map((c) => [c, standInCode({ ...who, case: c })])),
    foreign_email: standInCode({ ...who, email: 'someone@gmail.com' }),
    unknown_case: standInCode({ ...who, case: 'nope' }),
    not_a_code: 'lc-check-not-a-real-code',
  };
  const r = python([
    'import json, os, sys',
    'import check_settings',
    'from users.google_auth import GoogleAuthError, verify_google_code',
    'out = {}',
    'for name, code in json.loads(os.environ["CODES"]).items():',
    '    try: out[name] = {"identity": verify_google_code(code)}',
    '    except GoogleAuthError as e: out[name] = {"message": e.public_message, "detail": str(e)}',
    'print("OUT:" + json.dumps(out))',
  ].join('\n'), { CODES: JSON.stringify(codes), CLIENT_ID: 'real-id', CLIENT_SECRET: 'real-secret' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(/OUT:(.*)/.exec(r.stdout)[1]);
  assert.deepEqual(out.ok, { identity: who });
  const FAILED = 'Google sign-in failed. Please try again.';
  for (const [name, message, detail] of [
    ['expired', FAILED, /expired/i],
    ['wrong_audience', FAILED, /audience/i],
    ['wrong_key', FAILED, /signature/i],
    ['down', "Couldn't reach Google. Please try again.", /did not answer/],
    ['foreign_email', FAILED, /invalid_grant/],
    ['unknown_case', FAILED, /invalid_grant/],
    ['not_a_code', FAILED, /invalid_grant/],
  ]) {
    assert.equal(out[name].message, message, name);
    assert.match(out[name].detail, detail, name);
  }
});

test('nothing under backend/ or src/ mentions the stand-in', () => {
  const r = spawnSync('git', ['grep', '-l', '--untracked', '-e', 'google_standin', '-e', 'sq-standin', '--', 'backend', 'src'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(r.stdout, '');
  assert.equal(r.status, 1, r.stderr); // git grep: 1 = searched, no match
});
