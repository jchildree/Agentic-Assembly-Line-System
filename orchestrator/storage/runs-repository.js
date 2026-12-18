'use strict';

const { TenantScopeError, isTenantContext } = require('../tenant-scope');
const { toMicros } = require('../money-math');

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const RUN_ID_MAX = 128;
const CURSOR_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

class RunExistsError extends Error {
  constructor(runId) {
    super('run already exists for this tenant: ' + runId);
    this.name = 'RunExistsError';
  }
}

class CursorError extends Error {
  constructor() {
    super('invalid pagination cursor');
    this.name = 'CursorError';
  }
}

const RUN_COLUMNS = [
  'tenant_id',
  'run_id',
  'state',
  'total_cost_micros::text AS total_cost_micros',
  'snapshot',
  'created_at',
  'updated_at',
].join(', ');

const LIST_COLUMNS = RUN_COLUMNS +
  ", to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at_cursor";

function requireTenantContext(ctx) {
  if (!isTenantContext(ctx)) {
    throw new TenantScopeError('a tenant context from createTenantContext is required (fail closed)');
  }
  return ctx.tenantId;
}

function assertRunId(runId) {
  if (typeof runId !== 'string' || runId.length === 0 || runId.length > RUN_ID_MAX) {
    throw new TypeError('runId must be a 1-128 character string');
  }
}

function assertState(state) {
  if (typeof state !== 'string' || state.length === 0) {
    throw new TypeError('state is required');
  }
}

function usdToMicros(usd) {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) {
    throw new RangeError('cost must be a finite non-negative USD number');
  }
  return toMicros(usd);
}

function toRunRecord(row) {
  const micros = Number(row.total_cost_micros);
  if (!Number.isSafeInteger(micros)) {
    throw new RangeError('stored run cost is outside the safe integer range');
  }
  return {
    tenantId: row.tenant_id,
    runId: row.run_id,
    state: row.state,
    totalCostMicros: micros,
    snapshot: row.snapshot,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function encodeCursor(createdAtCursor, runId) {
  return Buffer.from(JSON.stringify([createdAtCursor, runId]), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw new CursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2 ||
      typeof parsed[0] !== 'string' || !CURSOR_TS_RE.test(parsed[0]) ||
      typeof parsed[1] !== 'string' || parsed[1].length === 0 || parsed[1].length > RUN_ID_MAX) {
    throw new CursorError();
  }
  return { createdAtCursor: parsed[0], runId: parsed[1] };
}

function clampLimit(limit) {
  if (limit === undefined || limit === null) return DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('limit must be a positive integer');
  }
  return Math.min(limit, MAX_LIMIT);
}

async function createRun(pool, ctx, { runId, state, snapshot = {}, totalCostUsd = 0, createdAt = null }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `INSERT INTO runs (tenant_id, run_id, state, total_cost_micros, snapshot, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, COALESCE($6::timestamptz, now()), now())
     ON CONFLICT (tenant_id, run_id) DO NOTHING
     RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshot), createdAt]
  );
  if (rows.length === 0) throw new RunExistsError(runId);
  return toRunRecord(rows[0]);
}

async function getRunForTenant(pool, ctx, runId) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  const { rows } = await pool.query(
    `SELECT ${RUN_COLUMNS} FROM runs WHERE tenant_id = $1 AND run_id = $2`,
    [tenantId, runId]
  );
  return rows.length === 0 ? null : toRunRecord(rows[0]);
}

async function updateRunState(pool, ctx, runId, { state, totalCostUsd = 0, snapshotPatch = {} }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `UPDATE runs
        SET state = $3,
            total_cost_micros = GREATEST(total_cost_micros, $4),
            snapshot = snapshot || $5::jsonb,
            updated_at = now()
      WHERE tenant_id = $1 AND run_id = $2
      RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshotPatch)]
  );
  return rows.length === 0 ? null : toRunRecord(rows[0]);
}

async function upsertRunState(pool, ctx, runId, { state, totalCostUsd = 0, snapshotPatch = {} }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `INSERT INTO runs (tenant_id, run_id, state, total_cost_micros, snapshot, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, now(), now())
     ON CONFLICT (tenant_id, run_id) DO UPDATE
        SET state = EXCLUDED.state,
            total_cost_micros = GREATEST(runs.total_cost_micros, EXCLUDED.total_cost_micros),
            snapshot = runs.snapshot || EXCLUDED.snapshot,
            updated_at = now()
     RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshotPatch)]
  );
  return toRunRecord(rows[0]);
}

async function listRunsForTenant(pool, ctx, { limit, cursor } = {}) {
  const tenantId = requireTenantContext(ctx);
  const pageSize = clampLimit(limit);
  const params = [tenantId];
  let cursorClause = '';
  if (cursor !== undefined && cursor !== null) {
    const decoded = decodeCursor(cursor);
    params.push(decoded.createdAtCursor, decoded.runId);
    cursorClause = 'AND (created_at, run_id) < ($2::timestamptz, $3)';
  }
  params.push(pageSize + 1);
  const { rows } = await pool.query(
    `SELECT ${LIST_COLUMNS} FROM runs
      WHERE tenant_id = $1 ${cursorClause}
      ORDER BY created_at DESC, run_id DESC
      LIMIT $${params.length}`,
    params
  );
  const page = rows.slice(0, pageSize);
  const hasMore = rows.length > pageSize;
  const last = page[page.length - 1];
  return {
    runs: page.map(toRunRecord),
    nextCursor: hasMore ? encodeCursor(last.created_at_cursor, last.run_id) : null,
  };
}

module.exports = {
  createRun,
  getRunForTenant,
  updateRunState,
  upsertRunState,
  listRunsForTenant,
  usdToMicros,
  RunExistsError,
  CursorError,
};
