#!/usr/bin/env bash
# Installs the tracked pre-push hook into .git/hooks.
set -euo pipefail
repo_root="$(git rev-parse --show-toplevel)"
src="$repo_root/.audit/hooks/pre-push"
dst="$repo_root/.git/hooks/pre-push"
cp "$src" "$dst"
chmod +x "$dst"
echo "installed pre-push hook -> $dst"
