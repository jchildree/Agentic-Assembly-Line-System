'use strict';

// ADR-021/022 Phase 10 Task 7 -- backend API router for the web surface.
// Framework-agnostic: maps the exact routes the web client (app/src/api/
// backendClient.js) calls to injected service functions. Every request is
// authenticated via the injected `authenticate` fn (the real one is
// createJwtAuthenticator from jwt-verify.js) BEFORE any dispatch -- the
// tenantContext comes from the verified token, never from a request parameter
// (ADR-021). The express/http server, raw-body parsing, and service wiring are
// app composition; this is the reviewable, testable seam.
//
// handle({ method, path, headers, body }) -> { status, body }
//   401 -> missing/invalid token (fail closed, no service is called)
//   404 -> unknown route
//   500 -> a service threw
//   200 -> handled

const SERVICE_OPS = ['getWallet', 'startRun', 'getRun', 'resumeRun', 'listRuns', 'createTopUp'];

function createApiRouter({ authenticate, services } = {}) {
  if (typeof authenticate !== 'function') {
    throw new Error('authenticate is required (token -> { tenantContext })');
  }
  if (!services || SERVICE_OPS.some(op => typeof services[op] !== 'function')) {
    throw new Error('services must provide: ' + SERVICE_OPS.join(', '));
  }

  function bearer(headers) {
    const h = headers.authorization || headers.Authorization || '';
    return h.startsWith('Bearer ') ? h.slice(7) : '';
  }

  const ok = (body) => ({ status: 200, body });

  return async function handle({ method, path, headers = {}, body = {} } = {}) {
    // Authenticate first; a failed/missing token fails closed before any work.
    let tenantContext;
    try {
      const result = await authenticate(bearer(headers));
      tenantContext = result.tenantContext;
    } catch (err) {
      return { status: 401, body: { error: 'unauthorized' } };
    }

    try {
      if (method === 'GET' && path === '/wallet') return ok(await services.getWallet(tenantContext));
      if (method === 'POST' && path === '/runs') return ok(await services.startRun(tenantContext, body));
      if (method === 'GET' && path === '/runs') return ok(await services.listRuns(tenantContext));
      if (method === 'POST' && path === '/wallet/topup') return ok(await services.createTopUp(tenantContext, body));

      const m = path.match(/^\/runs\/([^/]+)(\/resume)?$/);
      if (m) {
        const runId = decodeURIComponent(m[1]);
        if (m[2] && method === 'POST') return ok(await services.resumeRun(tenantContext, runId));
        if (!m[2] && method === 'GET') return ok(await services.getRun(tenantContext, runId));
      }

      return { status: 404, body: { error: 'not found', method, path } };
    } catch (err) {
      if (err && err.expose === true && Number.isInteger(err.status)) {
        return { status: err.status, body: { error: err.message } };
      }
      console.error('[AAL] route error:', err);
      return { status: 500, body: { error: 'internal' } };
    }
  };
}

module.exports = { createApiRouter };
