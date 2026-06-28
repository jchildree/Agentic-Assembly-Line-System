# Adapter Interface Contract

Normative contract for AAL provider adapters. A new adapter is writable from this doc alone.

Source ADRs: ADR-001 (status enum), ADR-005 (token logging), ADR-009 (credentials), ADR-012 (costEstimate shape).

---

## Agent Loop Pattern

Each provider uses two layers:

1. **Provider adapter** (`adapters/*.js`) -- thin SDK wrapper. Maintains conversation history, sends one message, extracts text and token counts, stall-detects via timeout. Returns a `createRetryChatInterface` handle.
2. **Agent loop** (`orchestrator/*-ai-loop.js`) -- owns the multi-turn conversation, signal extraction, handover reads/writes, and cost accumulation. Calls the adapter handle's `sendMessage`.

The orchestrator (`orchestrator/index.js`) calls the agent loop directly; it never calls the provider adapter.

---

## Chat Interface (`adapters/chat-factory.js`)

```js
const chat = createRetryChatInterface(callFn, {
  stall,           // ms before a stall error (default 300000 = 5 min)
  extractText,     // (response) => string
  extractUsage,    // (response) => { input_tokens, output_tokens }
  systemMessage,   // { role: 'user'|'system', content: string } | null
  onCompress,      // () => void -- called when history is compressed
  logRetry,        // (attempt, statusCode) => void | null
  retryOptions,    // passed to runWithRetry (see below)
  exhaustedMessage // string returned as last message when retries exhausted
});

const { text, usage } = await chat.sendMessage(userContent);
// text: string
// usage: { input_tokens: number, output_tokens: number }
```

---

## Retry Wrapper (`adapters/base-adapter.js`)

```js
const result = await runWithRetry(fn, {
  maxRetries:    6,         // default
  baseBackoffMs: 2000,      // default; doubles on each retry (exponential)
  maxBackoffMs:  60000,     // default; caps backoff
  budgetMs:      1800000    // default: 30 min wall-clock budget
});
// fn: async (attempt: number) => { status, reportFilePath, costEstimate }
// Returns the fn result, or { status: 'ERROR', reportFilePath: null, costEstimate: null }
// on budget/retry exhaustion.
```

A function passed to `runWithRetry` signals retryability via `status: 'RETRYABLE'`. Any other status short-circuits and returns immediately.

---

## Status Enum

| Value | Meaning |
|-------|---------|
| `OK` | Agent completed successfully; handover written |
| `BLOCKED` | Agent cannot proceed; issue handover written to Input AI |
| `RETURNED` | Agent returning issue to a prior stage (Build -> Input AI) |
| `RETRYABLE` | Transient error; retry wrapper will back off and retry |
| `ERROR` | Non-retryable failure; orchestrator handles |

---

## costEstimate Shape (ADR-012)

```js
{
  provider: 'claude' | 'gemini' | 'openai' | 'stub' | 'local',
  usd: number,        // total cost for this invocation
  tokens_in: number,
  tokens_out: number,
  raw: object         // provider-specific response metadata (may be null)
}
```

---

## Environment Contract

The orchestrator sets these env vars before invoking an agent loop; adapters must not override them.

| Var | Set by | Purpose |
|-----|--------|---------|
| `AAL_VAULT_ROOT` | orchestrator | Absolute path to vault root |
| `GEMINI_API_KEY` | operator env | Gemini credentials (Input AI) |
| `OPENAI_API_KEY` | operator env | OpenAI credentials (QA AI) |
| (none for Build AI) | -- | Build AI authenticates via the local `claude` CLI login, not an env var |

Credentials must come from env or secret manager only -- never from vault (ADR-009, R-15).

---

## Retry Budget

- 6 retries max, 30-minute wall-clock budget.
- Stalls over 5 min (300 s) trigger a stall error (`err.code === 'STALL'`).
- Stall errors are RETRYABLE. Auth errors (401/403 or CLI auth phrases) are NOT retryable and pause the run for relogin.

---

## Minimal No-Op Adapter Example

```js
// adapters/stub.js -- satisfies the adapter contract with deterministic responses
const { createRetryChatInterface } = require('./chat-factory');

function createStubChat(responses) {
  let i = 0;
  return createRetryChatInterface(
    async () => ({
      choices: [{ message: { content: responses[i++] || 'done' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 }
    }),
    {
      extractText: r => r.choices[0].message.content,
      extractUsage: r => ({ input_tokens: r.usage.prompt_tokens, output_tokens: r.usage.completion_tokens })
    }
  );
}

module.exports = { createStubChat };
```
