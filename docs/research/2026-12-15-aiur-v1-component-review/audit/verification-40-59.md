# Verification notes for BO-40 through BO-59

[Audit rows](40-59.json) describe the [December 16 checkout](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd), before the replacement docs. All 133 distinct evidence files and their cited line ranges were checked against that revision. Reproduce from a disposable copy with Bash, Git, Python 3, Node 24.22.3, npm and Bun 1.4.2 on Linux. The commands below share one shell.

```sh
scratch=$(mktemp -d)
mkdir "$scratch/source" "$scratch/consumer"
git archive 9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd | tar -xf - -C "$scratch/source"
cd "$scratch/source"
export npm_config_cache="$scratch/cache"
```

## Fixture checks

The skill smoke test uses a temporary home. The launcher and release suites simulate process and registry outcomes. They neither start workers nor publish packages.

```sh
(cd .claude/skills/aiur-build/scripts && python3 -m unittest discover -s tests -p test_graph.py)
node packaging/npm/aiur-cli/scripts/bundle-skills.cjs
bash packaging/scripts/release-npm/smoke-skills.sh "$PWD/packaging/npm/aiur-cli/bin/aiur.js"
node --test --test-isolation=none packages/nightly-release/test/lib.test.mjs
node --test --test-isolation=none packaging/scripts/release-npm/{check-consumables,publish-consumables}.test.mjs
(cd packaging/npm/aiur-cli && bun test test/{restart-rollback,release-keeper-policy,release-keeper-rollback,launcher-commands-default,launcher-listen-mode}.test.mjs)
(cd src/priv/listener_spec && sha256sum -c CHECKSUM)
TZ=America/Los_Angeles node --test --test-isolation=none src/browser/scripts/build-home-{filters,kanban,list}.test.mjs
```

| Scope | Observed result | Limit |
| --- | --- | --- |
| BO-40 | 19 graph tests passed, including hard dependency cycle rejection | Planner tests use the existing skill |
| BO-41 | Repeat installs and preservation of a pre-existing skill passed across the source launcher smoke test | The checkout launcher reads the source tree |
| BO-43 | 16 planner and five consumable release checks passed | No real registry writes or partial release recovery |
| BO-45, BO-50, BO-57 | 23 Bun tests passed across five files, including 20 keeper and restart checks | No live daemon, upgrade or cross-account messaging |
| BO-48 | 36 List, Kanban and filter tests passed in the fixture timezone. One time-of-day assertion failed under UTC | No end-to-end LiveView session |
| BO-49, BO-50 | Pinned Khala listener checksums matched | The 16 Elixir wake cases were inspected only |

## Local consumers

Package installation may contact npm. The tests used local source copies, clean tarball installs and a packed host fixture. The docs renderer used the website’s installed docs dependencies. The browser check used the website’s Playwright version and Chromium 156. The commands below prepare equivalent dependencies in the disposable copy.

```sh
for pkg in aiur-contracts aiur-conversation aiur-style; do
  (cd "packages/$pkg" && npm ci --ignore-scripts --no-audit --no-fund &&
    npm run build --if-present && npm test)
done
(cd packages/aiur-build-order && npm run pack:check)
for pkg in aiur-build-order aiur-build-activity aiur-ticket-detail; do
  (cd "packages/$pkg" && npm test && node --test --test-isolation=none test/*.test.mjs &&
    npm pack --pack-destination "$scratch/consumer")
done
(cd packages/aiur-style && npm pack --ignore-scripts --pack-destination "$scratch/consumer")
(cd website/docs-app && bun install --frozen-lockfile &&
  node --test --test-isolation=none scripts/test-components*.mjs)
(cd website && npm ci --no-audit --no-fund)
ln -s "$PWD/website/node_modules" src/browser/node_modules
(cd src/browser && AIUR_ACTIVITY_BROWSER=/usr/bin/chromium npm run test:build-activity-host)
```

The following reproduces the import, headless read and graph checks. A reverse dependency deliberately creates a cycle. The renderer accepts the projected document, so callers must validate the plan before rendering it.

