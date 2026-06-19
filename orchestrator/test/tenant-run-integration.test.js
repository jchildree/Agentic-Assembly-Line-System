const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, balanceOf } = require('../wallet');

let tmpDir, runsDir, logsDir;
beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tenant-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
});

function okAdapters() {
  return {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
}

test('A: passing a tenantContext (no walletConfig) does not change the run outcome', async () => {
  const tenantContext = createTenantContext('tenant-a');
  const result = await executeRun({
    runId: 'run-a01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir, tenantContext
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});
