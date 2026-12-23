// Logic Check — auth suite, API: Google sign-in and sign-up through the real POST /api/login/google/, with a stand-in for
// Google's own answers (check-core/lib/djsettings/google_standin.py, installed by the check stack's settings; codes from
// check-core/lib/google-standin.mjs). The code exchange, the id_token's signature / expiry / audience verification and the
// account rules are the app's; no Google host is contacted. Every account is an `lgc` throwaway on the local sqlite,
// deleted by its check (the teardown's sweep is the fallback). What Google's own window does: LC-AUTH-GOOGLE-01.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from '../../lib/fixtures.mjs';
import { credentials, mintTokens } from '../../../check-core/lib/accounts.mjs';
import { standInCode } from '../../../check-core/lib/google-standin.mjs';
import { appRepo, djangoEnv, venvPython } from '../../../ui-check/lib/stack.mjs';
import { attempt, deleteAccount, get, login, post, said, throwawayName } from '../../lib/auth.mjs';

const ROUTE = '/api/login/google/';
const POST = `POST ${ROUTE}`;
const LOGIN_FAILED = 'Incorrect email, username or password.'; // views.py LOGIN_FAILED
const GOOGLE_FAILED = 'Google sign-in failed. Please try again.'; // google_auth.py
const GOOGLE_DOWN = "Couldn't reach Google. Please try again.";

/** The Google identity of throwaway slot i. */
const googleUser = (i) => ({ sub: `standin-${throwawayName(i)}`, email: `${throwawayName(i)}@uicheck.test`, name: 'Stand In' });
const google = (api, who, kind = 'ok') => attempt(post(api, '/login/google/', { code: standInCode({ ...who, case: kind }) }));
const hasTokens = (r) => !!(r.json && (r.json.access || r.json.refresh));
const fail = (lc, rule, selector, r, expected, route = ROUTE) => lc.violation(r.status >= 500 ? 'server-error' : rule, { route, selector, measured: said(r), expected });

/** A sign-in that must succeed → its answer, or null after recording why it did not. */
async function signIn(api, lc, label, who, { newAccount }) {
  const r = await google(api, who);
  const j = r.json || {};
  if (r.status !== 200 || !j.access || !j.refresh || !j.user) {
    fail(lc, 'google', `${POST} ${label}`, r, '200 { access, refresh, user } (a Django the check stack did not start has no Google stand-in: stop it and rerun)');
    return null;
  }
  if (j.new_account !== newAccount) lc.violation('google', { route: ROUTE, selector: `${POST} ${label} new_account`, measured: JSON.stringify(j.new_account), expected: String(newAccount) });
  return j;
}

/** Delete the account behind a Google answer (none: nothing was created). */
async function remove(api, lc, answer) {
  if (!answer) return;
  const d = await attempt(deleteAccount(api, { access: answer.access, username: answer.user.username }));
  if (d.status !== 200) fail(lc, 'cleanup', `POST /api/account/delete/ as ${answer.user.username}`, d, 'HTTP 200', '/api/account/delete/');
}

