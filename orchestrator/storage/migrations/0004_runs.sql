CREATE TABLE runs (
  tenant_id  TEXT NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  run_id     TEXT NOT NULL CHECK (char_length(run_id) BETWEEN 1 AND 128),
  state      TEXT NOT NULL,
  snapshot   JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id)
);

CREATE INDEX runs_tenant_created_idx
  ON runs (tenant_id, created_at DESC);
