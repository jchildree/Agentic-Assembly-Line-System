CREATE TABLE ledger_entries (
  entry_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(tenant_id),
  kind          TEXT NOT NULL CHECK (kind IN ('credit', 'debit')),
  amount_micros BIGINT NOT NULL CHECK (amount_micros > 0),
  idem_key      TEXT NOT NULL CHECK (char_length(idem_key) BETWEEN 1 AND 255),
  stripe_ref    TEXT NULL,
  run_id        TEXT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entries_tenant_idem_key UNIQUE (tenant_id, idem_key)
);

CREATE INDEX ledger_entries_tenant_created_idx
  ON ledger_entries (tenant_id, created_at);
