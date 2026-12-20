# Verification notes for BO-60 through BO-78

[Audit rows](60-78.json) use the [December 16 checkout](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd). Checked 111 distinct evidence paths and their line ranges against that commit. The checks ran on Linux x64 with Node 24.22.3, npm 11.19.1, Bun 1.4.2 and Python 3.12.14. The examples below reproduce the inputs in one disposable copy. Start at the repository root and keep the same Bash session.

## Offline checks

```sh
ref=9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd
scratch=$(mktemp -d)
git archive "$ref" -- .aiur/config .aiur/hooks .aiur/prompt.md analytics \
  packaging/npm/aiur-cli packages/aiur-conversation packages/aiur-contracts \
  packages/streamdeck packages/elixir/voice_converse packages/elixir/voice_transcribe \
  src/priv/optimizer scripts/check-voice-converse-isolation.sh \
  scripts/check-voice-transcribe-isolation.sh scripts/check-voice-converse-release.sh |
  tar -x -C "$scratch"
mkdir "$scratch/home" "$scratch/consumer"
(
  cd "$scratch" || exit 1
  python3 -B -m unittest discover -s analytics/tests -p 'test_experiment_stats_cmd.py'
  (cd analytics && PYTHONPATH=lib:. python3 -B -m unittest discover -s tests -p 'test_stats_*.py')
  (cd packaging/npm/aiur-cli && HOME="$scratch/home" bun test \
    test/launcher-session.test.mjs test/launcher-gateway-proof.test.mjs)
  bash scripts/check-voice-transcribe-isolation.sh
  bash scripts/check-voice-converse-isolation.sh
  bash scripts/check-voice-converse-release.sh voice_converse-v0.1.0
)
```

| Scope | Observed result | Limit |
| --- | --- | --- |
| BO-61 | Two offline CLI cases and 112 statistics tests passed, including tampering and censoring | No multi-arm factory comparison |
| BO-65 | Eleven launcher tests passed, including duplicate startup and stale sessions | Simulated tmux and daemon responses |
| BO-72, BO-75 | Both package isolation checks passed and the candidate tag matched the manifest version | Static references and version syntax only |
| BO-77 | Four gateway proof cases passed, including a deliberately overlapping dispatch | Recorded inputs only. [Live fleet evidence](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/MPG-701-evidence.md) remains incomplete |

The analytics test modules import one another. Running discovery without the analytics root on the Python path produced three import errors. An incomplete launcher copy without project files and an isolated home failed eight tests. The commands above include both fixes.

## Optimizer sample threshold

BO-62 runs a private Node analysis worker. These synthetic failures exercise its recommendation threshold without enabling recurring analysis or writing any settings. This example also needs jq.

```sh
(
  cd "$scratch" || exit 1
  for n in 2 3
  do
    jq -cn --argjson n "$n" 'range($n) | {
      timestamp: (1700000000000 + .), kind: "lifecycle",
      attributes: {event:"build_test", boundary:"end", command_class:"lint", outcome:"failed"}
    }' > demo.ndjson
    node src/priv/optimizer/analyze.mts '{
      "project":"demo","request":{"id":"fixture","cadence":"daily","slot":1700000010000},
      "sources":{"telemetry":["demo.ndjson"],"alerts":[],"overlap":[],"timeline":[],"flakes":[],"meta":[]},
      "followups":[]
    }' | jq '.recommendations | map({key, sample: .baseline.sample, target})'
  done
)
```

Two failures yielded an empty array. Three yielded a failures recommendation with a sample of three and a target of 75% against a 100% failure rate. The [rule](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/optimizer/analyze.mts#L56-L71) computes the target from a fixed fraction. No intervention or improvement was measured.

## Distribution checks

These steps can fetch dependencies from npm. Run them in the disposable copy above. Pruning removes the Stream Deck development tools from that copy after the build.

```sh
(
  cd "$scratch/packages/aiur-conversation" || exit 1
  npm ci --ignore-scripts --no-audit && npm test &&
    npm pack --silent --pack-destination "$scratch"
)
(
  cd "$scratch/consumer" || exit 1
  npm install --offline --ignore-scripts ../aiur-conversation-0.2.0.tgz &&
  node --input-type=module - <<'JS'
import assert from 'node:assert/strict'
import { ComposerController } from '@aiur/conversation'
const draft = new ComposerController()
const sent = []
draft.onSend = async text => { sent.push(text) }
draft.value = 'approved'
await draft.send()
assert.deepEqual(sent, ['approved'])
assert.equal(draft.value, '')
JS
)
(cd "$scratch/packages/aiur-contracts" && npm ci --ignore-scripts --no-audit && npm run pack:check)
(
  cd "$scratch/packages/streamdeck" || exit 1
  npm ci --ignore-scripts --no-audit && npm run build &&
    npm prune --ignore-scripts --omit=dev --no-audit && npm run test:package
)
```

| Scope | Observed result | Limit |
| --- | --- | --- |
| BO-60 | All 34 tests passed. A consumer installed the packed 0.2.0 module, received one message and cleared its draft | No inline Request or real speech provider |
| BO-76 | Three packaging tests passed after building and pruning, including startup without hardware | No physical keypress or connected dashboard |
| BO-77 | The local 0.1.0 contracts package passed its temporary TypeScript and runtime consumer checks | No published-artifact, pnpm or Yarn result |

`npm view @aiur/conversation versions` and `npm view @aiur/contracts versions` returned E404 on December 16. Public npm installation remains unconfirmed. GitHub listed Linux x64 sidecar assets under [v0.0.8](https://github.com/aiur-team/aiur/releases/tag/v0.0.8) and [streamdeck-nightly](https://github.com/aiur-team/aiur/releases/tag/streamdeck-nightly). The tested archive was built locally.

## Source and release limits

- **BO-63, BO-64, BO-67.** Reviewed the [external helper and authoring references](../area-12.md#bo-63) and [OGM broker example](../area-04.md#bo-64). Searched Aiur skills, scripts, gateway and MCP handlers, tests, package manifests and publish workflows. Found a design import recipe, specific gateway controls and runtime tool dispatch. No Aiur implementation of the three proposed authoring or delegation operations surfaced.
- **BO-66, BO-68–71.** Checked the mobile entry point, tests, platform configuration, machine store, relay routes, notification handlers and release inputs. Pairing records and sealed delivery exist. The phone scaffold renders a label. No working device enrollment flow, device policy engine or watch target surfaced. No physical devices, simulators or push services were exercised.
- **BO-72–75.** GitHub recorded a successful [Scribe standalone job](https://github.com/aiur-team/aiur/actions/runs/42145398366/job/127655523852) and [provider-absent build](https://github.com/aiur-team/aiur/actions/runs/49623914268/job/152826377868). The [VoiceConverse source nightly](https://github.com/aiur-team/aiur/releases/tag/nightly/voice_converse/20261212) matched the reviewed package tree in `git diff nightly/voice_converse/20261212 "$ref" -- packages/elixir/voice_converse`. GitHub returned 404 for the voice_converse-v0.1.0 release. Batch narration and host streaming have separate callers.
- **BO-78.** Traced supervised listener startup, watermark replay tests, the Executor flag and CLI skill bundling. The source supports dispatch without an active Executor chat. No cross-provider takeover or competing dispatch was run.

Mix was unavailable locally. These results establish neither live speech quality nor network delivery. The audit invoked no paid provider, production dispatch or deployment.
