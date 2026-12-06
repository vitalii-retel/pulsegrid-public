#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Checking areas, requirements schemas, and verification links..."
python3 scripts/check_requirements.py

if [ -f "package.json" ]; then
  echo "==> Running workspace typecheck, lint, build, and tests..."
  npm run typecheck --if-present
  npm run lint --if-present
  npm run build --if-present
  npm test --if-present
else
  echo "==> No root package.json yet (Phase 0 foundation); skipping workspace checks."
fi
