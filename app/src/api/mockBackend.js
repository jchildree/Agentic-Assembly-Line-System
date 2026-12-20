// Q9 web-surface MOCK backend -- a fetch-shaped function with in-memory state,
// for manual verification of the dashboard without a real server. It satisfies
// the same routes createBackendClient calls (/wallet, /runs, /runs/:id,
// /runs/:id/resume, /wallet/topup). A run advances ONE phase per getRun poll so
// the live 4-phase bar and burn-down are observable; a per-run cost cap pauses
// the run at a phase boundary (set a low cap to see Resume).

// ESM exports (browser-safe); babel down-compiles to CommonJS for the tests.
export const PHASES = ['INPUT_RUNNING', 'BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING'];
// Cost charged when each phase completes (sums to 4.50).
export const PHASE_COST = [1.0, 2.0, 1.0, 0.5];

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function jsonResponse(body, status = 200) {
  return { ok: status < 400, status, json: async () => body };
}

export function createMockBackend(initial = {}) {
  const state = {
    balanceUsd: initial.balanceUsd != null ? initial.balanceUsd : 42.18,
    avgRunCostUsd: initial.avgRunCostUsd != null ? initial.avgRunCostUsd : 4.5,
    runs: new Map(),
    seq: 0,
  };

  function runView(run) {
    const running = run.idx < PHASES.length && !run.done;
    return {
      runId: run.id,
      state: run.done ? 'OWNER_UAT' : PHASES[run.idx],
      spentUsd: round2(run.spentUsd),
      capUsd: run.capUsd,
      paused: run.paused,
      pauseReason: run.paused ? 'cap_would_exceed' : null,
      artifacts: run.done ? ['handover.md', 'build.zip'] : [],
      running,
    };
  }

  // Advance the run one phase, honoring the per-run cap (predictive pause).
  function advance(run) {
    if (run.done || run.paused) return;
    const cost = PHASE_COST[run.idx];
    if (!run.skipCapOnce && run.spentUsd + cost > run.capUsd) {
      run.paused = true;
      return;
    }
    run.skipCapOnce = false;
    run.spentUsd += cost;
    state.balanceUsd = round2(state.balanceUsd - cost);
    run.idx += 1;
    if (run.idx >= PHASES.length) run.done = true;
  }

  async function fetch(url, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    const path = new URL(url).pathname;
    const body = opts.body ? JSON.parse(opts.body) : {};

    if (path === '/wallet' && method === 'GET') {
      return jsonResponse({ balanceUsd: round2(state.balanceUsd), avgRunCostUsd: state.avgRunCostUsd });
    }

    if (path === '/wallet/topup' && method === 'POST') {
      state.balanceUsd = round2(state.balanceUsd + (Number(body.amountUsd) || 0));
      return jsonResponse({ balanceUsd: round2(state.balanceUsd), url: 'https://checkout.stripe.com/mock' });
    }

    if (path === '/runs' && method === 'POST') {
      state.seq += 1;
      const id = 'run-mock-' + state.seq;
      state.runs.set(id, {
        id, prompt: body.prompt || '', capUsd: Number(body.capUsd) || 5,
        idx: 0, spentUsd: 0, paused: false, done: false, skipCapOnce: false,
      });
      return jsonResponse({ runId: id });
    }

    if (path === '/runs' && method === 'GET') {
      return jsonResponse(Array.from(state.runs.values()).map(runView));
    }

    const runMatch = path.match(/^\/runs\/([^/]+)$/);
    if (runMatch && method === 'GET') {
      const run = state.runs.get(decodeURIComponent(runMatch[1]));
      if (!run) return jsonResponse({ error: 'not found' }, 404);
      advance(run); // each poll moves the pipeline forward one phase
      return jsonResponse(runView(run));
    }

    const resumeMatch = path.match(/^\/runs\/([^/]+)\/resume$/);
    if (resumeMatch && method === 'POST') {
      const run = state.runs.get(decodeURIComponent(resumeMatch[1]));
      if (!run) return jsonResponse({ error: 'not found' }, 404);
      run.paused = false;
      run.skipCapOnce = true; // clear the boundary that paused it, once
      return jsonResponse(runView(run));
    }

    return jsonResponse({ error: 'unhandled route: ' + method + ' ' + path }, 404);
  }

  return { fetch, _state: state };
}
