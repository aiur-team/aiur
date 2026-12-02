#!/usr/bin/env bash
set -euo pipefail

npm ci --prefix packages/aiur-contracts
npm run check --prefix packages/aiur-contracts
npm test --prefix packages/aiur-contracts
npm run pack:check --prefix packages/aiur-contracts
npm ci --prefix packages/aiur-conversation
npm test --prefix packages/aiur-conversation
mkdir -p "$GITHUB_WORKSPACE/artifacts/contracts" "$GITHUB_WORKSPACE/artifacts/conversation"
npm pack ./packages/aiur-contracts --pack-destination "$GITHUB_WORKSPACE/artifacts/contracts"
npm pack ./packages/aiur-conversation --pack-destination "$GITHUB_WORKSPACE/artifacts/conversation"
bash packaging/scripts/release-npm/smoke-consumables.sh
