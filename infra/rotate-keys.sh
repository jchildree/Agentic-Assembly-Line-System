#!/usr/bin/env bash
set -euo pipefail

SECRET="${1:?Usage: rotate-keys.sh <secret-name> <new-value>}"
NEW_VALUE="${2:?}"
PROJECT="${GCP_PROJECT:?Set GCP_PROJECT}"

echo "$NEW_VALUE" | gcloud secrets versions add "$SECRET" \
  --project="$PROJECT" --data-file=-

echo "New version added for $SECRET."
echo "Restart the LiteLLM container or Cloud Run service to pick up the new value."
