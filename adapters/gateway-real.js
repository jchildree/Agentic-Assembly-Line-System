'use strict';

const { createGatewayAdapter } = require('./gateway');
const { createLiteLLMClient } = require('./litellm-client');

function createRealGatewayAdapter({ litellm, bufferUsd } = {}) {
  const litellmClient = createLiteLLMClient(litellm || {});
  return createGatewayAdapter(litellmClient, { bufferUsd });
}

module.exports = { createRealGatewayAdapter };
