CREATE TABLE stripe_customers (
  stripe_customer_id TEXT PRIMARY KEY
    CHECK (char_length(stripe_customer_id) BETWEEN 1 AND 255),
  tenant_id          TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX stripe_customers_tenant_id_idx
  ON stripe_customers (tenant_id);
