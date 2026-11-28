#!/usr/bin/env bash
set -euo pipefail

PROJECT="${GCP_PROJECT:?Set GCP_PROJECT}"
SA="${GCP_SERVICE_ACCOUNT:?Set GCP_SERVICE_ACCOUNT}"

create_secret() {
  local name="$1"
  local value="$2"
  if gcloud secrets describe "$name" --project="$PROJECT" &>/dev/null; then
    echo "$value" | gcloud secrets versions add "$name" --project="$PROJECT" --data-file=-
  else
    echo "$value" | gcloud secrets create "$name" --project="$PROJECT" \
      --replication-policy=automatic --data-file=-
  fi
  gcloud secrets add-iam-policy-binding "$name" \
    --project="$PROJECT" \
    --member="serviceAccount:${SA}" \
    --role="roles/secretmanager.secretAccessor" \
    --quiet
}

create_secret "aal-anthropic-key" "${ANTHROPIC_API_KEY:?}"
create_secret "aal-google-key" "${GOOGLE_API_KEY:?}"
create_secret "aal-openai-key" "${OPENAI_API_KEY:?}"
create_secret "aal-litellm-master-key" "${LITELLM_MASTER_KEY:?}"
create_secret "aal-stripe-secret-key" "${STRIPE_SECRET_KEY:?}"
create_secret "aal-stripe-webhook-secret" "${STRIPE_WEBHOOK_SECRET:?}"

echo "Secrets created. Grant Cloud Run access via Workload Identity if not already done."
