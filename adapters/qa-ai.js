const { runQAAI } = require('../orchestrator/qa-ai-loop');
const { appendEntry } = require('../orchestrator/staging-list');
const handoverProducer = require('../orchestrator/handover-producer');

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault' }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY env var required for QA AI adapter');

  if (handoverFilePath) {
    appendEntry(vaultRoot, projectSlug, `build-handover: ${handoverFilePath}`);
  }

  const chat = {
    sendMessage: async () => ({
      response: {
        text: () => JSON.stringify({ action: 'qa-approved', findings: [], open_issues: [], summary: 'Stub QA approval.' }),
        usage: { input_tokens: 0, output_tokens: 0 }
      }
    })
  };

  return runQAAI({ chat, projectSlug, vaultRoot, handoverProducer, runId, buildHandoverPath: handoverFilePath });
}

module.exports = { runAgent };
