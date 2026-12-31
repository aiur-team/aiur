import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { fileURLToPath, URL } from 'node:url'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { sourceApi } from '../scripts/source-api.mjs'
import { overviewSearch } from '../scripts/journeys'
import { userGuides } from '../scripts/usage'
import { coverage } from '../scripts/verified'
import { publicSkills } from '../scripts/skills'
import { currentId } from '../../src/home/trials.js'
import { products } from './products'
import { researchCopy } from '../scripts/research-copy'
import { providerTerms } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'

const [aiur, archon, khala] = products

// VitePress 1.6 reads from disk for local search. Dynamic routes have no
// physical .md file, so hand it the same public copy used by the pages.
const root = fileURLToPath(new URL('../../../', import.meta.url))
const library = userGuides(root)

// A workflow dispatch can rebuild an earlier checkout than the event's own SHA.
// Archives may carry the original build reference without a local .git directory.
function websiteRevision() {
  let ref = process.env.COMMIT_REF
  if (existsSync(resolve(root, '.git'))) {
    // The visual test container can mount a checkout it cannot inspect. An unstamped preview cannot pass publication.
    const git = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5000 })
    ref = git.status === 0 ? git.stdout.trim() : undefined
  }
  return ref && /^[0-9a-f]{40}$/.test(ref) ? ref : ''
}
const revision = websiteRevision()

function librarySearch(file: string) {
  if (file.replaceAll('\\', '/').endsWith('/v1/skills.md')) {
    const { entries } = publicSkills(root)
    return [{ titles: ['All skills'], text: 'Browse skill families by task and category' },
      ...entries.map(s => ({ titles: ['All skills', s.name], anchor: s.id, text: [s.task, s.command, s.action].join(' ') }))]
  }
  if (file.endsWith('/donate.md')) return [{titles:['Donate'], text:'Help build Aiur with spare tokens. Choose your allowance and open a draft pull request.'}]
  if (file.replaceAll('\\','/').endsWith('/v1/overview.md')) return overviewSearch(root)
  if (file.replaceAll('\\', '/').endsWith('/v1/verified.md')) {
    const { components, handoffs } = coverage(library.directory)
    return [
      { titles: ['Verified'], text: 'Formal verification, model checks, assumptions and evidence by component.' },
      ...[...components, ...handoffs].map(row => ({
        titles: ['Verified', row.name], anchor: row.slug,
        text: row.models.flatMap(model => [model.name, model.rule, model.scope, ...model.rules, ...model.comparisons.map(c => c.rule)]).join(' ')
      }))
    ]
  }
  if (file.endsWith('/v1/build-order.md')) return [
    { titles: ['Build Order'], text: 'Dashboard example. Follow V1 tickets, pull requests, milestones, progress and the dependency graph (DAG).' },
    { titles: ['Build Order', 'Verify'], anchor: 'verify', text: 'Compare saved checks and counterexamples. Review assumptions and limits.' },
  ]
  if (file.endsWith('/v1/legacy.md')) return [{titles:['Aiur V0'], text:'Original software factory, dashboard, setup and V0 operating guides'}]
  if (file.endsWith('/v1/quick-start.md')) return [{titles:['Getting started'], text:'Aiur V1 is coming soon, one component at a time'}]
  const slug = file.replaceAll('\\', '/').match(/\/components\/([^/]+)\.md$/)?.[1]
  if (file.replaceAll('\\', '/').endsWith('/index.md') && !slug && !/\/(v0|khala|archon)\//.test(file)) return [
    { titles: ['All components'], text: 'Aiur V1 component library' },
    ...library.directory.groups.filter(g => g.capability).map(g => ({
      titles: ['All components', g.name], anchor: 'group-' + g.slug,
      text: [g.summary, ...g.features, ...g.capability!.aliases].join(' ')
    }))
  ]
  if (slug === 'index') return []
  const page = library.components.find(p => p.slug === slug)
  if (page) {
    const row = library.directory.rows.find(r => r.slug === slug)!
    const { name, determinism, config } = page
    const group = library.directory.groups.find(g => g.members.includes(page.slug))!
    const section = (title: string, anchor: string, text: (string|undefined)[]) =>
      ({ titles: [name, title], anchor, text: text.filter(Boolean).join(' ') })
    return [
      { titles: [name], text: [group.name, page.category, page.summary, page.skill, page.detail, providerTerms[row.id],
        ...row.aliases, ...row.members, ...page.features.flat(), ...page.capabilities.map(c => c.name)].join(' ') },
      section('Determinism', 'determinism', [determinism.balance, ...determinism.judgment, ...determinism.code]),
      section('Checks', 'checks', [page.checks.rule, page.checks.model, page.checks.method, page.checks.when]),
      section('Skills', 'proposed-skill', [page.skill, page.task, ...(page.skillActions ?? []),
        ...(page.optionalSkills ?? []).flatMap(s => [s.name, s.task]), ...page.related.map(s => s.name)]),
      ...(page.channels.length || page.library.length || page.commands.length
        ? [section('Interfaces', 'interfaces', [...page.commands, ...page.channels, ...page.library,
          ...page.operations.flatMap(op => [op.grant, ...Object.values(op.bindings)])])] : []),
      ...(page.workflow ? [section('Optional account skills', 'account-workflows', [page.workflow.detail,
        ...page.workflow.actions.flatMap(a => [a.entry, a.effect])])] : []),
      ...[page, ...(page.workflow ? [page.workflow] : [])].flatMap(reference =>
        reference.calls.map(c => section(reference.referenceKind === 'call' ? c.name + '(…)' : 'Inputs and outputs',
          c.anchor, [c.summary, c.signature, ...c.inputs.map(i => i[2]), ...c.outputs.map(o => o[2])]))),
      section('Configuration', 'configuration-and-data', [config?.section, config?.yaml, page.localSettings, page.data, page.metric]),
      section('Recovery', 'recovery', [...page.recovery, ...(page.workflow?.recovery ?? [])])
    ]
  }
  const pages: Record<string, string> = {
    matrix: 'Implementation matrix', graph: 'Dependency graph'
  }
  if (slug && Object.hasOwn(pages, slug)) return [{ titles: [pages[slug]], text: 'Aiur V1 component library' }]
  // Preserve bookmarks to retired planning articles without promoting them in the user guide.
  if (/(?:^|\/)v1\/(?!(?:quick-start|legacy)\.md$)[^/]+\.md$/.test(file)) return []
  // VitePress falls back to its built-in splitter on a nullish result.
  return undefined!
}

