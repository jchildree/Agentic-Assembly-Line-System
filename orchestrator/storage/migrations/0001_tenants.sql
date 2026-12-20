CREATE TABLE tenants (
  tenant_id    TEXT PRIMARY KEY
    CHECK (char_length(tenant_id) BETWEEN 1 AND 128
           AND tenant_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]*$'),
  display_name TEXT NOT NULL DEFAULT '',
  tier         TEXT NOT NULL DEFAULT 'trial',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
