CREATE TABLE ledger_events (
  event_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 64),
  entry      JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ledger_events_tenant_event_idx
  ON ledger_events (tenant_id, event_id);

ALTER TABLE tenants
  ADD COLUMN tier_price_id   TEXT NULL,
  ADD COLUMN tier_updated_at TIMESTAMPTZ NULL;
