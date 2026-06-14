# Chat Interface Contract

**Module:** `adapters/chat-interface.js`
**Type:** Seam validation
**Introduced:** Phase 06 architecture deepening

## Purpose

Enforces the contract between agent loops and their AI provider adapters. All three loops (Input AI, Build AI, QA AI) accept a `chat` object at runtime. Without validation, a missing method produces a cryptic engine TypeError inside a long-running loop. `validateChatInterface` catches violations at the seam, before any loop logic runs.

## Interface

```js
validateChatInterface(chat, opts?)
```

- `chat` -- the adapter object passed to the loop
- `opts.requires` -- additional required methods beyond `sendMessage`

Always required: `sendMessage`. Build AI additionally requires `compress` (context management every 10 turns).

Throws `Error` with message `"Chat interface missing required method: <name>"` on any violation, including `null` and non-object inputs.

## Invariants

- Validates at loop entry, not at first use -- failure is loud and immediate.
- `sendMessage` is the baseline contract; loops that need more must declare it explicitly via `opts.requires`.
- One adapter satisfying the contract does not imply all adapters do -- each loop validates independently.

## Related

- [[ADR-001 Multi-Provider Agent Federation]] -- adapter assignment per lane
- [[entities/input-ai]] -- uses baseline contract
- [[entities/build-ai]] -- requires `compress` in addition to `sendMessage`
- [[entities/qa-ai]] -- uses baseline contract
