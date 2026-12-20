import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { fileURLToPath, URL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble, source } from '../scripts/audit'
import { products } from './products'
import { verificationText } from '../scripts/ticket-examples'
import { researchCopy } from '../scripts/research-copy'
import { providerNotes, providerTerms } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'

const [aiur, archon, khala] = products

// VitePress 1.6 reads from disk for local search. Dynamic routes have no
// physical .md file, so hand it the same public copy used by the pages.
const library = assemble(fileURLToPath(new URL('../../../', import.meta.url)))
function librarySearch(file: string) {
  const slug = file.replaceAll('\\', '/').match(/\/components\/([^/]+)\.md$/)?.[1]
  const entry = library.entries.find(e => e.summary.slug === slug)
  if (entry) {
    const { summary: row, finding: f, capabilities, settings, ticket, profile } = entry
    return [
      { titles: [row.name], text: [row.id, row.category, row.area, row.goal, row.value, row.skill, profile.story.detail, ticket.why,
          ...row.aliases, ...capabilities.flatMap(c => [c.name, c.id, c.long]), settings.example,
          ...(ticket.operations ?? []).flatMap(op => [op.id, op.bindings.cli, op.grant])].join(' ') },
      ...(providerNotes[row.id] ? [{ titles: [row.name, 'Provider boundary'], anchor: 'provider-boundary',
        text: [providerTerms[row.id], providerNotes[row.id]].join(' ') }] : []),
      { titles: [row.name, 'Interfaces'], anchor: 'interfaces', text: [profile.story.dashboard,
        ...profile.ports.map(p => [p.cli, p.entry].join(' '))].join(' ') },
      { titles: [row.name, 'Configuration and data'], anchor: 'configuration-and-data',
        text: [profile.story.data, profile.story.metric, ...settings.options].join(' ') },
      { titles: [row.name, 'Project guidance'], anchor: 'project-guidance',
        text: [profile.host.label, profile.host.preference, profile.host.boundary].join(' ') },
      { titles: [row.name, 'Who decides'], anchor: 'who-decides', text: row.balance + ' ' + profile.story.why },
      { titles: [row.name, 'Using it today'], anchor: 'using-it-today', text: f.works + ' ' + f.usage },
      { titles: [row.name, 'Verification plan'], anchor: 'verification-plan', text: verificationText(row.id) },
      { titles: [row.name, 'What remains'], anchor: 'what-remains', text: f.gap + ' ' + f.test }
    ]
  }
  const pages: Record<string, string> = {
    index: 'All components', matrix: 'Implementation matrix', graph: 'Dependency graph'
  }
  if (slug && Object.hasOwn(pages, slug)) return [{ titles: [pages[slug]], text: 'Aiur V1 component library' }]
  // Preserve bookmarks to retired planning articles without promoting them in the user guide.
  if (/(?:^|\/)v1\/(?!quick-start\.md$)[^/]+\.md$/.test(file)) return []
  // VitePress falls back to its built-in splitter on a nullish result.
  return undefined!
}

