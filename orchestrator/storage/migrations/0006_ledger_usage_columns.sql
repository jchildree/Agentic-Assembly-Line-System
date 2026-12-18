ALTER TABLE ledger_entries
  ADD COLUMN provider              TEXT NULL,
  ADD COLUMN model                 TEXT NULL,
  ADD COLUMN tokens_in             BIGINT NULL CHECK (tokens_in IS NULL OR tokens_in >= 0),
  ADD COLUMN tokens_out            BIGINT NULL CHECK (tokens_out IS NULL OR tokens_out >= 0),
  ADD COLUMN provider_cost_micros  BIGINT NULL CHECK (provider_cost_micros IS NULL OR provider_cost_micros >= 0),
  ADD COLUMN cumulative_cost_micros BIGINT NULL CHECK (cumulative_cost_micros IS NULL OR cumulative_cost_micros >= 0);

CREATE INDEX ledger_entries_tenant_run_idx
  ON ledger_entries (tenant_id, run_id)
  WHERE run_id IS NOT NULL;
