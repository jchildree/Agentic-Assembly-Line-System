const { envelopeRoutesToQa } = require('../media-classify');
const { runQAMedia } = require('../qa-media-loop');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('an image envelope routes to QA and runQAMedia approves to uat-create', async () => {
  const envelope = { product_type: 'image', acceptance_criteria: [{ id: 'AC-03-01', description: 'A logo.' }] };
  expect(envelopeRoutesToQa(envelope)).toBe(true);

  const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-int-vault-'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-int-work-'));

  const chat = { sendMessage: jest.fn().mockResolvedValue({
    response: { text: () => JSON.stringify({ action: 'qa-image', prompt: 'a clean logo', size: '1024x1024', n: 1 }), usage: { input_tokens: 10, output_tokens: 5 } }
  }) };
  const generateImages = jest.fn().mockResolvedValue({ images: [{ buffer: Buffer.from([7]), ext: 'png' }], costUsd: 0.04 });
  const handoverProducer = require('../handover-producer');

  const result = await runQAMedia({
    chat, generateImages, projectSlug: 'proj', vaultRoot, handoverProducer,
    runId: 'run-int-01', productType: 'image',
    acceptanceCriteria: envelope.acceptance_criteria, requestSummary: 'logo please',
    workDir, imageModel: 'gpt-image-2.5-sunburst'
  });

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(fs.existsSync(result.reportFilePath)).toBe(true);
  const written = fs.readFileSync(result.reportFilePath, 'utf8');
  expect(written).toContain('to_agent: uat-create');
});