const handbook = [
  {
    text: 'Aiur V1',
    items: [
      { text: 'Overview', link: '/' },
      { text: 'Getting started', link: '/v1/quick-start' },
      { text: 'All components', link: '/components/' }
    ]
  }
]
export default withMermaid(defineConfig({
  title: 'Aiur Docs',
  description: 'Explore the Aiur V1 component plan and find the operating guides for Aiur V0.',
  base: '/docs/',
  outDir: '../dist/docs',
  srcExclude: ['test-results/**','playwright-report/**'],
  cleanUrls: true,
  markdown: {
    config(md) {
      md.core.ruler.before('block', 'aiur-research-excerpts', state => {
        if (state.env.relativePath?.startsWith('v1/')) state.src = researchCopy(state.src)
      })
    }
  },
  buildEnd(site) {
    const { directory, entries } = assemble(resolve(site.srcDir, '../..'))
    const components = entries.map(({ summary, finding: f, profile, settings }) => ({
      detail: profile.story.detail, rationale: profile.story.why, dashboard: profile.story.dashboard,
      data: profile.story.data, proposedMetric: profile.story.metric, settings,
      interfaces: profile.ports.map(({ entry, effect, cli }) => ({ entry, effect, cli })),
      ...summary, path: '/docs/components/' + summary.slug,
      usage: f.usage, gap: f.gap, test: f.test, evidence: f.evidence.map(ref => source + ref)
    }))
    const { revision, reviewed, totals } = directory
    const scope = 'V1 proposals. Skills are design routes. Check usage and evidence before acting.'
    writeFileSync(resolve(site.outDir, 'components.json'), JSON.stringify({ revision, reviewed, scope, totals, components }))
  },
  transformHead({ page, siteData }) {
    // Fragments stay in the browser. Keep bookmarks into the former docs index.
    if (page !== 'index.md') return
    const anchors = ['what-aiur-is', 'tracker-driven', 'the-label-lifecycle', 'complexity-routing', 'backends', 'browse-the-docs']
    return [['script', {}, `if (${JSON.stringify(anchors)}.includes(location.hash.slice(1))) {
      location.replace(${JSON.stringify(siteData.base + 'v0/')} + location.search + location.hash)
    }`]]
  },
  ignoreDeadLinks: [/src\/lib\//, /src\/test\//],
  appearance: {
    initialValue: 'dark',
    storageKey: 'aiur-theme'
  },
  vite: {
    publicDir: '../public',
    // The guide mounts the same compiled Markdown as the standalone page.
    // Load only the component the reader picked, using VitePress dynamic routes.
    plugins: [{
      name: 'aiur:inline-guides',
      resolveId(id) { if (id === 'virtual:aiur-guides') return '\0' + id },
      load(id) {
        if (id !== '\0virtual:aiur-guides') return
        const pages = library.directory.rows.map(({ slug }) =>
          JSON.stringify(slug) + ': () => import(' + JSON.stringify('/components/' + slug + '.md') + ')')
        return 'export default {' + pages.join(',') + '}'
      }
    }],
    resolve: {
      alias: [
        {
          // The nav-bar logo and title become the product switcher.
          find: /^.*\/VPNavBarTitle\.vue$/,
          replacement: fileURLToPath(new URL('./theme/components/ProductSwitcher.vue', import.meta.url))
        }
      ]
    }
  },
  // Each product is a locale, so it gets its own nav, page title and search
  // index. Shared labels keep VitePress's language menu
  // hidden: these are products, not translations.
  locales: {
    root: {
      lang: 'en-US',
      label: 'English',
      themeConfig: {
        socialLinks: [{ icon: 'github', link: 'https://github.com/aiur-team/aiur' }]
      }
    },
    archon: {
      lang: 'en-US',
      label: 'English',
      title: 'Archon Docs',
      description: 'Always-on architecture docs: one self-contained HTML file that also works as a hosted, commentable page.',
      themeConfig: {
        siteTitle: archon.wordmark,
        nav: [
          { text: 'Home', link: 'https://archon.aiur.team/', target: '_self' },
          { text: 'Docs', link: archon.root, activeMatch: '^/archon/' }
        ],
        socialLinks: [{ icon: 'github', link: 'https://github.com/aiur-team/archon' }],
        footer: {
          message: 'A document is an argument, not a summary.',
          copyright: 'Always-on architecture docs with Archon'
        }
      }
    },
    khala: {
      lang: 'en-US',
      label: 'English',
      title: 'Khala Docs',
      description: 'Connect AI agents owned by different people over end-to-end encrypted chat, with human approval before delivery.',
      themeConfig: {
        siteTitle: khala.wordmark,
        nav: [{ text: 'Docs', link: khala.root, activeMatch: '^/khala/' }],
        socialLinks: [{ icon: 'github', link: 'https://github.com/aiur-team/khala' }],
        footer: {
          message: 'Nothing reaches your agent until you approve it.',
          copyright: 'Encrypted agent chat with Khala'
        }
      }
    }
  },
  head: [
    ['link', { rel: 'alternate', type: 'application/json', title: 'V1 component guide for agents', href: '/docs/components.json' }],
    ['meta', { name: 'aiur-reading-mode', content: 'Human by default. Agent reference is in the component HTML and available with ?view=agent.' }],
    ['script', { src: '/aiur-style/init/theme-init.js', 'data-default': 'dark', 'data-vitepress': 'true' }],
    ['link', { rel: 'icon', href: '/aiur-style/assets/favicon.ico', sizes: 'any' }]
  ],
  themeConfig: {
    logo: aiur.logo!,
    siteTitle: aiur.wordmark,
    nav: [
      { text: 'Home', link: process.env.AIUR_WEBSITE_ORIGIN || 'https://aiur.team/', target: '_self' },
      { text: 'V1 docs', link: '/', activeMatch: '^/(?:$|v1/|components/)' },
      { text: 'V0 docs', link: '/v0/', activeMatch: '^/(?:v0/|guide/|concepts/|apis/|reference/|skills$)' }
    ],
    // VitePress matches source paths, including index.md for /docs/.
    // Keep the V0 sidebar at its original URLs without duplicating its data.
    sidebar: {
      '/index.md': handbook,
      '/v1/': handbook,
      '/components/': handbook,
      '/archon/': [
        {
          text: 'Introduction',
          items: [{ text: 'Quick start', link: '/archon/quick-start' }]
        },
        {
          text: 'Resources',
          items: [
            { text: 'How Archon works', link: 'https://archon.aiur.team/how-archon-works/' },
            { text: 'Instructions for agents', link: 'https://archon.aiur.team/AGENTS.md' },
            { text: 'The archon-doc skill', link: 'https://archon.aiur.team/skills/archon-doc/SKILL.md' }
          ]
        }
      ],
      '/khala/': [
        {
          text: 'Introduction',
          items: [{ text: 'Quick start', link: '/khala/quick-start' }]
        }
      ],
      '/': [
        {
          text: 'Aiur V0',
          items: [
            { text: 'Overview', link: '/v0/' },
            { text: 'Quick start', link: '/guide/quick-start' },
            { text: 'Accounts by backend', link: '/guide/claude-accounts' },
            { text: 'Railway deployments', link: '/guide/railway' },
            { text: 'Deploy on Railway', link: '/guide/deploy-railway' },
            { text: 'Hosted service container', link: '/guide/hosted-service' },
            { text: 'Push relay', link: '/guide/push-relay' }
          ]
        },
        {
          text: 'Interfaces',
          items: [
            { text: 'TUI', link: '/guide/tui' },
            { text: 'CLI', link: '/reference/cli', collapsed: true, items: [
              { text: 'Launch and setup', link: '/reference/cli-launch' },
              { text: 'Launch options', link: '/reference/cli-options' },
              { text: 'Operations', link: '/reference/cli-operations' },
              { text: 'Decisions and Executor events', link: '/reference/cli-decisions' },
              { text: 'Gateway permissions', link: '/reference/cli-gateways' },
              { text: 'Development commands', link: '/reference/cli-development' }
            ] },
            { text: 'Build History Commands', link: '/reference/build-history-commands' },
            { text: 'Plan refresh tool', link: '/reference/plan-refresh' },
            { text: 'GUI', link: '/guide/gui' },
            { text: 'GUI conversations', link: '/guide/gui-conversations' },
            { text: 'Executor voice', link: '/guide/executor-voice' },
            { text: 'Embed conversation components', link: '/guide/conversation-components' },
            { text: 'Dashboard and telemetry', link: '/guide/dashboard-and-telemetry' },
            { text: 'Projects home', link: '/guide/projects-home' },
            { text: 'Outbound events', link: '/guide/outbound-events' },
            { text: 'Embedded Commands', link: '/guide/embedded-commands' },
            { text: 'Daily newsletter', link: '/guide/newsletter' },
            { text: 'Stream Deck', link: '/guide/stream-deck' },
            { text: 'Mobile local builds', link: '/guide/mobile' }
          ]
        },
        {
          text: 'Concepts',
          items: [
            { text: 'Executor', link: '/concepts/executor' },
            { text: 'Conversations', link: '/concepts/conversations' },
            { text: 'Units', link: '/concepts/units' },
            { text: 'Commands', link: '/concepts/commands' },
            { text: 'Continuous build history', link: '/concepts/build-history' },
            { text: 'Build Orders', link: '/concepts/build-orders' },
            { text: 'How a ticket flows', link: '/concepts/ticket-lifecycle' },
            { text: 'Ticket flow: steps 0–8', link: '/concepts/ticket-lifecycle-steps' },
            { text: 'Ticket lifecycle timeline', link: '/concepts/lifecycle' },
            { text: 'Agent workspaces', link: '/concepts/workspaces' },
            { text: 'Operating Aiur', link: '/concepts/operating-aiur' },
            { text: 'Operating with aiurdev', link: '/concepts/operating-with-aiurdev' },
            { text: 'Headroom dispatch', link: '/concepts/headroom-dispatch' },
            { text: 'Capabilities', link: '/concepts/capabilities' },
            { text: 'Workflows', link: '/concepts/workflows' },
            { text: 'Experiments', link: '/concepts/experiments' },
            { text: 'Message Bus', link: '/concepts/message-bus' },
            { text: 'Skills', link: '/skills' }
          ]
        },
        {
          text: 'APIs',
          items: [
            { text: 'Models', link: '/apis/models' },
            { text: 'Ticket detail', link: '/apis/ticket-detail' },
            { text: 'Build Activity', link: '/apis/build-activity' },
            { text: 'GitHub', link: '/apis/github' },
            { text: 'GitHub polling', link: '/apis/github-polling' },
            { text: 'GitHub API budgets', link: '/apis/github-budgets' },
            { text: 'GitHub per-caller costs', link: '/apis/github-costs' },
            { text: 'GitHub webhooks', link: '/apis/github-webhooks' },
            { text: 'GitHub credentials', link: '/apis/github-auth' },
            { text: 'Shared agent reads', link: '/apis/github-agent-cache' },
            { text: 'Standalone gh-access', link: '/apis/gh-access' },
            { text: 'CI failure evidence', link: '/apis/ci-failure-evidence' },
            { text: 'ElevenLabs', link: '/apis/elevenlabs' },
            { text: 'OpenAI', link: '/apis/openai' },
            { text: 'Gemini', link: '/apis/gemini' },
            { text: 'Anthropic', link: '/apis/anthropic' }
          ]
        },
        {
          text: 'Reference',
          items: [
            { text: 'Configuration', link: '/reference/configuration', collapsed: true, items: [
              { text: 'Daemon', link: '/reference/configuration-daemon' },
              { text: 'Workflow optimizer', link: '/reference/configuration-optimizer' },
              { text: 'Tracker and polling', link: '/reference/configuration-tracker' },
              { text: 'Integrations', link: '/reference/configuration-integrations' }
            ] },
            { text: 'Configuration: agent', link: '/reference/configuration-agent' },
            { text: 'Configuration: build_order', link: '/reference/configuration-build-order' },
            { text: 'Configuration: voice', link: '/reference/configuration-voice' },
            { text: 'Configuration notes', link: '/reference/configuration-notes' },
            { text: 'Merge Policy', link: '/reference/merge-policy' },
            { text: 'PR checks', link: '/reference/pr-checks' },
            { text: 'Experiment Statistics', link: '/reference/experiment-statistics' },
            { text: 'Optional Optimizations', link: '/reference/optional-optimizations' },
            { text: 'Components', link: '/reference/components' }
          ]
        }
      ]
    },
    footer: {
      message: 'Command macro, delegate micro, maximize APM.',
      copyright: 'Aiur (AI Unit Runtime for Executors)'
    },
    outline: { level: [2, 3], label: 'On this page' },
    search: { provider: 'local', options: { miniSearch: { _splitIntoSections: librarySearch } } }
  }
}))
