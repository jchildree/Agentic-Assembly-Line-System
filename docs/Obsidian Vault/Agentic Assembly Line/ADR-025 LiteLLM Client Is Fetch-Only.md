# ADR-025 LiteLLM Client Is Fetch-Only

`adapters/litellm-client.js` wraps LiteLLM's admin API (`/key/generate`, `/key/update`) and its OpenAI-compatible chat completions endpoint using plain `fetch` + JSON for both. The `openai` npm package was considered for the chat side since LiteLLM is OpenAI-compatible, but rejected: importing the OpenAI SDK into the gateway adapter would create version coupling between the SDK and the gateway seam, two concerns that should evolve independently. The chat completions call is a single `POST` with a JSON body -- `fetch` covers it in ten lines with no lock-in. Using `fetch` for both admin and chat calls keeps the adapter uniform and mockable without SDK internals.

## Considered Options

- **Hybrid: OpenAI SDK for chat, fetch for admin** -- reuses an already-installed package for the chat namespace. Rejected: the SDK adds version coupling and internal state (retry logic, connection pooling) to an adapter designed to be a thin, stateless seam. The gateway layer should not own SDK lifecycle.

## Related Notes

- [[ADR-023 Provider Key Custody and Gateway Indirection]]
- [[ADR-024 Gateway Adapter Drops secretClient Parameter]]
