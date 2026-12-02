#!/usr/bin/env bash
set -euo pipefail

npm ci --prefix packages/aiur-contracts
npm run check --prefix packages/aiur-contracts
npm test --prefix packages/aiur-contracts
npm run pack:check --prefix packages/aiur-contracts
npm ci --prefix packages/aiur-conversation
npm test --prefix packages/aiur-conversation
mkdir -p "$GITHUB_WORKSPACE/artifacts/contracts" "$GITHUB_WORKSPACE/artifacts/conversation"

git_head=$(git rev-parse HEAD)
backup_dir=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/aiur-package-manifests.XXXXXX")
contracts_manifest=packages/aiur-contracts/package.json
conversation_manifest=packages/aiur-conversation/package.json
cp "$contracts_manifest" "$backup_dir/contracts-package.json"
cp "$conversation_manifest" "$backup_dir/conversation-package.json"

restore_manifests() {
  cp "$backup_dir/contracts-package.json" "$contracts_manifest"
  cp "$backup_dir/conversation-package.json" "$conversation_manifest"
  rm -f "$backup_dir/contracts-package.json" "$backup_dir/conversation-package.json"
  rmdir "$backup_dir"
}
trap restore_manifests EXIT

npm pkg set "gitHead=$git_head" --prefix packages/aiur-contracts
npm pkg set "gitHead=$git_head" --prefix packages/aiur-conversation
npm pack ./packages/aiur-contracts --pack-destination "$GITHUB_WORKSPACE/artifacts/contracts"
npm pack ./packages/aiur-conversation --pack-destination "$GITHUB_WORKSPACE/artifacts/conversation"
node --test packaging/scripts/release-npm/packed-githead.test.mjs
restore_manifests
trap - EXIT
bash packaging/scripts/release-npm/smoke-consumables.sh
