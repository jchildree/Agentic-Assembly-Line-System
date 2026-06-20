'use strict';

// ADR-023 app-composition convenience: build a REAL gateway adapter from real
// clients in one call. The gateway seam (gateway.js) is unchanged and still
// takes injected clients; this just assembles the production wiring (LiteLLM
// over HTTP + GCP Secret Manager) behind it.

const { createGatewayAdapter } = require('./gateway');
const { createLiteLLMClient } = require('./litellm-client');
const { createGcpSecretClient } = require('./gcp-secret-client');

function createRealGatewayAdapter({ litellm, secret, bufferUsd } = {}) {
  const litellmClient = createLiteLLMClient(litellm || {});
  const secretClient = createGcpSecretClient(secret && secret.smClient, secret || {});
  return createGatewayAdapter(litellmClient, secretClient, { bufferUsd });
}

module.exports = { createRealGatewayAdapter };
