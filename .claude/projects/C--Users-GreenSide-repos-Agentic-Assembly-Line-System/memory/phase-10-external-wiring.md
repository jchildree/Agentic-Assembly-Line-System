---
name: phase-10-external-wiring
description: Phase 10 external wiring plan -- gateway-first proof, business numbers resolved 2026-06-28, next concrete steps.
metadata:
  type: project
---

All in-repo Phase 10 tasks are complete. External wiring is what remains.

**Approach:** gateway-first. Prove C10-01 (no real key reachable from client) locally before wiring auth.

**Why:** Gateway is the highest-risk seam. If virtual key minting or budget enforcement is broken, OAuth working won't matter.

**How to apply:** When resuming Phase 10 external wiring work, start with the gateway proof -- not OAuth, not Stripe endpoints.

## Resolved Business Numbers (2026-06-28)

| Parameter | Value |
|-----------|-------|
| Margin multiplier | 1.3x (per-provider config later) |
| Subscription | $15/month, single tier |
| Included runs | 0 (wallet-only; add in v2) |
| Default per-run cap | $5 |
| Minimum top-up | $10 |
| Trial credit | $3 |
| Daily spend ceiling | $10/day default, per-tenant override upward |

## Technical Decisions (ADR-024, ADR-025)

- `secretClient` removed from `createGatewayAdapter` -- dead param, GCP Secret Manager is container-level
- `adapters/litellm-client.js` = fetch-only (no OpenAI SDK in gateway layer)
- Infra files: `infra/docker-compose.yml` + `infra/litellm-config.yaml`
- Proof artifact: Jest integration test `adapters/test/gateway.integration.test.js`, gated on `LITELLM_URL`
- Local proof provider: OpenAI
- App composition: docker-compose in this repo first; separate deployment repo when first real user is imminent

## Next Steps (in order)

1. Remove `secretClient` from `adapters/gateway.js` + update callers + tests
2. Write `adapters/litellm-client.js` (fetch-only: generateKey, updateKey, chat)
3. Write `adapters/test/gateway.integration.test.js` (LITELLM_URL-gated wire proof)
4. Write `infra/docker-compose.yml` + `infra/litellm-config.yaml`
5. Update `SETUP.md` with `infra/` pointer
6. Wire OAuth (external -- needs Google OAuth app registration)
7. Wire real Stripe HTTP endpoint + Stripe CLI local forwarding
