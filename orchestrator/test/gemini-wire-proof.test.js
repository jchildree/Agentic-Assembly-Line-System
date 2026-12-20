const { GoogleGenerativeAI } = require('@google/generative-ai');
const { sendAndExtract } = require('../input-ai-loop');
const { costUsd } = require('../../config/pricing');

const SKIP = !process.env.GEMINI_API_KEY;

(SKIP ? describe.skip : describe)('Gemini wire proof (requires GEMINI_API_KEY)', () => {
  test('sendAndExtract returns text + non-zero token counts from live Gemini API', async () => {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({
      model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
      systemInstruction: 'You are a test assistant. Respond briefly.'
    });
    const chat = model.startChat({ history: [] });

    const { text, usage } = await sendAndExtract(chat, 'Reply with the single word: pong');

    expect(typeof text).toBe('string');
    expect(text.length).toBeGreaterThan(0);
    expect(usage.tokens_in).toBeGreaterThan(0);
    expect(usage.tokens_out).toBeGreaterThan(0);

    console.log(`Wire proof: tokens_in=${usage.tokens_in}, tokens_out=${usage.tokens_out}, text="${text.trim()}"`);
  }, 30_000);

  test('costUsd is positive for a real API call', async () => {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite' });
    const chat = model.startChat({ history: [] });

    const { usage } = await sendAndExtract(chat, 'Say: yes');
    const usd = costUsd('gemini', usage);
    expect(usd).toBeGreaterThan(0);
    console.log(`Wire proof: estimated cost $${usd.toFixed(6)} USD`);
  }, 30_000);
});
