// The authorization code of the check stack's Google stand-in (djsettings/google_standin.py, which documents the cases):
// what the browser would get from Google's window, carrying the identity Google should "answer" with.
// Only the local check stack accepts it; the real Google refuses it like any unknown code.

/** case: 'ok' | 'expired' | 'wrong_audience' | 'wrong_key' | 'down'. `email` must end in @uicheck.test. */
export const standInCode = ({ sub, email, name = '', case: kind = 'ok' }) =>
  `sq-standin.${Buffer.from(JSON.stringify({ sub, email, name, case: kind })).toString('base64url')}`;
