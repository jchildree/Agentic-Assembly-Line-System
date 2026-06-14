const { runWithRetry } = require('./base-adapter');

const STALL_TIMEOUT_MS = 5 * 60 * 1000;

function createRetryChatInterface(callFn, opts) {
  const {
    stall = STALL_TIMEOUT_MS,
    extractText,
    extractUsage,
    exhaustedMessage = 'API retries exhausted',
    systemMessage,
    onCompress,
    logRetry = null,
    retryOptions = {}
  } = opts;

  const history = [];

  if (systemMessage) {
    history.push(systemMessage);
  }

  return {
    async sendMessage(content) {
      history.push({ role: 'user', content });
      const result = await runWithRetry(async () => {
        let stallTimer;
        const stallPromise = new Promise((_, reject) => {
          stallTimer = setTimeout(() => {
            const err = new Error(`Provider stall: no response after ${stall / 1000}s`);
            err.code = 'STALL';
            reject(err);
          }, stall);
        });
        try {
          const response = await Promise.race([callFn(history), stallPromise]);
          clearTimeout(stallTimer);
          if (response && response.status === 'RETRYABLE') return response;
          const text = extractText(response);
          const usage = extractUsage(response);
          return { status: 'OK', text, usage };
        } catch (err) {
          clearTimeout(stallTimer);
          const s = err.status || err.statusCode;
          if (s === 401 || s === 403) throw err;
          if (s === 429 || (s >= 500 && s < 600)) return { status: 'RETRYABLE', statusCode: s };
          throw err;
        }
      }, { onRetry: logRetry, ...retryOptions });
      if (result.status === 'ERROR') {
        const err = new Error(exhaustedMessage);
        err.code = 'RETRY_EXHAUSTED';
        throw err;
      }
      history.push({ role: 'assistant', content: result.text });
      return { response: { text: () => result.text, usage: result.usage } };
    },
    ...(onCompress ? { compress: (summaryText) => onCompress(history, summaryText) } : {})
  };
}

module.exports = { createRetryChatInterface, STALL_TIMEOUT_MS };
