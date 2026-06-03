const OpenAI = require('openai');
const { createChatInterface } = require('../qa-ai');
const { costUsd } = require('../../config/pricing');

const SKIP = !process.env.OPENAI_API_KEY;

(SKIP ? describe.skip : describe)('QA AI wire proof (requires OPENAI_API_KEY)', () => {
  function makeLiveChat() {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    return createChatInterface(client, model);
  }

  test('sendMessage returns text + non-zero token counts from live OpenAI API', async () => {
    const chat = makeLiveChat();
    const result = await chat.sendMessage('Reply with the single word: pong');
    const text = result.response.text();
    const usage = result.response.usage;

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(0);
    expect(usage.input_tokens).toBeGreaterThan(0);
    expect(usage.output_tokens).toBeGreaterThan(0);

    console.log(`Wire proof: input_tokens=${usage.input_tokens}, output_tokens=${usage.output_tokens}, text="${text.trim()}"`);
  }, 30_000);

  test('usage fields map correctly from OpenAI prompt_tokens/completion_tokens', async () => {
    const chat = makeLiveChat();
    const result = await chat.sendMessage('Say: yes');
    const usage = result.response.usage;

    expect(typeof usage.input_tokens).toBe('number');
    expect(typeof usage.output_tokens).toBe('number');
    expect(usage.input_tokens).toBeGreaterThan(0);
    expect(usage.output_tokens).toBeGreaterThan(0);

    const usd = costUsd('openai', { tokens_in: usage.input_tokens, tokens_out: usage.output_tokens });
    expect(usd).toBeGreaterThan(0);
    console.log(`Wire proof: estimated cost $${usd.toFixed(6)} USD`);
  }, 30_000);
});
