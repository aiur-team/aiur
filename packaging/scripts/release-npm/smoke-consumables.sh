#!/usr/bin/env bash
set -euo pipefail

consumer=$(mktemp -d "$RUNNER_TEMP/npm-consumables-consumer.XXXXXX")
trap 'rm -rf "$consumer"' EXIT
printf '%s\n' '{"name":"npm-consumables-consumer","private":true,"type":"module"}' > "$consumer/package.json"
npm install --ignore-scripts \
  "$GITHUB_WORKSPACE"/artifacts/contracts/*.tgz \
  "$GITHUB_WORKSPACE"/artifacts/conversation/*.tgz \
  --prefix "$consumer"
cd "$consumer"
node --input-type=module --eval '
  import { KNOWN_CAPABILITY_IDS } from "@aiur/contracts";
  import { defineComposer, defineThread } from "@aiur/conversation";
  import { defineComposer as defineComposerSubpath } from "@aiur/conversation/composer";
  if (!KNOWN_CAPABILITY_IDS.includes("events.export") || typeof defineComposer !== "function" || typeof defineThread !== "function" || typeof defineComposerSubpath !== "function") process.exit(1);
'
