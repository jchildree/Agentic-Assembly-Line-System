# Handover Subagent

**Type:** Forked LLM subagent (spawned by parent agent)

## Role

Spawned by [[entities/input-ai|Input AI]] and [[entities/qa-ai|QA AI]] to generate Handover Reports and run the [[concepts/handover-protocol|Makeover]] validation loop. Operates independently of the parent agent's context.

Performs a judgment check: does Input AI's response actually answer QA's question? If not, triggers the Makeover loop rather than generating a Handover with a non-answer embedded.

## Responsibilities

- Validates Input AI responses against QA questions (judgment check)
- Runs Makeover loop when validation fails: queries QA for clarity, updates response, re-validates
- Generates Handover Report once validation passes
- Updates vault memory after handover generation

## Makeover Loop

```
Input AI response
  -> Handover Subagent judgment check
  -> Fails: query QA for clarity -> update response -> re-validate
  -> Passes: generate Handover Report
```

## Related

- [[entities/input-ai|Input AI]] -- primary spawner
- [[entities/qa-ai|QA AI]] -- secondary spawner; also receives Makeover queries
- [[concepts/handover-protocol|Handover Protocol]]
