'use strict';

// An error whose message is safe to show the client. Anything that is NOT an
// HttpError is treated as internal: logged server-side, never echoed.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.expose = true;
  }
}

module.exports = { HttpError };
