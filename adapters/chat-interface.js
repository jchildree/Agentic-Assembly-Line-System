'use strict';

/**
 * @typedef {Object} ChatInterface
 * @property {function(string): Promise<{response: {text: function(): string, usage: object}}>} sendMessage
 * @property {function(string): void} [compress] - optional; required for Build AI context management
 */

/**
 * Validates that `chat` satisfies the Chat interface.
 * Always requires `sendMessage`. Pass `requires: ['compress']` for Build AI loops.
 * Throws with a descriptive message naming the missing method.
 *
 * @param {object} chat
 * @param {{ requires?: string[] }} [opts]
 */
function validateChatInterface(chat, opts = {}) {
  if (chat == null || typeof chat !== 'object') {
    throw new Error('Chat interface missing required method: sendMessage');
  }
  const required = ['sendMessage', ...(opts.requires || [])];
  for (const method of required) {
    if (typeof chat[method] !== 'function') {
      throw new Error(`Chat interface missing required method: ${method}`);
    }
  }
}

module.exports = { validateChatInterface };
