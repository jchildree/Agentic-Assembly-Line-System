'use strict';

// ADR-023 real GCP Secret Manager wrapper. Wraps an INJECTED
// SecretManagerServiceClient (the @google-cloud/secret-manager SDK instance,
// added at app composition via workload identity -- NOT a dependency here, so
// tests pass a mock). This is the only path to a real provider key: keys are
// read from Secret Manager at runtime, never from .env / DB / client / logs.

function createGcpSecretClient(smClient, { projectId } = {}) {
  if (!smClient || typeof smClient.accessSecretVersion !== 'function') {
    throw new Error('smClient is required (a SecretManagerServiceClient with accessSecretVersion)');
  }
  if (typeof projectId !== 'string' || !projectId) {
    throw new Error('projectId is required');
  }

  // Accept a bare secret id ("anthropic-key") or an already-qualified resource
  // path; default to the latest version.
  function resourceName(name) {
    if (typeof name !== 'string' || name.length === 0) throw new Error('secret name is required');
    if (name.startsWith('projects/')) return name;
    return 'projects/' + projectId + '/secrets/' + name + '/versions/latest';
  }

  return {
    async access(name) {
      // gax convention: accessSecretVersion resolves to [response, ...].
      const [version] = await smClient.accessSecretVersion({ name: resourceName(name) });
      const data = version && version.payload && version.payload.data;
      if (data == null) throw new Error('secret has no payload: ' + name);
      return Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    },
  };
}

module.exports = { createGcpSecretClient };
