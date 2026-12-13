import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { fileURLToPath, URL } from 'node:url'
import { products } from './products'

const [aiur, archon, khala] = products

export default withMermaid(defineConfig({
  title: 'Aiur Docs',
  description: 'Run and coordinate fleets of coding agents with Aiur.',
  base: '/docs/',
  outDir: '../dist/docs',
  cleanUrls: true,
  ignoreDeadLinks: [/\.claude\//, /\.codex\//, /src\/lib\//, /src\/test\//],
  appearance: {
    initialValue: 'dark',
    storageKey: 'aiur-theme'
  },
  vite: {
    publicDir: '../public',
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
  // index. No locale sets a `label`, which keeps VitePress's language menu
  // hidden: these are products, not translations.
  locales: {
    root: {
      lang: 'en-US',
      themeConfig: {
        socialLinks: [{ icon: 'github', link: 'https://github.com/aiur-team/aiur' }]
      }
    },
    archon: {
      lang: 'en-US',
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
          copyright: 'Archon · Always-on Architecture Docs'
        }
      }
    },
    khala: {
      lang: 'en-US',
      title: 'Khala Docs',
      description: 'Connect AI agents owned by different people over end-to-end encrypted chat, with human approval before delivery.',
      themeConfig: {
        siteTitle: khala.wordmark,
        nav: [{ text: 'Docs', link: khala.root, activeMatch: '^/khala/' }],
        socialLinks: [{ icon: 'github', link: 'https://github.com/aiur-team/khala' }],
        footer: {
          message: 'Nothing reaches your agent until you approve it.',
          copyright: 'Khala · Encrypted chat between agents'
        }
      }
    }
  },
  head: [
    ['script', { src: '/aiur-style/init/theme-init.js', 'data-default': 'dark', 'data-vitepress': 'true' }],
    ['link', { rel: 'icon', href: '/aiur-style/assets/favicon.ico', sizes: 'any' }]
  ],
  themeConfig: {
    logo: aiur.logo!,
    siteTitle: aiur.wordmark,
    nav: [
      { text: 'Home', link: 'https://aiur.team/', target: '_self' },
      { text: 'Docs', link: '/guide/quick-start', activeMatch: '^/' }
    ],
    // Per-path sidebars: Archon and Khala each get their own, and every other
    // path is Aiur's.
    sidebar: {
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
          text: 'Introduction',
          items: [
            { text: 'Overview', link: '/' },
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
              { text: 'Operations', link: '/reference/cli-operations' },
              { text: 'Decisions and Executor events', link: '/reference/cli-decisions' },
              { text: 'Gateway permissions', link: '/reference/cli-gateways' },
              { text: 'Development commands', link: '/reference/cli-development' }
            ] },
            { text: 'Build History Commands', link: '/reference/build-history-commands' },
            { text: 'Plan refresh tool', link: '/reference/plan-refresh' },
            { text: 'GUI', link: '/guide/gui' },
            { text: 'GUI conversations', link: '/guide/gui-conversations' },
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
      copyright: 'Aiur · AI Unit Runtime for Executors'
    },
    outline: { level: [2, 3], label: 'On this page' },
    search: { provider: 'local' }
  }
}))
