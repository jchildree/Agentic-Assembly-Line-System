'use strict';

// ADR-023 Provider Key Custody and Gateway Indirection -- thin adapter seam.
// Wraps an injected LiteLLM-shaped client and an injected secret-manager-shaped
// client. No business logic, no money decisions. Real provider keys are read
// from the secret client and handed to the gateway server-side; they never
// cross this seam back out to a caller.

const { createTenantContext } = require('../orchestrator/tenant-scope');

// Redact bearer tokens and provider key patterns from a log line. Pure.
function scrubSecrets(line) {
  if (typeof line !== 'string') return line;
  return line
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/(Authorization:\s*)[^\s]+/gi, '$1[REDACTED]');
}

function createGatewayAdapter(litellmClient, secretClient, options = {}) {
  if (!litellmClient) throw new Error('litellmClient is required (injected LiteLLM-shaped object)');
  if (!secretClient) throw new Error('secretClient is required (injected secret-manager-shaped object)');

  // Mint a per-tenant virtual key. Tenant scope is re-validated via the single
  // source of truth (ADR-021): a missing / unsafe tenant fails closed. Returns
  // ONLY the virtual key -- the real provider key is never returned.
  async function mintVirtualKey(tenantContext, { budgetUsd } = {}) {
    const tenantId = createTenantContext(tenantContext && tenantContext.tenantId).tenantId;
    const minted = await litellmClient.generateKey({ keyAlias: tenantId, maxBudget: budgetUsd });
    return { virtualKey: minted.key, tenantId };
  }

  // Pass a chat-completion through the gateway using the tenant's VIRTUAL key.
  // The real provider key is swapped in server-side by LiteLLM; it never appears
  // here. A budget refusal from the gateway propagates unchanged (fail closed).
  async function chatCompletion(virtualKey, payload) {
    return litellmClient.chat.completions.create({ ...payload, apiKey: virtualKey });
  }

  // Re-sync the gateway key budget to (balance + tight buffer) after a top-up
  // (ADR-023 second spend ceiling). The buffer comes from options, default 0.
  async function resyncBudget(virtualKey, balanceUsd) {
    const bufferUsd = Number(options.bufferUsd) || 0;
    return litellmClient.updateKey({ key: virtualKey, maxBudget: balanceUsd + bufferUsd });
  }

  return { mintVirtualKey, chatCompletion, resyncBudget, options };
}

module.exports = { scrubSecrets, createGatewayAdapter };
