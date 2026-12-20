'use strict';

// Postgres (Neon) implementation of the storage contract in interface.js.
// Money paths reuse pg-wallet.js; tenant mapping reuses pg-tenant-store.js.
// Free-form ledger rows (appendLedger, recordRun) live in ledger_events
// (migration 0007) and never affect the balance.

const { createTenantContext, TenantScopeError } = require('../tenant-scope');
const { isMicros } = require('../money-math');
const pgWallet = require('./pg-wallet');
const { createPgTenantStore } = require('./pg-tenant-store');
const { assertStoreShape } = require('./interface');

function gate(tenantContext) {
  if (
    tenantContext == null ||
    typeof tenantContext !== 'object' ||
    typeof tenantContext.tenantId !== 'string'
  ) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  return createTenantContext(tenantContext.tenantId);
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function numOrUndef(text) {
  return text === null || text === undefined ? undefined : Number(text);
}

function createPgBackend({ pool, ownsPool = false } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('pool with query() is required');
  }
  const tenantStore = createPgTenantStore(pool);

  async function ensureTenant(tenantId) {
    await pool.query(
      'INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING',
      [tenantId]
    );
  }

  async function balanceMicros(tenantId) {
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'credit' THEN amount_micros ELSE -amount_micros END), 0)::text AS total
         FROM ledger_entries WHERE tenant_id = $1`,
      [tenantId]
    );
    const n = Number(rows[0].total);
    if (!Number.isSafeInteger(n)) throw new Error('ledger balance is outside the safe integer range');
    return n;
  }

  async function entryRows(tenantId) {
    const { rows } = await pool.query(
      `SELECT kind, amount_micros::text AS amount_micros, idem_key, stripe_ref, run_id, provider, model,
              tokens_in::text AS tokens_in, tokens_out::text AS tokens_out,
              provider_cost_micros::text AS provider_cost_micros,
              cumulative_cost_micros::text AS cumulative_cost_micros, created_at
         FROM ledger_entries WHERE tenant_id = $1 ORDER BY entry_id`,
      [tenantId]
    );
    return rows.map(r => {
      const base = {
        tenant_id: tenantId,
        kind: r.kind,
        idem_key: r.idem_key,
        timestamp: iso(r.created_at),
      };
      if (r.kind === 'credit') {
        return { ...base, amount_micros: Number(r.amount_micros), stripe_ref: r.stripe_ref };
      }
      const markedUp = Number(r.amount_micros);
      return {
        ...base,
        provider: r.provider,
        model: r.model,
        tokens_in: numOrUndef(r.tokens_in),
        tokens_out: numOrUndef(r.tokens_out),
        provider_cost_micros: numOrUndef(r.provider_cost_micros),
        cumulative_cost_micros: numOrUndef(r.cumulative_cost_micros),
        marked_up_price_micros: markedUp,
        run_id: r.run_id,
      };
    });
  }

  async function eventRows(tenantId, kind) {
    const { rows } = await pool.query(
      `SELECT entry, created_at FROM ledger_events
        WHERE tenant_id = $1 AND ($2::text IS NULL OR kind = $2) ORDER BY event_id`,
      [tenantId, kind || null]
    );
    return rows.map(r => ({ ...r.entry, tenant_id: tenantId, timestamp: r.entry.timestamp || iso(r.created_at) }));
  }

  async function allRows(tenantId) {
    const merged = [...(await entryRows(tenantId)), ...(await eventRows(tenantId))];
    return merged
      .map((row, i) => ({ row, i }))
      .sort((a, b) => (a.row.timestamp < b.row.timestamp ? -1 : a.row.timestamp > b.row.timestamp ? 1 : a.i - b.i))
      .map(x => x.row);
  }

  const ledger = {
    async creditWallet(tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
      const ctx = gate(tenantContext);
      if (!isMicros(amountMicros) || amountMicros <= 0) {
        throw new Error('amountMicros must be a positive safe integer');
      }
      if (typeof idemKey !== 'string' || idemKey.trim().length === 0) {
        throw new Error('idemKey is required (non-empty string)');
      }
      await ensureTenant(ctx.tenantId);
      await pool.query(
        `INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key, stripe_ref)
         VALUES ($1, 'credit', $2, $3, $4)
         ON CONFLICT (tenant_id, idem_key) DO NOTHING`,
        [ctx.tenantId, amountMicros, idemKey, stripeRef || null]
      );
      return { balanceMicros: await balanceMicros(ctx.tenantId) };
    },

    async debitWallet(tenantContext, args = {}) {
      const ctx = gate(tenantContext);
      const { idemKey } = args;
      if (typeof idemKey !== 'string' || idemKey.trim().length === 0) {
        throw new Error('idemKey is required (non-empty string)');
      }
      await ensureTenant(ctx.tenantId);
      const seen = await pool.query(
        'SELECT 1 FROM ledger_entries WHERE tenant_id = $1 AND idem_key = $2',
        [ctx.tenantId, idemKey]
      );
      await pgWallet.debitWallet(pool, ctx.tenantId, args);
      return { balanceMicros: await balanceMicros(ctx.tenantId), replayed: seen.rowCount > 0 };
    },

    async listDebits(tenantContext, { runId } = {}) {
      const ctx = gate(tenantContext);
      return (await entryRows(ctx.tenantId)).filter(r => r.kind === 'debit' && r.run_id === runId);
    },

    async readTenantRows(tenantContext) {
      return allRows(gate(tenantContext).tenantId);
    },

    async balanceOf(tenantContext) {
      return balanceMicros(gate(tenantContext).tenantId);
    },

    async hasSufficientBalance(tenantContext, requiredMicros) {
      const ctx = gate(tenantContext);
      if (!isMicros(requiredMicros) || requiredMicros < 0) {
        throw new Error('requiredMicros must be a non-negative safe integer');
      }
      return (await balanceMicros(ctx.tenantId)) >= requiredMicros;
    },

    async appendLedger(tenantContext, entry = {}) {
      const ctx = gate(tenantContext);
      const kind = typeof entry.kind === 'string' && entry.kind.length > 0 ? entry.kind : 'event';
      await ensureTenant(ctx.tenantId);
      await pool.query(
        'INSERT INTO ledger_events (tenant_id, kind, entry) VALUES ($1, $2, $3::jsonb)',
        [ctx.tenantId, kind, JSON.stringify({ ...entry, kind, tenant_id: ctx.tenantId })]
      );
    },

    async readLedger(tenantContext) {
      return allRows(gate(tenantContext).tenantId);
    },

    async recordRun(tenantContext, { runId, status } = {}) {
      const ctx = gate(tenantContext);
      if (typeof runId !== 'string' || runId.length === 0) {
        throw new Error('runId is required (non-empty string)');
      }
      const runStatus = status || null;
      await this.appendLedger(ctx, { kind: 'run', run_id: runId, status: runStatus });
      return { runId, status: runStatus };
    },

    async listRuns(tenantContext) {
      const ctx = gate(tenantContext);
      return (await eventRows(ctx.tenantId, 'run')).map(row => ({
        runId: row.run_id,
        status: row.status,
        timestamp: row.timestamp,
      }));
    },
  };

  const tenants = {
    async resolveTenantByStripeCustomer(customerId) {
      return tenantStore.resolveTenantByStripeCustomer(customerId);
    },

    async upsertStripeCustomer(tenantContext, customerId) {
      const ctx = gate(tenantContext);
      return tenantStore.linkCustomer(customerId, ctx.tenantId);
    },

    async setTier(tenantContext, { status, subscription } = {}) {
      const ctx = gate(tenantContext);
      await ensureTenant(ctx.tenantId);
      await tenantStore.setTier(ctx, { status });
      const priceId = (subscription && subscription.items && subscription.items.data &&
        subscription.items.data[0] && subscription.items.data[0].price &&
        subscription.items.data[0].price.id) || null;
      const { rows } = await pool.query(
        `UPDATE tenants SET tier_price_id = $2, tier_updated_at = now()
          WHERE tenant_id = $1 RETURNING tier, tier_price_id, tier_updated_at`,
        [ctx.tenantId, priceId]
      );
      return { status: rows[0].tier, priceId: rows[0].tier_price_id, updatedAt: iso(rows[0].tier_updated_at) };
    },

    async customerIdFor(tenantContext) {
      return (await tenantStore.customerIdFor(gate(tenantContext).tenantId)) || null;
    },

    async tierOf(tenantContext) {
      const ctx = gate(tenantContext);
      const { rows } = await pool.query(
        'SELECT tier, tier_price_id, tier_updated_at FROM tenants WHERE tenant_id = $1',
        [ctx.tenantId]
      );
      if (rows.length === 0 || rows[0].tier_updated_at === null) return null;
      return { status: rows[0].tier, priceId: rows[0].tier_price_id, updatedAt: iso(rows[0].tier_updated_at) };
    },
  };

  return assertStoreShape({
    kind: 'postgres',
    ping: async () => { await pool.query('SELECT 1'); },
    ledger,
    tenants,
    close: async () => {
      if (ownsPool) await pool.end();
    },
  });
}

module.exports = { createPgBackend };
