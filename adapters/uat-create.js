'use strict';

const { runUATCreate } = require('../orchestrator/uat-create-loop');
const handoverProducer = require('../orchestrator/handover-producer');
const sorter = require('../orchestrator/sorter');

async function runAgent({ handoverFilePath, runId, agentId, projectSlug = 'default', vaultRoot = 'vault' }) {
  return runUATCreate({
    qaHandoverPath: handoverFilePath,
    projectSlug,
    vaultRoot,
    handoverProducer,
    sorter,
    runId
  });
}

module.exports = { runAgent };
