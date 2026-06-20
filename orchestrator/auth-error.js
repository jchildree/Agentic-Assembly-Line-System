'use strict';

const AUTH_STATUS = new Set([401, 403]);

// Auth phrases only. Bare "401"/"403" are deliberately NOT matched here -- they
// would false-match arbitrary CLI/stdout text (e.g. a port or token count); the
// numeric check above handles real SDK status codes.
const AUTH_MESSAGE_RE = new RegExp(
  [
    'invalid x-api-key',
    'invalid api key',
    'api key not valid',
    'incorrect api key',
    'authentication error',
    'authentication_error',
    'unauthorized',
    'please run\\s+/?login',
    'oauth token (?:has )?expired',
    'not authenticated',
    'credentials? (?:are )?(?:invalid|missing)',
    'credit balance is too low'
  ].join('|'),
  'i'
);

function isAuthError(err) {
  if (!err) return false;
  const status = err.status != null ? err.status
    : err.statusCode != null ? err.statusCode
    : (err.response && err.response.status);
  if (AUTH_STATUS.has(Number(status))) return true;
  const msg = typeof err.message === 'string' ? err.message : String(err);
  return AUTH_MESSAGE_RE.test(msg);
}

module.exports = { isAuthError, AUTH_MESSAGE_RE };
