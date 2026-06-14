# Agentic Assembly Line

A three-agent software delivery pipeline where specialist agents run on separate model providers and exchange work through filesystem-mediated handovers. No in-process state crosses provider boundaries.

## Language

### Agents

**Input AI**:
The first agent in the pipeline. Gathers, refines, and validates project requirements. Does not code or engineer.
_Avoid_: requirements agent, input agent, collector, gatherer

**Build AI**:
The second agent. Implements against the requirements and handover spec received from Input AI.
_Avoid_: developer AI, coder, engineer agent, implementer

**QA AI**:
The third agent. Independently reviews Build AI output using a separate provider to preserve model independence.
_Avoid_: reviewer, checker, test agent, validator

**UAT Create**:
A deterministic packaging process (not an LLM agent) that receives QA-approved test scripts and a user execution plan from QA AI, adapts them to the chosen delivery method, and sends the final package to the user.
_Avoid_: UAT agent, test runner, user tester

**Sorter**:
The routing layer specified in ADR-009 and superseded by ADR-020. Never implemented; deleted as dead code in Phase 07. Do not reference as an active component.
_Avoid_: router, dispatcher, classifier, memory manager

**Handover Subagent**:
A forked subagent spawned by Input AI, Build AI, or QA AI to generate Handover Reports and seal the outgoing Handover envelope. Operates independently of the parent agent's context. For Input AI and QA AI, the Handover Subagent also runs the Makeover validation loop. For Build AI, it generates the Build Completion Report, SHA-pins artifacts, and seals the Handover to QA AI -- no Makeover loop applies.
_Avoid_: handover agent, report generator, subagent

**Inquiry Subagent**:
A forked subagent spawned by Build AI to generate Q&A Reports (when memory holds partial answers) and Question Reports (when nothing is found), so Build AI can ask Input AI for missing information. Mirrors the Handover Subagent pattern on the Build side. Operates independently of Build AI's context. Does not generate Handover Reports or run the Makeover loop -- those belong to the Handover Subagent.
_Avoid_: build subagent, question agent, subagent

**Orchestrator**:
The thin Node.js state machine that coordinates agent invocations and handover transitions. Does not perform inference.
_Avoid_: controller, scheduler, workflow engine

### Memory

**Vault**:
The single Obsidian vault used as shared memory across all agents. Two-level structure: global (cross-project) and per-project.
_Avoid_: database, memory store, knowledge base, shared drive

**Global Memory**:
Vault zones at `/vault/memory/`, `/vault/docs/`, `/vault/queries/`, `/vault/tools/`. Stores non-project state and reusable cross-project memories only.
_Avoid_: shared memory, cross-project vault

**Project Memory**:
Vault zones under `/vault/{project-slug}/`. Stores project-specific content. Re-instances per project.
_Avoid_: local memory, per-project vault

**Staging List**:
The file `/vault/{project-slug}/memory/qa/pending-review.md`. Maintained by `orchestrator/artifact-log.js`, called directly by Input AI, Build AI, and QA AI loops at each handover write. Contains a curated delta of artifact entries for QA AI to review on its next invocation.
_Avoid_: QA queue, review queue, pending list

**Checkpoint**:
A marker QA AI writes to `/vault/{project-slug}/memory/qa/` after each invocation, recording the last staging-list item processed. The next invocation starts from this marker.
_Avoid_: cursor, offset, last-read marker

**Run Snapshot**:
The orchestrator-level run state file written to `runs/{run_id}/snapshot.json` after each agent boundary. Used for crash recovery and Owner-initiated resume. Distinct from the QA Checkpoint -- the Run Snapshot tracks orchestrator state; the Checkpoint tracks QA's position in the Staging List.
_Avoid_: checkpoint (reserved for QA staging cursor), run state, recovery file

### Handover and Reports

**Handover**:
The ADR-003 YAML-envelope Markdown file that triggers the next agent to begin. It is the routing signal, not the content.
_Avoid_: message, payload, package, delivery

