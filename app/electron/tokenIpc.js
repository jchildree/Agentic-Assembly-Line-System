'use strict';

// Q12 IPC token contract. The main process owns the refresh token (keychain.js);
// the renderer receives ONLY a short-lived JWT + its expiry over this channel.
// Channel name: 'auth:getToken' (ipcMain.handle in main, ipcRenderer.invoke in
// renderer) -- registered at app composition.

const CHANNEL = 'auth:getToken';

// Strip everything except the JWT and its expiry before sending to the renderer.
// Fail closed if there is no JWT -- a failed upstream token fetch must not hand
// the renderer a hollow { jwt: undefined } object that passes a typeof check.
function shapeRendererToken({ jwt, expiresAt } = {}) {
  if (typeof jwt !== 'string' || jwt.length === 0) {
    throw new Error('shapeRendererToken requires a non-empty jwt');
  }
  return { jwt, expiresAt };
}

const { SECURE_STORAGE_UNAVAILABLE } = require('./fileKeytar');

function toUserError(err) {
  const code = err && err.code === SECURE_STORAGE_UNAVAILABLE ? SECURE_STORAGE_UNAVAILABLE : 'ERROR';
  return { ok: false, code, error: (err && err.message) || 'Unknown error' };
}

module.exports = { shapeRendererToken, toUserError, CHANNEL };
