const fs = require('fs');
const os = require('os');
const path = require('path');
const { runQAMedia } = require('../qa-media-loop');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeChat(responseText) {
  return {
    sendMessage: jest.fn().mockResolvedValue({
      response: { text: () => responseText, usage: { input_tokens: 30, output_tokens: 12 } }
    })
  };
}

function makeImageGen(buffers) {
  return jest.fn().mockResolvedValue({
    images: buffers.map(b => ({ buffer: b, ext: 'png' })),
    costUsd: 0.04 * buffers.length
  });
}

function makeProducer() {
  return {
    writeHandover: jest.fn().mockImplementation(({ outPath }) => {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, '---\nfrom_agent: qa-ai\n---\nbody', 'utf8');
      return outPath;
    }),
    buildOutPath: jest.fn().mockImplementation((vaultRoot, slug, from, to, runId) =>
      path.join(vaultRoot, slug, 'handover', `PHASE-05-${from.toUpperCase()}-TO-${to.toUpperCase()}-${runId}.md`)
    ),
    buildEnvelope: jest.fn().mockImplementation((opts) => ({
      run_id: opts.runId, from_agent: opts.fromAgent, to_agent: opts.toAgent,
      status: opts.status || 'READY', source_files: opts.sourceFiles || [],
      acceptance_criteria: opts.acceptanceCriteria || [], blockers: opts.blockers || [],
      product_type: opts.productType, producer_cost_estimate_usd: opts.costEstimateUsd || 0
    })),
    pinSourceFiles: jest.fn().mockImplementation((relativePaths) =>
      relativePaths.map(p => ({ path: p, sha256: 'deadbeef' }))
    )
  };
}

const baseArgs = (over) => ({
  chat: makeChat(JSON.stringify({ action: 'qa-image', prompt: 'a blue logo on white', size: '1024x1024', n: 1 })),
  generateImages: makeImageGen([Buffer.from([9, 9, 9])]),
  projectSlug: 'proj',
  vaultRoot: tmpDir('qa-media-vault-'),
  handoverProducer: makeProducer(),
  runId: 'run-img-01',
  productType: 'image',
  acceptanceCriteria: [{ id: 'AC-03-01', description: 'A blue company logo on a white background.' }],
  requestSummary: 'Make a blue logo.',
  workDir: tmpDir('qa-media-work-'),
  imageModel: 'gpt-image-2.5-sunburst',
  ...over
});

test('generates an image, writes it to workDir, and approves to uat-create', async () => {
  const args = baseArgs();
  const result = await runQAMedia(args);

  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('READY');
  expect(args.generateImages).toHaveBeenCalledTimes(1);

  const mediaDir = path.join(args.workDir, 'media');
  const written = fs.readdirSync(mediaDir);
  expect(written).toHaveLength(1);
  expect(written[0]).toMatch(/\.png$/);

  const { envelope } = args.handoverProducer.writeHandover.mock.calls[0][0];
  expect(envelope.to_agent).toBe('uat-create');
  expect(envelope.status).toBe('READY');
  expect(envelope.source_files).toHaveLength(1);

  expect(result.costEstimate.image_usd).toBeCloseTo(0.04, 5);
  expect(result.costEstimate.provider).toBe('openai');
});

test('sends the request description to the model as the primary source of truth', async () => {
  const args = baseArgs({
    requestSummary: 'a cartoon hamburger with a smiling face, flat vector style'
  });
  await runQAMedia(args);
  const promptSent = args.chat.sendMessage.mock.calls[0][0];
  expect(promptSent).toContain('a cartoon hamburger with a smiling face, flat vector style');
  expect(promptSent).toContain('primary source of truth');
});

test('requests n images and writes all of them', async () => {
  const args = baseArgs({
    chat: makeChat(JSON.stringify({ action: 'qa-image', prompt: 'icon set', size: '1024x1024', n: 3 })),
    generateImages: makeImageGen([Buffer.from([1]), Buffer.from([2]), Buffer.from([3])])
  });
  const result = await runQAMedia(args);
  expect(result.envelopeStatus).toBe('READY');
  expect(fs.readdirSync(path.join(args.workDir, 'media'))).toHaveLength(3);
});

test('falls back to RETURNED to input-ai when no workDir is provided', async () => {
  const args = baseArgs({ workDir: null });
  const result = await runQAMedia(args);
  expect(result.status).toBe('OK');
  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = args.handoverProducer.writeHandover.mock.calls[0][0];
  expect(envelope.to_agent).toBe('input-ai');
  expect(args.generateImages).not.toHaveBeenCalled();
});

test('falls back to RETURNED when the model does not emit a qa-image signal', async () => {
  const args = baseArgs({ chat: makeChat('I cannot do that.') });
  const result = await runQAMedia(args);
  expect(result.envelopeStatus).toBe('RETURNED');
  expect(args.generateImages).not.toHaveBeenCalled();
});

test('falls back to RETURNED when image generation throws', async () => {
  const args = baseArgs({
    generateImages: jest.fn().mockRejectedValue(new Error('content policy violation'))
  });
  const result = await runQAMedia(args);
  expect(result.envelopeStatus).toBe('RETURNED');
  const { envelope } = args.handoverProducer.writeHandover.mock.calls[0][0];
  expect(envelope.blockers.join(' ')).toContain('content policy violation');
});

test('source_files paths use forward slashes regardless of platform', async () => {
  const args = baseArgs();
  await runQAMedia(args);
  const pinned = args.handoverProducer.pinSourceFiles.mock.calls[0][0];
  expect(pinned[0]).toBe('media/qa-run-img-01-1.png');
  expect(pinned[0]).not.toContain('\\');
});

test('gif product records the still-frame limitation as an open issue', async () => {
  const args = baseArgs({ productType: 'gif' });
  const result = await runQAMedia(args);
  expect(result.envelopeStatus).toBe('READY');
  const reportPath = path.join(args.vaultRoot, 'proj', 'docs', 'qa-report-run-img-01.html');
  expect(fs.readFileSync(reportPath, 'utf8')).toContain('single still frame');
});
