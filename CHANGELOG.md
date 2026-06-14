# Changelog

## 2026-06-13

### SDK Version Pins (ADR-018)

Provider SDK packages pinned to exact versions per ADR-018. Floating `^` ranges removed.

| Package | Pinned version | Reason |
|---------|---------------|--------|
| `@anthropic-ai/sdk` | `0.100.0` | ADR-018 compliance -- exact pin required for Build AI (Claude) adapter |
| `@google/generative-ai` | `0.24.0` | ADR-018 compliance -- exact pin required for Input AI (Gemini) adapter |
| `openai` | `4.77.0` | ADR-018 compliance -- exact pin required for QA AI (OpenAI) adapter |
