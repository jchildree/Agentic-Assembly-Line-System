---
confidence: HIGH
source: docs/ADR-001 through ADR-004, docs/DECISION-* files
suggested: 2026-05-25
topic: vault/glossary
---

# Suggestion: AAL Glossary Note

## Content to add

Create `docs/Obsidian Vault/Agentic Assembly Line/AAL Glossary.md`:

```markdown
# AAL Glossary

Core terms used across all AAL documentation and agent communication.

| Term | Definition |
|------|-----------|
| AAL | Agentic Assembly Line -- the multi-agent software delivery pipeline |
| Adapter | Provider-specific module implementing the `runAgent()` interface. One per provider. |
| ACL Hook | `vault-acl.js` -- programmatic write-permission enforcement for the shared vault |
| Acceptance Criteria | Required pass conditions in a handover envelope. At least one per handover. |
| Caveman Compression | Token-reduction communication style used by agents (ADR-005, forthcoming) |
| Handover Envelope | YAML frontmatter + Markdown body file that passes work between agents |
| FOCUS | Phase status value: current primary work item. Only one phase holds FOCUS at a time. |
| Input AI | First agent in the pipeline. Gathers and refines requirements. Provider TBD (ADR-001A). |
| Build AI | Second agent. Implements against handover spec. Provider: Claude Code (Anthropic). |
| QA AI | Third agent. Independently reviews Build output. Provider: OpenAI API. |
| One-FOCUS Invariant | CI-enforced rule: exactly one phase may hold FOCUS status at any time |
| Orchestrator | Thin Node.js process. Owns the run state machine. Does not perform inference. |
| Phase Gate | Set of ADRs that must be ACCEPTED before a phase can become UNBLOCKED |
| Provider-Neutral | Format or interface that does not reference any specific model vendor |
| Run ID | Unique identifier per orchestrator run. Format: `AAL-RUN-YYYYMMDD-NNNN` |
| Three-Law Readable Code | Code quality standard applied to all AAL implementation (see [[Three-Law Readable-Code]]) |
| Vault ACL | Access control list for the shared Obsidian vault, stored in `.vault-acl.json` |
| vault-acl.js | Hook that enforces write-scope rules per agent identity |
| `AAL_AGENT_ID` | Environment variable set by orchestrator to identify the active agent |
```

## Why

No glossary exists in the vault. These terms appear across all ADRs and decisions but are never defined in one place. An agent reading a handover or ADR without knowing what "FOCUS", "adapter", or "AAL_AGENT_ID" means will make errors. HIGH confidence -- all terms extracted directly from ADR and Decision Record source text.
