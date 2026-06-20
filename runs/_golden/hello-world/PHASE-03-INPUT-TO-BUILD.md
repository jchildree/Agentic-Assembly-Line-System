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
source_files: []
acceptance_criteria:
  - id: AC-03-01
    description: Print "Hello, World!" to stdout on run.
open_questions: []
blockers: []
confidence: high
producer_run_log: runs/run-golden-0001/input-ai.log
producer_cost_estimate_usd: 0.00015
---
Requirements gathered for the hello-world golden fixture. Single acceptance criterion.
