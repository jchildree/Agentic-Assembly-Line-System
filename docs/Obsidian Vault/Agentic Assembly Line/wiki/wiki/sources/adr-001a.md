# ADR-001A: Input AI Provider Selection

**Status:** PROPOSED | **Date:** 2026-05-27 | **Parent:** ADR-001

## Decision

Input AI provider: **Gemini (Google)**

| Aspect | Decision |
|--------|----------|
| Model version | Adapter config only |
| Interaction | Terminal loop, orchestrator-controlled |
| Web search | Native Google Search grounding; injected tool fallback |
| Conversation state | Gemini native session + periodic summary compression |
| File uploads | Gemini Files API (binary/rich); vault-read (Markdown/text) |
| Cost | Adapter accumulates from Gemini API usage metadata |
| Compression | `lite` (ADR-005) |

## Why Not Others

- Siri-class: no public developer API
- OpenClaw: placeholder only, no concrete candidate
- OpenAI / Claude: already assigned to other lanes -- independence constraint

## Related

- [[entities/input-ai|Input AI]]
- [[sources/adr-001|ADR-001]], [[sources/adr-005|ADR-005]]