const handbook = [
  { text: 'Aiur V0', items: [{ text: 'Overview', link: '/v1/legacy' }] },
  {
    text: 'Aiur V1',
    items: [
      { text: 'Overview', link: '/v1/overview' },
      { text: 'Getting started', link: '/v1/quick-start' },
      { text: 'Build Order', link: '/v1/build-order' },
      { text: 'Verified', link: '/v1/verified' },
      { text: 'All skills', link: '/v1/skills' }
    ]
  }
]
export default withMermaid(defineConfig({
  title: 'Aiur Docs',
  description: 'Explore the proposed Aiur V1 components and find the operating guides for Aiur V0.',
  base: '/docs/',
  outDir: '../dist/docs',
  srcExclude: ['test-results/**','playwright-report/**'],
  cleanUrls: true,
  // VitePress 1.6 adds search results in read-completion order. The search
  // index changes page hashes, which must match on the post-deploy rebuild.
  buildConcurrency: 1,
  markdown: {
    config(md) {
      md.core.ruler.before('block', 'aiur-research-excerpts', state => {
        if (state.env.relativePath?.startsWith('v1/')) state.src = researchCopy(state.src)
      })
    }
  },
  buildEnd(site) {
    const { components, groups, productLinks } = library
    const scope = 'Aiur V1 proposals and the local Donate helper. Confirm availability and permissions before acting.'
    writeFileSync(resolve(site.outDir, 'components.json'), JSON.stringify({ scope, groups, components, productLinks }))
    // Serve both spellings on static hosts that resolve folders before clean URLs.
    mkdirSync(resolve(site.outDir, 'donate'), { recursive: true })
    copyFileSync(resolve(site.outDir, 'donate.html'), resolve(site.outDir, 'donate/index.html'))
    // Static previews lack the hosting provider’s redirects. Preserve bookmarks,
    // including the reader's view and the original signature fragment.
    for (const alias of ['login-profiles', 'model-registry']) {
      const guide = components.find(c => c.slug === currentId(alias))
      if (!guide || guide.slug === alias) throw new Error('Missing component redirect for ' + alias)
      writeFileSync(resolve(site.outDir, 'components', alias + '.html'),
        `<!doctype html><html lang="en"><meta charset="utf-8"><title>${guide.name}</title>` +
        `<link rel="canonical" href="${guide.path}"><script>location.replace("${guide.path}"+location.search+location.hash)</script>` +
        `<a href="${guide.path}">${guide.name}</a></html>`)
    }
  },
  transformPageData(page) {
    const guide = library.components.find(c => page.relativePath === 'components/' + c.slug + '.md')
    if (guide) {
      page.title = guide.name
      page.description = guide.summary
    }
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
    plugins: [sourceApi(resolve(root, 'docs/api.json')), {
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
    ['meta', { name: 'aiur-revision', content: revision }],
    ['meta', { name: 'aiur-reading-mode', content: 'Human by default. Agent reference is in the component HTML and available with ?view=agent.' }],
    ['script', { src: '/aiur-style/init/theme-init.js', 'data-default': 'dark', 'data-vitepress': 'true' }],
    ['link', { rel: 'icon', href: '/aiur-style/assets/favicon.ico', sizes: 'any' }]
  ],
  themeConfig: {
    logo: aiur.logo!,
    siteTitle: aiur.wordmark,
    nav: [
      { text: 'Home', link: process.env.AIUR_WEBSITE_ORIGIN || 'https://aiur.team/', target: '_self' },
      { text: 'V1 docs', link: '/', activeMatch: '^/(?:$|v1/|components/|donate/?$)' },
      { text: 'V0 docs', link: '/v0/', activeMatch: '^/(?:v0/|guide/|concepts/|apis/|reference/|skills$)' }
    ],
    // VitePress matches source paths, including index.md for /docs/.
    // Keep the V0 sidebar at its original URLs without duplicating its data.
    sidebar: {
      '/index.md': handbook,
      '/donate.md': handbook,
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