/** Run python on one lgc throwaway (`user`) of the app's local sqlite. → null, or the error's last line. */
function onThrowaway(email, lines) {
  const code = [
    'from django.conf import settings',
    'from django.contrib.auth import get_user_model',
    'assert settings.DATABASES["default"]["ENGINE"].endswith("sqlite3"), "not sqlite"',
    `email = ${JSON.stringify(email)}`,
    'assert email.startswith("lgc") and email.endswith("@uicheck.test"), "not a throwaway"',
    'from users import account_data, strikes',
    'user = get_user_model().objects.get(email=email)',
    ...lines,
    'print("LC:done")',
  ].join('\n');
  const r = spawnSync(venvPython(appRepo()), ['manage.py', 'shell', '-c', code], { cwd: path.join(appRepo(), 'backend'), env: djangoEnv(), encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  return /LC:done/.test(r.stdout || '') ? null : (r.stderr || r.stdout || `exit ${r.status}`).split('\n').filter(Boolean).pop().slice(0, 160);
}

test('[LC-AUTH-GOOGLE-02] a new Google user gets an account and is signed in; the same Google user later gets the same account, also with a changed email', async ({ api, lc }) => {
  const who = googleUser(81);
  let first = null;
  try {
    await test.step('first sign-in → a new account, signed in', async () => {
      first = await signIn(api, lc, 'new user', who, { newAccount: true });
      if (!first) return;
      if (first.user.email !== who.email) lc.violation('google', { route: ROUTE, selector: `${POST} user.email`, measured: first.user.email, expected: who.email });
      const me = await attempt(get(api, '/me/', { token: first.access }));
      if (me.status !== 200 || !me.json?.user || me.json.user.id !== first.user.id) fail(lc, 'me', 'GET /api/me/ with the Google access token', me, `200 { user } ${first.user.id}`, '/api/me/');
    });
    if (!first) { await lc.done(); return; }
    await test.step('its consent record (export): source google_continue', async () => {
      const r = await attempt(get(api, '/account/export/', { token: first.access }));
      const a = r.json && r.json.account;
      if (r.status !== 200 || !a) { fail(lc, 'consent', 'GET /api/account/export/', r, '200 { account }', '/api/account/export/'); return; }
      if (a.consent_source !== 'google_continue' || !a.terms_accepted_at) lc.violation('consent', { route: '/api/account/export/', selector: 'account.consent_source / terms_accepted_at', measured: `${JSON.stringify(a.consent_source)} / ${JSON.stringify(a.terms_accepted_at)}`, expected: '"google_continue" and the sign-up time' });
    });
    for (const [label, again] of [['same user again', who], ['same user, changed email', { ...who, email: googleUser(82).email }]]) {
      await test.step(`${label} → the same account`, async () => {
        const r = await signIn(api, lc, label, again, { newAccount: false });
        if (r && r.user.id !== first.user.id) lc.violation('google', { route: ROUTE, selector: `${POST} ${label} user.id`, measured: r.user.id, expected: `${first.user.id} (the first sign-in's account)` });
      });
    }
  } finally {
    await remove(api, lc, first);
  }
  await lc.done();
});

test('[LC-AUTH-GOOGLE-03] an email that already has a password account: Google signs in to that account, its password and its earlier sessions stop working', async ({ api, lc }) => {
  const name = throwawayName(83);
  const { password } = credentials(name);
  const who = googleUser(83); // the throwaway's own address
  const minted = (await mintTokens([name]))[name];
  let answer = null;
  try {
    const before = await attempt(login(api, who.email, password));
    if (before.status !== 200) fail(lc, 'setup', `POST /api/login/ ${who.email}`, before, 'HTTP 200 before the Google sign-in', '/api/login/');
    await test.step('Google with that email → the same account, not a new one', async () => {
      answer = await signIn(api, lc, 'email of a password account', who, { newAccount: false });
      if (answer && answer.user.id !== minted.user.id) lc.violation('google', { route: ROUTE, selector: `${POST} user.id`, measured: answer.user.id, expected: `${minted.user.id} (the password account)` });
    });
    if (answer && before.json?.refresh) {
      await test.step('the password → 401', async () => {
        const r = await attempt(login(api, who.email, password));
        if (r.status !== 401 || r.json?.error !== LOGIN_FAILED) fail(lc, 'google-link', `POST /api/login/ ${who.email} after the Google sign-in`, r, `HTTP 401 "${LOGIN_FAILED}"`, '/api/login/');
      });
      await test.step('the refresh token from before → 401', async () => {
        const r = await attempt(post(api, '/token/refresh/', { refresh: before.json.refresh }));
        if (r.status !== 401) fail(lc, 'google-link', 'POST /api/token/refresh/ with the password session', r, 'HTTP 401', '/api/token/refresh/');
      });
    }
  } finally {
    await remove(api, lc, answer || minted);
  }
  await lc.done();
});

test('[LC-AUTH-GOOGLE-04] a banned account is refused on Google sign-in: 403 account_banned, no tokens', async ({ api, lc }) => {
  test.setTimeout(120_000); // two short manage.py runs
  const who = googleUser(84);
  const created = await signIn(api, lc, 'new user', who, { newAccount: true });
  if (created) {
    try {
      const err = onThrowaway(who.email, ['strikes.ban_user(user, strikes.BAN_REASON_ADMIN)']);
      if (err) lc.violation('setup', { route: ROUTE, selector: `ban ${who.email}`, measured: err, expected: 'the throwaway is banned' });
      else {
        const r = await google(api, who);
        if (r.status !== 403 || r.json?.code !== 'account_banned' || r.json?.public_id !== created.user.id || hasTokens(r)) {
          fail(lc, 'google-ban', `${POST} banned account`, r, `403 { code: "account_banned", public_id: "${created.user.id}" }, no tokens`);
        }
      }
    } finally {
      // Lifted first: deleting a banned account keeps an anonymised row.
      const err = onThrowaway(who.email, ['strikes.unban_user(user)', 'account_data.delete_account(user)']);
      if (err) lc.violation('cleanup', { route: ROUTE, selector: `delete ${who.email}`, measured: err, expected: 'the throwaway is gone' });
    }
  }
  await lc.done();
});

test('[LC-AUTH-GOOGLE-05] an expired answer, one for another app and one with a bad signature are refused: 400, no tokens, no account', async ({ api, lc }) => {
  const who = googleUser(85);
  for (const [kind, label] of [['expired', 'expired id_token'], ['wrong_audience', 'id_token for another client id'], ['wrong_key', 'id_token with a bad signature']]) {
    await test.step(`${label} → 400`, async () => {
      const r = await google(api, who, kind);
      if (r.status !== 400 || r.json?.error !== GOOGLE_FAILED || hasTokens(r)) fail(lc, 'google-verify', `${POST} ${label}`, r, `HTTP 400 "${GOOGLE_FAILED}", no tokens`);
    });
  }
  // Also proves the refusals above came from the one thing that was wrong with each answer.
  await test.step('the same identity with a valid answer → a new account: none was created before', async () => {
    await remove(api, lc, await signIn(api, lc, 'valid answer after the refused ones', who, { newAccount: true }));
  });
  await lc.done();
});

test('[LC-AUTH-GOOGLE-06] Google\'s token endpoint not answering → 400 with a message the form can show', async ({ api, lc }) => {
  const r = await google(api, googleUser(86), 'down');
  if (r.status !== 400 || r.json?.error !== GOOGLE_DOWN || hasTokens(r)) fail(lc, 'google-down', `${POST} Google not answering`, r, `HTTP 400 "${GOOGLE_DOWN}"`);
  await lc.done();
});
