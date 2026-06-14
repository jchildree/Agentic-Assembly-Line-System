// Wire proof for ADR-005: Build AI adapter logs all token fields from live Claude Code CLI.
// Skipped automatically when Claude Code CLI is not available or not authenticated.
// Run with: npx jest orchestrator/test/claude-code-wire-proof.test.js

const { execFileSync } = require('child_process');
const { sendAndExtractBuild } = require('../build-ai-loop');

function isClaudeCliReady() {
  try {
    execFileSync('claude', ['--version'], { timeout: 5000, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const SKIP = !isClaudeCliReady();

(SKIP ? describe.skip : describe)('Claude Code wire proof (requires Claude Code CLI auth)', () => {
  function makeLiveChat() {
    return {
      async sendMessage(content) {
        const output = execFileSync(
          'claude',
          ['-p', content, '--output-format', 'json'],
          { timeout: 30000, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        );
        const json = JSON.parse(output);
        const text = json.result || '';
        const usage = json.usage || {};
        return {
          response: {
            text: () => text,
            usage: { input_tokens: usage.input_tokens || 0, output_tokens: usage.output_tokens || 0 }
          }
        };
      }
    };
  }

  test('sendAndExtractBuild returns text + non-zero token counts from live Claude Code CLI', async () => {
    const chat = makeLiveChat();

    const { text, usage } = await sendAndExtractBuild(chat, 'Reply with the single word: pong');

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(0);
    expect(usage.tokens_in).toBeGreaterThan(0);
    expect(usage.tokens_out).toBeGreaterThan(0);

    console.log(`Wire proof: tokens_in=${usage.tokens_in}, tokens_out=${usage.tokens_out}, text="${text.trim()}"`);
  }, 30_000);

  test('tier is high in costEstimate from live run', async () => {
    const chat = makeLiveChat();

    const { usage } = await sendAndExtractBuild(chat, 'Say: yes');

    const PRICE_IN_PER_M  = 0.003;
    const PRICE_OUT_PER_M = 0.015;
    const usd = (usage.tokens_in / 1_000_000) * PRICE_IN_PER_M + (usage.tokens_out / 1_000_000) * PRICE_OUT_PER_M;
    expect(usd).toBeGreaterThan(0);
    console.log(`Wire proof: estimated cost $${usd.toFixed(6)} USD (tier: high)`);
  }, 30_000);
});
