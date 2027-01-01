import type { Tree } from './revisions.mts'

/** Keep only the last successful parse per path. Resolution belongs to the current tree. */
export function reuseImports(parse: (file: string, code: string) => string[]) {
  const last = new Map<string, { code: string, names: readonly string[] }>()
  return (file: string, code: string) => {
    const prior = last.get(file)
    if (prior && prior.code === code) return prior.names
    const names = Object.freeze(parse(file, code))
    last.set(file, { code, names })
    return names
  }
}

export const review = 'docs/research/2026-12-15-aiur-v1-component-review/'
export const design = review + 'implementation/'
const reuse = 'docs/research/2026-12-17-reuse-options/'
const volunteers = 'docs/research/2026-12-17-volunteer-agents/'
const catalog = [
  review + 'inventory.json', design + 'graph.json', design + 'integration/groups.json',
  design + 'additions/login-profiles/component.json',
]

/** The index and package build both depend on the generator's source selection. */
export function apiGenerator(path: string) {
  return path === 'scripts/api-docs.mts' || path.startsWith('scripts/api-docs/')
}

export const wireFolder = 'checks/shared-contracts-rust/'
export const wireFixture = 'components/shared-contracts/fixtures/versions.json'
export const wireModel = 'docs/formal/BO-04.mts'
const outside = 'components/shared-contracts/test/outside-consumer'
export const wireInputs = new Set([
  wireModel, wireFixture, outside + '.mts', outside + '.test.mts',
  ...['Cargo.toml', 'Cargo.lock', 'reader.rs'].map(f => wireFolder + f),
])

const packet = ['docs/v1.mts', 'components/verify/SKILL.md', '.agents/skills/aiur-verify/SKILL.md']
const assignmentPacket = [...packet, 'docs/standalone.mts', 'components/verify/tools/check.mts']
const standalonePacket = ['docs/spec/volunteer-agents.md', 'docs/formal/Donate.mts']
const writerPacket = [
  ...assignmentPacket, 'components/group-runner/examples/assignment.mts',
  ...['ponytail', 'tdd', 'typescript'].map(name => '.agents/skills/aiur-' + name + '/SKILL.md'),
]
const fixtures: Record<string, string[]> = {
  'documentation-site/test/public-site.spec.ts': [
    'LICENSE', 'NOTICE', 'scripts/packages/compile.mts', 'components/conversation-widget/src/media.ts',
    'components/conversation-widget/package.json', 'components/documentation-site/src/publication.ts',
    'components/documentation-site/examples/embed.md',
    'components/group-build-order/styles/review.css', 'components/ui-kit/styles/scoped-controls.css',
  ],
  'group-runner/test/profile.test.mts': packet,
  'group-runner/test/handoff.test.mts': packet,
  'group-runner/features.test.mts': ['components/group-runner/examples/peer.mts'],
  'group-runner/examples/delegate.test.mts': [
    'components/group-runner/examples/delegate.mts', 'LICENSE', 'NOTICE', 'scripts/packages/compile.mts',
  ],
  'group-runner/examples/assignment.test.mts': [
    ...assignmentPacket, ...standalonePacket,
    ...['code-review', 'ponytail', 'tdd', 'typescript', 'bash', 'rust'].map(name => '.agents/skills/aiur-' + name + '/SKILL.md'),
  ],
  'group-scheduler/examples/team.test.mts': writerPacket,
  'group-scheduler/examples/pickup.test.mts': [
    ...writerPacket, ...standalonePacket, 'components/group-scheduler/examples/pickup.mts',
    '.github/ci/package.json', '.github/ci/package-lock.json',
  ],
  // It runs the Telemetry test with the read recorder and compares the exact files that this test opens.
  'group-scheduler/examples/local-check.test.mts': [
    'components/group-scheduler/examples/check-reads.mts', 'components/group-telemetry/examples/invocations.test.mts',
  ],
  'group-skills/features.test.mts': ['.agents/skills/aiur-tdd/SKILL.md', '.agents/skills/aiur-typescript/SKILL.md'],
  'group-build-order/features.test.mts': [design + 'graph.json'],
  'group-delivery/features.test.mts': ['scripts/test-components.mts'],
  'verify/test/native.test.ts': ['components/verify/tools/native.bash'],
  'verify/test/models.test.ts': ['components/verify/tools/models.mts'],
  'verify/test/page.test.ts': ['components/verify/examples/public.json', 'components/verify/src/page.css'],
  'verify/test/tool.test.ts': ['components/verify/tools/check.mts'],
  'donate/feedback.test.mjs': ['components/donate/review.sh'],
  'donate/cli.test.mjs': ['components/donate/test-services.mjs', 'components/donate/SKILL.md'],
  'donate/plan.mjs': ['components/donate/project.json', ...['graph.json','tracker.json','tools/allowed-paths.mjs',
    'launch/order.json','launch/donate-scopes.json'].map(path => design + path)],
}

function readsPacket(path: string) {
  if (path.startsWith(review)) {
    const key = path.slice(review.length)
    return /^(?:(?:plan|inventory)\.json|audit\/.*\.json|implementation\/(?:.*\.m[jt]s|(?:graph|tracker)\.json|sources\/.*\.json|tickets\/V1-01-B\.md))$/.test(key)
      || /^implementation\/(?:integration\/.*\.json|launch\/(?:ROLES\.md|.*\.json)|integration\/(?:reviews\/01-13|SKILLS|steering\/README)\.md)$/.test(key)
  }
  return path.startsWith(reuse) && /\.(?:json|mts)$/.test(path)
}

/** Include inputs opened by path, data files and subprocesses. Check both trees for directory membership. */
export function addFileReads(path: string, edge: (from: string, to: string) => void) {
  const feeds = (relative: string) => edge(path, 'components/' + relative)
  for (const [consumer, inputs] of Object.entries(fixtures)) if (inputs.includes(path)) feeds(consumer)
  if (wireInputs.has(path) && path !== outside + '.test.mts') edge(path, outside + '.test.mts')
  if (catalog.includes(path)) edge(path, 'docs/formal/catalog.mts')
  if (readsPacket(path) || catalog.includes(path)) edge(path, 'docs/v1.mts')
  if (/^docs\/formal\/(?:BO-77|BO-01|Aiur|flows\/Resume)(?:\.mts|\/)/.test(path)) feeds('verify/test/tool.test.ts')
  // The packet fixtures run the model of #9172.
  if (/^docs\/formal\/BO-30(?:\.mts|\/)/.test(path)) {
    feeds('group-runner/examples/assignment.test.mts')
    feeds('group-scheduler/examples/team.test.mts')
    feeds('group-scheduler/examples/pickup.test.mts')
  }
  if (path.startsWith(volunteers) && path.endsWith('.md')) feeds('donate/cli.test.mjs')
  if (/^components\/donate\/(?!.*\.test\.)[^/]+\.mjs$/.test(path)) feeds('donate/cli.test.mjs')
}

/** A moved reader must never quietly lose the fixture it used to open. */
export function validateInputs(head: Tree) {
  for (const path of wireInputs) if (!head.has(path)) throw Error('Missing declared wire check input: ' + path)
  for (const [file, inputs] of Object.entries(fixtures)) {
    for (const path of ['components/' + file, ...inputs]) if (!head.has(path))
      throw Error('Missing declared test input or consumer: ' + path)
  }
}
