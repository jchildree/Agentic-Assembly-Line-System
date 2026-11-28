# Infrastructure

Scripts and config for self-hosted LiteLLM + GCP Secret Manager.

## Local dev

Copy `.env.example` to `.env` and fill in provider keys:

    cp infra/.env.example infra/.env

Start LiteLLM:

    docker-compose -f infra/docker-compose.litellm.yml up -d

Verify:

    curl http://localhost:8000/health

Set `GATEWAY_URL=http://localhost:8000` in your `.env` before starting the server.

## GCP production setup

1. Set `GCP_PROJECT`, `GCP_SERVICE_ACCOUNT`, and all API key env vars.
2. Run `./infra/gcp-secrets-setup.sh`.
3. Deploy Cloud Run service with the service account; secrets are mounted as env vars.

## Key rotation

    GCP_PROJECT=my-project ./infra/rotate-keys.sh aal-anthropic-key sk-ant-new-key...

Restart the LiteLLM service after rotation.
