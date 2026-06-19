#!/bin/bash
# Usage: scan-adrs.sh [vault-dir]
# Output columns: file  number  title  status  date  affected_layers
set -euo pipefail

VAULT_DIR="${1:-docs/Obsidian Vault}"

find "$VAULT_DIR" docs/adr -type f -name 'ADR-*.md' 2>/dev/null | sort | while read -r file; do
  number=$(basename "$file" | grep -oE 'ADR-[0-9]+' | head -1)
  title=$(grep -m1 -E '^# ADR-[0-9]+' "$file" | sed -E 's/^# ADR-[0-9]+:? *//')
  status=$(grep -m1 -E '^Status:' "$file" | sed -E 's/^Status: *//')
  date=$(grep -m1 -E '^Date:' "$file" | sed -E 's/^Date: *//')
  layers=$(grep -m1 -E '^Affected Layers:' "$file" | sed -E 's/^Affected Layers: *//')
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$file" "$number" "$title" "$status" "$date" "$layers"
done
