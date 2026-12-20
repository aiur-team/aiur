import { expect, test } from '@playwright/test'
import { readFile, readdir, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { checkDocsProse, markdownFiles, proseBeforeTables, sentenceCount } from '../../scripts/check-docs-prose.mjs'
import { assertSyntheticContent, assertSyntheticMeters, assertSyntheticUsage, expectedUsage } from '../scripts/dashboard-capture-safety.mjs'

// Each surface's screenshot belongs on the page that explains that surface. The
// GUI guide keeps exactly one, so it stays a short index rather than a
// duplicate of Concepts.
const surfacePages = {
  'build': 'docs-app/concepts/build-history.md',
  'commands': 'docs-app/concepts/commands.md',
  'streamdeck': 'docs-app/guide/stream-deck.md'
} as const

// One screenshot per documented dashboard surface. Adding a mapping above
// means adding it to website/scripts/capture-dashboard.mjs and recapturing.
const surfaces = Object.keys(surfacePages)
const expectedAssets = surfaces.map((surface) => `${surface}-dark.png`).sort()

function imagePathsIn(markdown: string): string[] {
  return [...markdown.matchAll(/<img src="(\/images\/dashboard\/[a-z-]+-dark\.png)"/g)].map(
    ([, imagePath]) => imagePath
  )
}

function headingSlugs(markdown: string): string[] {
  return [...markdown.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map(([, heading]) =>
    heading.replace(/`/g, '').toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/\s+/g, '-')
  )
}

async function referenceText(websiteRoot: string, name: 'cli' | 'configuration'): Promise<string> {
  const directory = path.join(websiteRoot, 'docs-app/reference')
  const pages = (await readdir(directory)).filter((file) =>
    file.startsWith(`${name}-`) && file.endsWith('.md')
  ).sort()
  return (await Promise.all([`${name}.md`, ...pages].map((file) => readFile(path.join(directory, file), 'utf8')))).join('\n')
}

test('every dashboard surface screenshot is published on the page that explains it', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')

  for (const [surface, page] of Object.entries(surfacePages)) {
    const markdown = await readFile(path.join(websiteRoot, page), 'utf8')
    const imagePaths = imagePathsIn(markdown)

    expect(imagePaths, `${page} must show ${surface}-dark.png`).toContain(
      `/images/dashboard/${surface}-dark.png`
    )
    expect(markdown, `${page} must label its screenshot as fixture data`).toContain('synthetic')

    for (const imagePath of imagePaths) {
      const bytes = await readFile(path.join(websiteRoot, 'public', imagePath))
      expect(bytes.byteLength).toBeGreaterThan(1_000)
    }
  }
})

test('the GUI guide keeps exactly one screenshot', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')
  const guide = await readFile(path.join(websiteRoot, 'docs-app/guide/gui.md'), 'utf8')
  const imagePaths = imagePathsIn(guide)

  expect(guide).toContain('# GUI')
  // The guide's one image shows the page operators land on: the Build home `/`.
  expect(imagePaths).toEqual(['/images/dashboard/build-dark.png'])

  const bytes = await readFile(path.join(websiteRoot, 'public', imagePaths[0]))
  expect(bytes.byteLength).toBeGreaterThan(1_000)
})

test('published entry points stay synchronized and portable', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')
  const repoRoot = path.resolve(websiteRoot, '..')
  const [repoReadme, npmReadme, netlify] = await Promise.all([
    readFile(path.join(repoRoot, 'README.md'), 'utf8'),
    readFile(path.join(repoRoot, 'packaging/npm/aiur-cli/README.md'), 'utf8'),
    readFile(path.join(websiteRoot, 'netlify.toml'), 'utf8')
  ])

  expect(npmReadme).toBe(repoReadme)
  expect(repoReadme).toMatch(/`aiur skills install` to link the bundled skills for Claude and Codex/)
  expect(repoReadme).toContain('https://github.com/aiur-team/aiur/blob/main/LICENSE')
  expect(netlify).toMatch(
    /\[\[redirects\]\]\s+from = "\/docs\/guide\/executor-control-center"\s+to = "\/docs\/guide\/gui"\s+status = 301/
  )
  for (const alias of ['login-profiles', 'model-registry']) for (const suffix of ['', '.html']) {
    const from = `from = "/docs/components/${alias}${suffix}"`
    const rule = netlify.split('[[redirects]]').find(block => block.includes(from))
    expect(rule, from).toMatch(/to = "\/docs\/components\/group-providers"\s+status = 301\s+force = true/)
  }
})

test('parity guides are linked and contain their operational contracts', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')
  const [index, quickStart, dashboard, streamDeck, sidecarRunbook, cli, operating, config] = await Promise.all([
    readFile(path.join(websiteRoot, 'docs-app/v0/index.md'), 'utf8'),
    readFile(path.join(websiteRoot, 'docs-app/guide/quick-start.md'), 'utf8'),
    readFile(path.join(websiteRoot, 'docs-app/guide/gui.md'), 'utf8'),
    readFile(path.join(websiteRoot, 'docs-app/guide/stream-deck.md'), 'utf8'),
    readFile(path.join(websiteRoot, '../packages/streamdeck/README.md'), 'utf8'),
    referenceText(websiteRoot, 'cli'),
    readFile(path.join(websiteRoot, 'docs-app/concepts/operating-aiur.md'), 'utf8'),
    readFile(path.join(websiteRoot, 'docs-app/.vitepress/config.ts'), 'utf8')
  ])

  expect(index).toContain('[Operate the Stream Deck](/guide/stream-deck)')
  expect(quickStart).toContain('[GUI](/guide/gui)')
  expect(config).toContain("{ text: 'GUI', link: '/guide/gui' }")
  expect(config).toContain("{ text: 'Stream Deck', link: '/guide/stream-deck' }")
  expect(dashboard).toContain('| **Build** | `/`')
  expect(dashboard).toContain('[Continuous build history](/concepts/build-history)')
  expect(dashboard).not.toContain('| **Units** | `/`')
  expect(dashboard).not.toContain('| **Units** (rollback)')
  expect(dashboard).toContain('| `/units` | Permanent redirect to /, preserving the query string. |')
  expect(dashboard).toContain('| **Commands** | `/commands`')
  expect(dashboard).toContain("Old Build Order links redirect here: `/build-orders/<root>` opens the home focused on the root's imported feature `bo-<root>`.")
  expect(dashboard).toContain('| **Analytics** | `/analytics`')
  expect(dashboard).toContain('| **Streamdeck** | `/streamdeck`')
  expect(dashboard).toContain('browser emulator for the physical Stream Deck + sidecar')
  expect(streamDeck).toContain('Mic is press-and-hold, not a click')
  expect(streamDeck).toContain('| Agent states | `error` → `command` → `retrying` → `active` → `ci_wait` → `usage_limited` → `parked` → `paused` → reason states → unknown |')
  expect(streamDeck).toContain('The supported deployment is Arch Linux on x64 glibc 2.28+')
  expect(streamDeck).toContain('## Physical sidecar status')
  expect(streamDeck).toContain('`STREAMDECK_BRIGHTNESS`')
  expect(streamDeck).toContain('`~/.config/aiur/streamdeck.env`')
  expect(streamDeck).toContain('the sidecar sends it as a bearer credential and its scope controls API access.')
  expect(streamDeck).not.toContain('the sidecar stores the dashboard credentials and re-mints the token itself over HTTP Basic')
  expect(streamDeck).toContain('reconnects after device hotplug, suspend, or a dashboard disconnect')
  expect(streamDeck).toContain('including ALSA, USB, and Bluetooth devices')
  expect(streamDeck).not.toContain('pair the sidecar by creating')
  expect(streamDeck).not.toContain('the sidecar renders device bitmaps')
  expect(streamDeck).not.toMatch(/pw-dump|pactl|parec|parity vectors|key-face contract|hardware proof|AgentChat/i)
  expect(sidecarRunbook).toMatch(/production\s+sidecar opens the device, connects to the\s+authenticated Aiur Phoenix channel/)
  expect(sidecarRunbook).toContain('`AIUR_PHOENIX_URL`')
  expect(sidecarRunbook).toContain('`AIUR_CLIENT_TOKEN`')
  expect(sidecarRunbook).toContain('is sent as a bearer credential rather than exchanged from')
  expect(sidecarRunbook).toContain('physically replug')
  expect(sidecarRunbook).toContain('does not recover a failed image transfer or issue a device reset on this path')
  expect(sidecarRunbook).not.toContain('let the sidecar perform its key-stream reset and device reset')
  expect(cli).toContain('## Dashboard page commands')
  expect(cli).toContain('it never becomes `0`, `[]`, or `{}` merely because the command could not measure it')
  expect(cli).toContain('`aiur ask --done ASK-ID`')
  expect(cli).toContain('An open **blocking** ask is also printed by plain `aiur status`')
  expect(cli).toContain('**Dispatch needs `agent:todo`.**')
  expect(cli).toContain('**Global pause is durable.**')
  expect(cli).toContain('**CI readiness uses an operator-only token.**')
  expect(cli).toContain('**A base refresh affects approval ownership.**')
  expect(operating).toContain('## Hourly meta-check')
  expect(operating).toContain('**before dispatching**')
  expect(operating).toContain('inspect its durable follow-up with `aiur findings`')
  expect(operating).toContain('`aiur findings --unfiled`')
  expect(operating).toContain('`~/.aiur/repo/<owner>/<repo>/meta/retros/<boot-id>.md`')
  expect(operating).toContain("`aiur findings --record '<json>' --repo <owner>/<repo>`")
})

test('capture inputs and checked-in assets stay example-only', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')
  // The fixture is split across sibling files; the assertions below cover them all.
  const fixture = (
    await Promise.all(
      ['fixture', 'data', 'fleet', 'provider'].map((part) =>
        readFile(path.join(websiteRoot, `../src/test/manual/executor_control_center_docs_${part}.exs`), 'utf8')
      )
    )
  ).join('\n')
  const meterFixture = await readFile(
    path.join(websiteRoot, '../src/test/manual/executor_control_center_docs_meter_source.exs'),
    'utf8'
  )
  const fixtureSources = `${fixture}\n${meterFixture}`
  const captureScript = await readFile(path.join(websiteRoot, 'scripts/capture-dashboard.mjs'), 'utf8')
  const captureSafety = await readFile(path.join(websiteRoot, 'scripts/dashboard-capture-safety.mjs'), 'utf8')
  const assetsRoot = path.join(websiteRoot, 'public/images/dashboard')
  const assets = (await readdir(assetsRoot)).filter((asset) => asset.endsWith('.png')).sort()

  expect(fixture).toContain('example.test')
  expect(fixture).toContain('EX-142')
  expect(fixture).toContain('kind: memory')
  expect(fixture).toContain('synthetic_workflow')
  expect(fixtureSources).not.toMatch(/\.aiur\/config|github\.com|its-everdred|AIUR-\d+/i)

  // The fixture must never start the live provider-meter probes: they read the
  // operator's real Claude and Codex account quota over HTTP. Synthetic meters
  // are installed through the endpoint's :provider_meter_source seam instead.
  expect(fixture).toContain('provider_meter_source: MeterSource')
  expect(fixtureSources).not.toMatch(/ProviderMeterRefresh\.start_link|ProviderMeterProjection\.start_link/)
  expect(meterFixture).toContain('example-account-codex')
  expect(meterFixture).toContain('example-account-claude')
  // Likewise the GitHub quota card: started, but with refreshing disabled.
  expect(fixture).toContain('refresh?: false')
  // Build Order and Stream Deck render from fixture data, never a live source.
  expect(fixture).toContain('build_order_planning_pack')
  expect(fixture).toContain('streamdeck_snapshot_fun')
  // The Build home page renders the frozen design dataset, never the History store.
  expect(fixture).toContain('build_data_source')
  expect(fixture).toContain('FixtureSource')
  // The design data has a "retries" agent state the daemon never emits; the docs image must not show it.
  expect(fixture).toContain('defp emitted(%{"agent" => %{"state" => "retries"}}')
  expect(captureScript).toContain('assertSyntheticUsage')
  expect(captureScript).toContain('readySelector')

  expect(captureScript).toContain('allocatePort')
  expect(captureScript).toContain('assertSyntheticContent')
  expect(captureScript).toContain('AIUR_DOCS_TMP: docsTmp')
  expect(captureScript).toContain('rm(fixture.docsTmp')
  expect(captureScript).toContain('AIUR_DASHBOARD_USERNAME: ""')
  expect(captureScript).toContain('GITHUB_TOKEN: _githubToken')
  expect(captureScript).toContain('ELEVENLABS_API_KEY: _elevenLabsApiKey')
  expect(captureScript).toContain('OPENROUTER_MANAGEMENT_KEY: _openRouterManagementKey')
  expect(captureScript).toContain('assertMetersAreSynthetic')
  expect(captureSafety).toContain('forbiddenPatterns')
  expect(captureSafety).toContain('its-everdred')
  expect(captureSafety).toContain('its-applekid')
  expect(captureScript).not.toContain('4099')
  expect(captureScript).not.toContain('mobile')
  expect(assets).toEqual(expectedAssets)

  for (const surface of surfaces) {
    const bytes = await readFile(path.join(assetsRoot, `${surface}-dark.png`))
    const dimensions = pngDimensions(bytes)
    // Desktop-width capture. The dashboard shell is a hair narrower than the
    // 1280px viewport (page gutter), so accept any solid desktop width.
    expect(dimensions.width).toBeGreaterThan(1100)
    expect(dimensions.height).toBeGreaterThan(600)
    expect(bytes.byteLength).toBeGreaterThan(20_000)
    // Checked-in documentation assets stay small enough to ship with the site.
    expect(bytes.byteLength).toBeLessThan(500_000)
  }
})

test('capture safety rejects operator-shaped data', () => {
  const synthetic = {
    url: 'http://127.0.0.1:4099/',
    html: '<main>example-account EX-142 example/repository</main>',
    visibleText: 'EX-142 example/repository',
    marker: 'example/repository'
  }

  expect(() => assertSyntheticContent(synthetic)).not.toThrow()
  expect(() => assertSyntheticContent({ ...synthetic, html: '<main>EX-142</main>' })).toThrow('synthetic fixture markers are missing')
  expect(() => assertSyntheticContent({ ...synthetic, visibleText: 'its-applekid EX-142' })).toThrow('matched real operator state')
  expect(() => assertSyntheticContent({ ...synthetic, visibleText: 'REAL-142 example/repository' })).toThrow('non-fixture ticket identifiers')
  const modelRows = [
    '<div class="rs-model"><span class="rs-name">Codex</span><i style="width:61%"></i><i style="width:47%"></i></div>',
    '<div class="rs-model"><span class="rs-name">Claude</span><i style="width:34%"></i><i style="width:58%"></i></div>'
  ]
  // Build has no "example" text, so it names its own markers; every one must be present.
  const build = { ...synthetic, html: '<main>Flaky websocket reconnect Rate-limit backoff ceiling</main>', markers: ['Flaky websocket reconnect', 'Rate-limit backoff ceiling'] }
  expect(() => assertSyntheticContent(build)).not.toThrow()
  expect(() => assertSyntheticContent({ ...build, html: '<main>Flaky websocket reconnect</main>' })).toThrow('synthetic fixture markers are missing')
  expect(() => assertSyntheticContent({ ...build, markers: [] })).toThrow('synthetic fixture markers are missing')
  expect(() => assertSyntheticMeters({ url: synthetic.url, modelRows, required: true })).not.toThrow()
  expect(() => assertSyntheticMeters({ url: synthetic.url, modelRows: [], required: false })).not.toThrow()
  expect(() => assertSyntheticMeters({ url: synthetic.url, modelRows: [], required: true })).toThrow('Codex model meter does not match')
  expect(() => assertSyntheticMeters({ url: synthetic.url, modelRows: [modelRows[0], modelRows[1].replace('58%', '57%')], required: true })).toThrow('Claude model meter does not match')
})

test('usage-strip safety rejects non-fixture meters', () => {
  const url = 'http://127.0.0.1:4099/'
  const usage = {
    apis: [{ name: 'GitHub', lines: [{ acc: [5] }, { acc: [0] }] }],
    providers: [
      { name: 'Claude', session: { acc: [1, 3] }, weekly: { acc: [96, 86] } },
      { name: 'Codex', session: { acc: [0] }, weekly: { acc: [0] } },
      { name: 'DeepSeek', credits: { pct: 2 } }
    ]
  }
  // Zero readings prove nothing: a defaulted meter also draws 0%.
  const expected = expectedUsage(usage)
  expect(expected).toEqual([
    { name: 'GitHub', used: [5] },
    { name: 'Claude', used: [1, 3, 96, 86] },
    { name: 'DeepSeek', used: [2] }
  ])
  const rows = [
    { name: 'GitHub', widths: ['5%', '0%'] },
    { name: 'Claude', widths: ['1%', '3%', '96%', '86%'] },
    { name: 'Codex', widths: ['0%', '0%'] },
    { name: 'DeepSeek', widths: ['2%'] }
  ]
  expect(() => assertSyntheticUsage({ url, rows, expected })).not.toThrow()
  expect(() => assertSyntheticUsage({ url, rows: [], expected })).toThrow('GitHub usage meter does not match')
  expect(() => assertSyntheticUsage({ url, rows: rows.filter((row) => row.name !== 'DeepSeek'), expected })).toThrow('DeepSeek usage meter does not match')
  expect(() => assertSyntheticUsage({ url, rows: rows.map((row) => row.name === 'Claude' ? { ...row, widths: ['1%', '3%', '95%', '86%'] } : row), expected })).toThrow('Claude usage meter does not match')
  expect(() => assertSyntheticUsage({ url, rows, expected: [] })).toThrow('no non-zero usage readings')
})

test('docs group operator surfaces and API guidance without dense prose', async () => {
  const websiteRoot = path.resolve(import.meta.dirname, '..')
  const docsRoot = path.join(websiteRoot, 'docs-app')
  const markdownPaths = await markdownFiles(docsRoot)
  const markdown = await Promise.all(markdownPaths.map(async (file) => [file, await readFile(file, 'utf8')] as const))
  const byRelativePath = new Map(markdown.map(([file, contents]) => [path.relative(docsRoot, file), contents]))
  const sidebar = await readFile(path.join(docsRoot, '.vitepress/config.ts'), 'utf8')
  const configuration = await referenceText(websiteRoot, 'configuration')
  const github = byRelativePath.get('apis/github.md') ?? ''
  const githubPolling = byRelativePath.get('apis/github-polling.md') ?? ''
  const githubBudgets = byRelativePath.get('apis/github-budgets.md') ?? ''
  const githubCosts = byRelativePath.get('apis/github-costs.md') ?? ''
  const githubWebhooks = byRelativePath.get('apis/github-webhooks.md') ?? ''
  const githubAuth = byRelativePath.get('apis/github-auth.md') ?? ''
  const githubAgentCache = byRelativePath.get('apis/github-agent-cache.md') ?? ''
  const elevenLabs = byRelativePath.get('apis/elevenlabs.md') ?? ''
  const streamDeck = byRelativePath.get('guide/stream-deck.md') ?? ''

  expect(sidebar).toContain("text: 'Interfaces'")
  expect(sidebar).toContain("text: 'APIs'")
  expect(sidebar).toMatch(/text: 'Interfaces'[\s\S]*text: 'TUI'[\s\S]*text: 'CLI'[\s\S]*text: 'GUI'[\s\S]*text: 'Stream Deck'/)
  expect(sidebar).toMatch(/text: 'Concepts'[\s\S]*text: 'Skills'/)
  expect(sidebar).toMatch(/text: 'APIs'[\s\S]*text: 'GitHub'[\s\S]*text: 'ElevenLabs'/)
  expect(sidebar).toContain("link: '/apis/github-polling'")
  expect(sidebar).toContain("link: '/apis/github-budgets'")
  expect(sidebar).toContain("link: '/apis/github-costs'")
  expect(sidebar).toContain("link: '/apis/github-webhooks'")
  expect(sidebar).toContain("link: '/apis/github-auth'")
  expect(sidebar).toContain("link: '/apis/github-agent-cache'")
  expect(github).toContain('/apis/github-polling')
  expect(githubPolling).toContain('## Poll cadence')
  expect(githubBudgets).toContain('### Reading these numbers without fooling yourself')
  expect(githubCosts).toContain('Actions attempts (`ci_recovery`)')
  expect(githubWebhooks).toContain('`AIUR_GITHUB_WEBHOOK_SECRET`')
  expect(githubAuth).toContain('## GitHub App authentication')
  expect(githubAuth).toContain('## Human-review base checks')
  expect(githubAgentCache).toContain('## Shared agent reads')
  expect(headingSlugs(github)).toEqual(expect.arrayContaining([
    'repository-setup-from-global-defaults',
    'what-aiur-polls',
    'build-order-membership-recovery',
    'credential-pooling',
    'what-pooling-is-worth',
    'human-review-base-checks',
    'experiment-window-evidence'
  ]))
  for (const [, contents] of markdown) {
    for (const [, target, fragment] of contents.matchAll(/\]\(\/(apis\/github-[^)#]+)#([a-z0-9-]+)\)/g)) {
      const targetMarkdown = byRelativePath.get(`${target}.md`) ?? ''
      expect(headingSlugs(targetMarkdown), `${target}#${fragment} must target a heading`).toContain(fragment)
    }
  }
  for (const [name, contents] of Object.entries({ github, githubPolling, githubBudgets, githubCosts, githubWebhooks, githubAuth, githubAgentCache })) {
    expect(contents.split('\n').length, `${name} exceeds the 500-line docs limit`).toBeLessThanOrEqual(500)
  }

  expect(configuration).not.toContain('## GitHub webhook receiver')
  expect(configuration).not.toContain('### Choosing a poll interval')
  expect(configuration).not.toContain('### How widening interacts with polling')
  expect(githubWebhooks).toContain('`POST /api/v1/github/webhook`')
  expect(githubWebhooks).toContain('`AIUR_GITHUB_WEBHOOK_SECRET`')
  expect(githubWebhooks).toContain('`pull_request_review_thread`')
  expect(githubWebhooks).toContain('scheduled comment sweep remains the loss-recovery')
  expect(githubAuth).toContain('`hooks.aiur.dev`')
  expect(githubAuth).toContain('catch-all `404`')
  expect(githubAuth).toContain('No inbound firewall rule')
  expect(elevenLabs).toContain('Speech to Text')
  expect(elevenLabs).toContain('`User`')
  expect(elevenLabs).toContain('Text to Speech')
  expect(elevenLabs).toContain('audio-minute')
  expect(elevenLabs).toContain('character pool')
  expect(streamDeck).not.toContain('## Shared key-face contract')
  expect(streamDeck).not.toContain('### Audio path')

  expect(await checkDocsProse(docsRoot)).toEqual([])

  for (const [file, contents] of markdown) {
    for (const paragraph of proseBeforeTables(contents)) {
      expect(sentenceCount(paragraph), `${path.relative(docsRoot, file)} has more than one sentence above a table: ${paragraph}`).toBeLessThanOrEqual(1)
    }
  }
})

test('local docs prose CLI accepts 360 characters and rejects 361 in nested Markdown', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'docs-prose-3229-'))
  const script = path.resolve(import.meta.dirname, '../../scripts/check-docs-prose.mjs')
  try {
    await mkdir(path.join(root, 'guide'))
    const file = path.join(root, 'guide/planted.md')
    await writeFile(file, `${'a'.repeat(180)}\n${'b'.repeat(179)}\n`)
    const passing = spawnSync(process.execPath, [script, root], { encoding: 'utf8' })
    expect(passing.status, passing.stderr).toBe(0)
    await writeFile(file, `${'a'.repeat(180)}\n${'b'.repeat(180)}\n`)
    const failing = spawnSync(process.execPath, [script, root], { encoding: 'utf8' })
    expect(failing.status).toBe(1)
    expect(failing.stderr).toContain('guide/planted.md: 361 characters (max 360)')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function pngDimensions(bytes: Buffer): { width: number, height: number } {
  expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}
