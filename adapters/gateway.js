'use strict';

// ADR-023 Provider Key Custody and Gateway Indirection -- thin adapter seam.
// Wraps an injected LiteLLM-shaped client and an injected secret-manager-shaped
// client. No business logic, no money decisions. Real provider keys are read
// from the secret client and handed to the gateway server-side; they never
// cross this seam back out to a caller.

const { createTenantContext } = require('../orchestrator/tenant-scope');

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function requireString(value, name) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(name + ' is required (non-empty string)');
  }
}

// Redact bearer tokens and provider key patterns from a log line. Pure. Covers
// Bearer/Authorization headers, OpenAI/Anthropic sk- keys, Google AIza keys,
// and api_key= query-string / api_key: body forms.
function scrubSecrets(line) {
  if (typeof line !== 'string') return line;
  return line
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/AIza[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/(api[_-]?key["'\s]*[:=]\s*["']?)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(Authorization:\s*)[^\s]+/gi, '$1[REDACTED]');
}

function createGatewayAdapter(litellmClient, options = {}) {
  if (!litellmClient) throw new Error('litellmClient is required (injected LiteLLM-shaped object)');

  // Mint a per-tenant virtual key. Only the incoming tenantId is extracted and
  // re-validated through the single source of truth (ADR-021), createTenantContext
  // -- the rest of the supplied context object is discarded, so a forged
  // scopedPath cannot influence anything and a missing / unsafe tenant fails
  // closed. Returns ONLY the virtual key -- the real provider key is never
  // returned.
  async function mintVirtualKey(tenantContext, { budgetUsd } = {}) {
    const tenantId = createTenantContext(tenantContext && tenantContext.tenantId).tenantId;
    if (!isFiniteNumber(budgetUsd) || budgetUsd < 0) {
      throw new Error('budgetUsd must be a finite number >= 0');
    }
    const minted = await litellmClient.generateKey({ keyAlias: tenantId, maxBudget: budgetUsd });
    return { virtualKey: minted.key, tenantId };
  }

  // Pass a chat-completion through the gateway using the tenant's VIRTUAL key.
  // Any apiKey on the caller's payload is stripped FIRST so the virtual key is
  // the only one that can be sent -- the no-real-key-out invariant does not
  // depend on object-literal property ordering. The real provider key is
  // swapped in server-side by LiteLLM; it never appears here. A budget refusal
  // from the gateway propagates unchanged (fail closed).
  async function chatCompletion(virtualKey, payload) {
    requireString(virtualKey, 'virtualKey');
    // Drop any caller-supplied apiKey before spreading (named _drop, discarded).
    const { apiKey: _drop, ...safePayload } = payload || {};
    return litellmClient.chat.completions.create({ ...safePayload, apiKey: virtualKey });
  }

  // Re-sync the gateway key budget to (balance + tight buffer) after a top-up
  // (ADR-023 second spend ceiling). The buffer comes from options, default 0.
  async function resyncBudget(virtualKey, balanceUsd) {
    requireString(virtualKey, 'virtualKey');
    if (!isFiniteNumber(balanceUsd) || balanceUsd < 0) {
      throw new Error('balanceUsd must be a finite number >= 0');
    }
    const bufferUsd = Number(options.bufferUsd) || 0;
    return litellmClient.updateKey({ key: virtualKey, maxBudget: balanceUsd + bufferUsd });
  }

  return { mintVirtualKey, chatCompletion, resyncBudget, options };
}

function createLiteLLMClient(gatewayUrl, masterKey) {
  async function httpPost(path, body, authKey) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const res = await fetch(gatewayUrl + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + (authKey || masterKey),
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        const err = await res.text().catch(() => String(res.status));
        throw new Error('LiteLLM ' + path + ' failed: ' + err);
      }
      return res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function generateKey({ keyAlias, maxBudget }) {
    return httpPost('/key/generate', { key_alias: keyAlias, user_id: keyAlias, max_budget: maxBudget });
  }

  async function updateKey({ key, maxBudget }) {
    return httpPost('/key/update', { key, max_budget: maxBudget });
  }

  const chat = {
    completions: {
      async create(payload) {
        const { apiKey, ...rest } = payload;
        return httpPost('/chat/completions', rest, apiKey);
      },
    },
  };

  return { generateKey, updateKey, chat };
}

module.exports = { scrubSecrets, createGatewayAdapter, createLiteLLMClient };
