---
schema_version: '1.0'
run_id: run-golden-0001
handover_id: PHASE-03-INPUT-TO-BUILD-run-golden-0001
phase_id: '03'
from_agent: input-ai
from_provider: gemini
to_agent: build-ai
to_provider: claude-code
issued_at: '2026-05-31T12:00:00.000Z'
status: READY
replaces: null
languages_declared:
  - javascript
source_files:
  - path: src/index.js
    sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
acceptance_criteria:
  - id: AC-03-01
    description: All requirements gathered and validated by Input AI.
open_questions: []
blockers: []
confidence: high
producer_run_log: runs/run-golden-0001/input-ai.log
producer_cost_estimate_usd: 0.00015
web_sources:
  - url: https://example.com/spec
    tier: 1
    confidence: high
---
Valid ADR-003 handover envelope fixture. Exercises every required field plus optional replaces and web_sources.
