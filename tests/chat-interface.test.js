'use strict';

const { validateChatInterface } = require('../adapters/chat-interface');

describe('validateChatInterface', () => {
  it('passes when sendMessage is present', () => {
    expect(() => validateChatInterface({ sendMessage: async () => {} })).not.toThrow();
  });

  it('throws when sendMessage is missing', () => {
    expect(() => validateChatInterface({}))
      .toThrow('Chat interface missing required method: sendMessage');
  });

  it('throws when chat is null', () => {
    expect(() => validateChatInterface(null))
      .toThrow('Chat interface missing required method: sendMessage');
  });

  it('throws when chat is undefined', () => {
    expect(() => validateChatInterface(undefined))
      .toThrow('Chat interface missing required method: sendMessage');
  });

  it('throws when a required extra method is missing', () => {
    const chat = { sendMessage: async () => {} };
    expect(() => validateChatInterface(chat, { requires: ['compress'] }))
      .toThrow('Chat interface missing required method: compress');
  });

  it('passes when all required extra methods are present', () => {
    const chat = { sendMessage: async () => {}, compress: () => {} };
    expect(() => validateChatInterface(chat, { requires: ['compress'] })).not.toThrow();
  });

  it('passes with empty requires array', () => {
    expect(() => validateChatInterface({ sendMessage: async () => {} }, { requires: [] }))
      .not.toThrow();
  });
});
