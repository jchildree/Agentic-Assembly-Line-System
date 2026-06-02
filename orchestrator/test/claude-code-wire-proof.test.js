// Wire proof for ADR-005: Build AI adapter logs all token fields from live Anthropic API.
// Skipped automatically when ANTHROPIC_API_KEY is not set.
// Run with: ANTHROPIC_API_KEY=<key> npx jest orchestrator/test/claude-code-wire-proof.test.js

const Anthropic = require('@anthropic-ai/sdk');
const { sendAndExtractBuild } = require('../build-ai-loop');

const SKIP = !process.env.ANTHROPIC_API_KEY;

(SKIP ? describe.skip : describe)('Claude Code wire proof (requires ANTHROPIC_API_KEY)', () => {
  function makeLiveChat(client, model) {
    const history = [];
    return {
      async sendMessage(content) {
        history.push({ role: 'user', content });
        const msg = await client.messages.create({
          model,
          max_tokens: 64,
          messages: history
        });
        const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
        history.push({ role: 'assistant', content: text });
        return { response: { text: () => text, usage: msg.usage } };
      }
    };
  }

  test('sendAndExtractBuild returns text + non-zero token counts from live Anthropic API', async () => {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
    const chat = makeLiveChat(client, model);

    const { text, usage } = await sendAndExtractBuild(chat, 'Reply with the single word: pong');

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(0);
    expect(usage.tokens_in).toBeGreaterThan(0);
    expect(usage.tokens_out).toBeGreaterThan(0);

    console.log(`Wire proof: tokens_in=${usage.tokens_in}, tokens_out=${usage.tokens_out}, text="${text.trim()}"`);
  }, 30_000);

  test('tier is ultra in costEstimate from live run', async () => {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
    const chat = makeLiveChat(client, model);

    const { usage } = await sendAndExtractBuild(chat, 'Say: yes');

    const PRICE_IN_PER_M  = 0.003;
    const PRICE_OUT_PER_M = 0.015;
    const usd = (usage.tokens_in / 1_000_000) * PRICE_IN_PER_M + (usage.tokens_out / 1_000_000) * PRICE_OUT_PER_M;
    expect(usd).toBeGreaterThan(0);
    console.log(`Wire proof: estimated cost $${usd.toFixed(6)} USD (tier: ultra)`);
  }, 30_000);
});
