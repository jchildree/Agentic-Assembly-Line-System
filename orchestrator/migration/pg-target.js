'use strict';

// Postgres target for the flat-file importer. Writes only through idempotent,
// non-destructive SQL: existing rows are never overwritten (a customer bound to
// a different tenant aborts the transaction).

const REQUIRED_COLUMNS = [
  ['ledger_entries', 'amount_micros', 'bigint'],
  ['ledger_entries', 'idem_key', 'text'],
  ['ledger_entries', 'cumulative_cost_micros', 'bigint'],
  ['runs', 'total_cost_micros', 'bigint'],
  ['tenants', 'tier_price_id', 'text'],
  ['tenants', 'tier_updated_at', 'timestamp with time zone'],
  ['stripe_customers', 'stripe_customer_id', 'text'],
];

const SQL_ENSURE_TENANT = 'INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING';

const SQL_INSERT_LEDGER =
  `INSERT INTO ledger_entries
     (tenant_id, kind, amount_micros, idem_key, stripe_ref, run_id, created_at,
      provider, model, tokens_in, tokens_out, provider_cost_micros, cumulative_cost_micros)
   VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()), $8, $9, $10, $11, $12, $13)
   ON CONFLICT (tenant_id, idem_key) DO NOTHING`;

const SQL_SUM_KEYS =
  `SELECT l.tenant_id,
          COALESCE(SUM(CASE WHEN l.kind = 'credit' THEN l.amount_micros ELSE -l.amount_micros END), 0)::text AS total
     FROM ledger_entries l
     JOIN unnest($1::text[], $2::text[]) AS k(tenant_id, idem_key)
       ON l.tenant_id = k.tenant_id AND l.idem_key = k.idem_key
    GROUP BY l.tenant_id`;

const SQL_COUNT_KEYS =
  `SELECT count(*)::text AS n
     FROM ledger_entries l
     JOIN unnest($1::text[], $2::text[]) AS k(tenant_id, idem_key)
       ON l.tenant_id = k.tenant_id AND l.idem_key = k.idem_key`;

function txApi(client) {
  return {
    ensureTenant: id => client.query(SQL_ENSURE_TENANT, [id]),
    async insertLedgerIfAbsent(r) {
      const res = await client.query(SQL_INSERT_LEDGER, [
        r.tenantId, r.kind, r.amountMicros, r.idemKey, r.stripeRef, r.runId, r.createdAt,
        r.provider, r.model, r.tokensIn, r.tokensOut, r.providerCostMicros, r.cumulativeCostMicros,
      ]);
      return res.rowCount === 1 ? 'inserted' : 'existing';
    },
    async linkCustomer(c) {
      await client.query(
        'INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ($1, $2) ON CONFLICT (stripe_customer_id) DO NOTHING',
        [c.stripeCustomerId, c.tenantId]
      );
      const { rows } = await client.query('SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = $1', [c.stripeCustomerId]);
      if (rows[0].tenant_id !== c.tenantId) {
        throw new Error('customer ' + c.stripeCustomerId + ' is already bound to a different tenant (refusing to rebind)');
      }
    },
    // Never regress a tier the live service wrote after the flat file did.
    async applyTier(t) {
      const res = await client.query(
        `UPDATE tenants
            SET tier = COALESCE($2, tier), tier_price_id = COALESCE($3, tier_price_id),
                tier_updated_at = COALESCE($4::timestamptz, tier_updated_at), updated_at = now()
          WHERE tenant_id = $1 AND ($4::timestamptz IS NULL OR tier_updated_at IS NULL OR tier_updated_at < $4::timestamptz)`,
        [t.tenantId, t.status, t.priceId, t.updatedAt]
      );
      return res.rowCount === 1;
    },
    async insertRunIfAbsent(s) {
      const res = await client.query(
        `INSERT INTO runs (tenant_id, run_id, state, snapshot, total_cost_micros)
         VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT (tenant_id, run_id) DO NOTHING`,
        [s.tenantId, s.runId, s.state, JSON.stringify(s.snapshot), s.totalCostMicros]
      );
      return res.rowCount === 1;
    },
  };
}

function createPgTarget({ pool, ownsPool = false }) {
  if (!pool || typeof pool.query !== 'function') throw new Error('pool with query() is required');
  const split = keys => [keys.map(k => k.tenantId), keys.map(k => k.idemKey)];
  return {
    async assertSchema() {
      const { rows } = await pool.query(
        `SELECT table_name, column_name, data_type FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name IN ('ledger_entries','runs','tenants','stripe_customers')`
      );
      const have = new Set(rows.map(r => r.table_name + '.' + r.column_name + ':' + r.data_type));
      const missing = REQUIRED_COLUMNS.filter(([t, c, ty]) => !have.has(t + '.' + c + ':' + ty));
      if (missing.length > 0) {
        throw new Error('database schema is behind (run npm run db:migrate): missing ' + missing.map(m => m[0] + '.' + m[1]).join(', '));
      }
    },
    async countExisting(keys) {
      if (keys.length === 0) return 0;
      const { rows } = await pool.query(SQL_COUNT_KEYS, split(keys));
      return Number(rows[0].n);
    },
    async sumMicrosByKeys(keys) {
      const out = new Map();
      if (keys.length === 0) return out;
      const { rows } = await pool.query(SQL_SUM_KEYS, split(keys));
      for (const r of rows) {
        const n = Number(r.total);
        if (!Number.isSafeInteger(n)) throw new Error('reconciled sum is outside the safe integer range');
        out.set(r.tenant_id, n);
      }
      return out;
    },
    async withTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(txApi(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      if (ownsPool) await pool.end();
    },
  };
}

module.exports = { createPgTarget };
