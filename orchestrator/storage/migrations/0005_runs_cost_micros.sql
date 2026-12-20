ALTER TABLE runs
  ADD COLUMN total_cost_micros BIGINT NOT NULL DEFAULT 0
  CHECK (total_cost_micros >= 0);
