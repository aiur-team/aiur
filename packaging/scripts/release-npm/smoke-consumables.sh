#!/usr/bin/env bash
set -euo pipefail

consumer=$(mktemp -d "$RUNNER_TEMP/npm-consumables-consumer.XXXXXX")
trap 'rm -rf "$consumer"' EXIT
printf '%s\n' '{"name":"npm-consumables-consumer","private":true,"type":"module"}' > "$consumer/package.json"
npm install --ignore-scripts \
  "$GITHUB_WORKSPACE"/artifacts/contracts/*.tgz \
  "$GITHUB_WORKSPACE"/artifacts/conversation/*.tgz \
  typescript \
  --prefix "$consumer"
cd "$consumer"
node --input-type=module --eval '
  import { KNOWN_CAPABILITY_IDS } from "@aiur/contracts";
  import { defineComposer, defineThread } from "@aiur/conversation";
  import { defineComposer as defineComposerSubpath } from "@aiur/conversation/composer";
  if (!KNOWN_CAPABILITY_IDS.includes("events.export") || typeof defineComposer !== "function" || typeof defineThread !== "function" || typeof defineComposerSubpath !== "function") process.exit(1);
'
cat > "$consumer/consumer.mts" <<'TS'
import { KNOWN_CAPABILITY_IDS } from "@aiur/contracts";
import { defineComposer } from "@aiur/conversation/composer";
import { defineThread } from "@aiur/conversation";

const capability: (typeof KNOWN_CAPABILITY_IDS)[number] = "events.export";
const composer: ReturnType<typeof defineComposer> = defineComposer();
const thread: ReturnType<typeof defineThread> = defineThread();
void [capability, composer, thread];
TS
npx tsc --noEmit --strict --module NodeNext --moduleResolution NodeNext \
  --target ES2022 --lib ES2022,DOM "$consumer/consumer.mts"