**Handover Envelope**:
The YAML frontmatter block inside a Handover file. Contains routing metadata, SHA-pinned artifact references, and lifecycle status.
_Avoid_: header, frontmatter, metadata block

**Artifact**:
A report or document produced by an agent and SHA-pinned in a Handover envelope `source_files` list. Artifacts are content; the Handover is the routing signal. They are separate files.
_Avoid_: attachment, document, file, output

**Recognized Artifact Types**: Q&A Report, Question Report, Build Completion Report, Phase Status Report, UAT Report, Handover Report, Delivery Summary.

**UAT Package**:
The final deliverable that leaves the pipeline. A directory (or archive) delivered to the Owner containing: adapted test scripts, the execution plan produced by QA AI, and a Delivery Summary produced by UAT Create. Not a vault artifact -- it exits the system.
_Avoid_: UAT bundle, test package, delivery package

**Report Event**:
A file-write that causes the orchestrator to invoke QA AI. Fires when a Q&A Report, Question Report, Build Completion Report, or Phase Status Report lands in `/vault/{project-slug}/docs/`.
_Avoid_: trigger, event, signal, notification

**Makeover**:
The retry loop in the QA Handover workflow triggered when the Handover subagent's judgment check determines that Input AI's response does not actually answer QA's question. The Handover subagent queries QA for clarity, updates the response, and re-validates before generating the Handover Report.
_Avoid_: retry, rework, revision loop

### Phases and Governance

**Phase**:
A gated unit of work in the assembly line. Tracked in the Phase Registry. Only one Phase holds FOCUS at a time.
_Avoid_: sprint, milestone, iteration, stage

**FOCUS**:
The Phase Registry status indicating the currently active Phase. Only one Phase may hold FOCUS at any time. CI enforces this invariant.
_Avoid_: active, current, in-progress

**Phase Registry**:
The canonical table of phase statuses at `/docs/phase-status/INDEX.md`. Owner is sole ratification authority.
_Avoid_: phase tracker, status board, project plan

**Lazy Scaffolding**:
Build AI pattern of creating files, folders, schemas, and database structures only at the moment they are needed during implementation. No upfront skeleton or stubs generated at plan time.
_Avoid_: demand-driven generation, just-in-time scaffolding (Lazy Scaffolding is the canonical term in this codebase)

**PASS Signal**:
An explicit Owner action -- triggered via CLI or Orchestrator UI -- that tells the orchestrator UAT succeeded. Advances the run to COMPLETE. Not implied by test results alone; requires deliberate Owner input.
_Avoid_: approval, sign-off, confirmation

**FAIL Signal**:
An explicit Owner action -- triggered via CLI or Orchestrator UI -- that tells the orchestrator UAT failed. Carries structured failure fields (failed test IDs, observed vs. expected behavior, severity) plus optional free-form notes. Triggers the correction loop: QA AI analysis, Input AI updates, Build AI fixes, QA verification, UAT re-run.
_Avoid_: rejection, failure notification, UAT error

---

## Example Dialogue

**Dev:** When Build has questions for Input, what does it send?

**Domain expert:** Build AI's Inquiry Subagent creates an Artifact -- a Q&A Report if memory already has partial answers, or a Question Report if nothing is found. That Artifact lands in `/vault/{project-slug}/docs/`. Build then writes a Handover that SHA-pins the Artifact in `source_files` and routes to Input AI.

**Dev:** So the Handover IS the report?

**Domain expert:** No. The Handover is the routing signal -- it tells the orchestrator who goes next and what to read. The report is the Artifact. They are separate files.

**Dev:** And when does QA see this?

**Domain expert:** When the Q&A Report lands, the Sorter appends it to the QA Staging List. The next Report Event fires, the orchestrator invokes QA, and QA reads its Staging List delta from its last Checkpoint. QA never re-reads all memory -- just the new items since the last Checkpoint.
