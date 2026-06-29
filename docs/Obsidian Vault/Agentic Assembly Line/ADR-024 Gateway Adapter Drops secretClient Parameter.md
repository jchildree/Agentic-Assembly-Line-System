# ADR-024 Gateway Adapter Drops secretClient Parameter

`createGatewayAdapter` was originally designed with an injected `secretClient` to read real provider keys from GCP Secret Manager. On review, no method in the adapter (`mintVirtualKey`, `chatCompletion`, `resyncBudget`) ever calls it -- because per ADR-023's own threat model, real provider keys are read by the LiteLLM container process at runtime via GCP workload identity, never by application code. We removed the parameter: the factory signature is now `createGatewayAdapter(litellmClient, options)`. Keeping a parameter that is injected but never used was misleading, contradicted the key-custody guarantee the adapter is supposed to enforce, and added noise to the injection contract for every caller.

## Considered Options

- **Keep as intentional seam** -- reserve the parameter for future operations (key rotation, emergency revoke) that might need direct Secret Manager access from application code. Rejected: any such operation would be an architectural change deserving its own ADR and its own adapter method; a placeholder parameter is not a substitute.

## Related Notes

- [[ADR-023 Provider Key Custody and Gateway Indirection]]