```sh
(
  cd "$scratch/consumer"
  printf '{"name":"aiur-audit-consumer","private":true,"type":"module"}' >package.json
  npm install --offline --ignore-scripts --no-audit --no-fund ./*.tgz
  node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { parseBuildOrder } from 'aiur-build-order'
import { TicketDetailController } from '@aiur/ticket-detail'
for (const id of ['aiur-style', 'aiur-style/tokens', '@aiur/build-activity', '@aiur/ticket-detail/view']) {
  console.log(id, Object.keys(await import(id)))
}
const controller = new TicketDetailController({ read: async () => ({ identifier: '643', version: 'v1' }) })
console.log(await controller.load(), controller.state.version)
const doc = JSON.parse(readFileSync('../source/packages/aiur-build-order/fixtures/build-order.v1.json', 'utf8'))
const edge = doc.edges.find(item => item.kind === 'depends_on')
doc.edges.push({ ...edge, from: edge.to, to: edge.from })
console.log('Renderer accepts cycle', parseBuildOrder(doc).ok)
JS
)
```

| Scope | Observed result | Limit |
| --- | --- | --- |
| BO-40 | 49 renderer tests and the isolated pack check passed. HTML and SVG rendered, bad JSON was rejected and the added cycle parsed | No standalone planner package |
| BO-42, BO-56 | 16 baseline docs projection, diagram and render tests passed | No live deployment evidence |
| BO-44, BO-51 | 176 contracts and 34 conversation tests passed. These overlap the BO-04 and BO-60 checks | UI tests cannot establish transcript storage or Rust binding parity |
| BO-47 | 25 Node tests and 29 unit tests passed. Local JS and token exports loaded | React emitted test environment warnings. Mixed-theme host isolation remains open |
| BO-58, BO-59 | Three activity tests and seven detail tests passed. The local reader returned v1. The packed Chromium host passed two-repository selection, four views, pagination, keyboard focus and a 390 px modal check | No real tracker or OGM deployment |

The first environment lacked writable npm cache space, external package access and subprocess output for the isolated pack check. Reruns used a temporary cache and the permitted network and subprocess environment. The docs tests were repeated with their dependencies and Vite’s socket available. Node’s file-level summaries were expanded using `--test-isolation=none` where needed. Test counts above count each test once.

## Public distribution and evidence limits

On December 16 the public registry returned 404 for the first five names below. That leaves publication unconfirmed. The latest aiur-style was 0.0.0 while the checkout declared 0.1.0. The latest aiur-cli was 0.0.8 and its nightly tag resolved to 0.0.9-nightly.d3bcd74. Neither inspected CLI archive listed the skill installer or bundled skill tree. The nightly archive included restart scripts. The registry reported khala-cli 0.4.29.

```sh
for pkg in @aiur/contracts @aiur/conversation @aiur/build-activity @aiur/ticket-detail aiur-build-order aiur-style aiur-cli khala-cli; do
  npm view "$pkg" version repository.url || continue
done
npm view aiur-cli dist-tags
for version in 0.0.8 0.0.9-nightly.d3bcd74; do
  npm pack "aiur-cli@$version" --ignore-scripts --pack-destination "$scratch"
  tar -ztf "$scratch/aiur-cli-$version.tgz"
done
```

Reviewed [Khala’s published package manifest](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/npm/package.json), [private web workspace package](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/apps/web/package.json) and [local acceptance specification](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/agent/src/local/acceptance.e2e.test.ts). Its [settings](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/docs/settings.md#L24-L36) allow a direct Async ping to wake an idle agent while the [user guide](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/docs/user-guide.md#L140) describes no wake. Check each provider before promising wake behavior.

BO-41 and BO-55 also use the shared [skill procedures](../area-12.md), and BO-44 checks an [existing consumer bridge](../area-01.md#bo-44). BO-46, BO-52, BO-53 and BO-54 rely on source, callers, tests and package boundaries. Elixir and Mix were unavailable. No live TUI, remote MCP, setup wizard, account changes, paid trials or deployments ran.
