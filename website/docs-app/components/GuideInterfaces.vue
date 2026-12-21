<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { useReadingMode } from './reading-mode'
import type { PublicGuide } from '../scripts/usage'

const props = defineProps<{ guide: PublicGuide }>()
const { agent } = useReadingMode()
const effects: Record<string,string> = {
  execute: 'Run', read: 'Read', preview: 'Preview', change: 'Update', delegate: 'Hand off'
}
const bindingLabels: Record<string,string> = {
  http: 'HTTP', dashboard: 'Dashboard', client: 'SDK', tui: 'Terminal', mcp: 'MCP'
}
const bindings = computed(() => props.guide.operations.map(operation => ({
  ...operation, routes: Object.entries(operation.bindings).filter(([key]) => key !== 'cli')
})))
</script>

<template>
  <dl class="route-list" aria-label="Proposed interfaces">
    <div v-if="guide.commands.length">
      <dt>CLI</dt>
      <dd><code v-for="cmd in guide.commands" :key="cmd">{{ cmd }}</code></dd>
    </div>
    <div v-if="guide.library.length">
      <dt>Library</dt>
      <dd><code v-for="fn in guide.library" :key="fn">{{ fn }}</code></dd>
    </div>
    <div v-if="guide.channels.length">
      <dt>Interfaces</dt>
      <dd><span class="route-chip" v-for="name in guide.channels" :key="name">{{ name }}</span></dd>
    </div>
  </dl>
  <dl v-if="guide.providers" class="guide-fields" aria-label="Planned provider operations">
    <div v-for="provider in guide.providers" :key="provider.mark">
      <dt>{{ provider.name }}</dt>
      <dd>{{ provider.use }}</dd>
    </div>
  </dl>
  <p v-if="['group-runner','group-providers'].includes(guide.slug)">
    <a :href="withBase('/v1/providers#subscriptions')">Claude and ChatGPT subscriptions</a>
    can cover eligible runs without an API key. Check billing and cloud access separately.
  </p>
  <p v-if="['capability-routing','group-chat','message-delivery'].includes(guide.slug)">
    <a :href="withBase('/v1/providers#reach-an-agent')">Compare message routes</a>
    for sending, receiving and waking an agent.
  </p>
  <div v-for="op in bindings" :key="op.name" class="binding">
    <h3><code>{{ op.name }}</code></h3>
    <dl class="guide-fields">
      <div><dt>Permission</dt><dd><code>{{ op.grant }}</code></dd></div>
      <div v-for="[key, value] of op.routes" :key="key">
        <dt>{{ bindingLabels[key] }}</dt>
        <dd><code v-if="['client','http','mcp'].includes(key)">{{ value }}</code><template v-else>{{ value }}</template></dd>
      </div>
    </dl>
  </div>
  <div v-show="agent" class="agent-notes">
    <h3>Access and effects</h3>
    <dl class="guide-fields">
      <div v-for="op of guide.interfaces" :key="op.entry">
        <dt><code>{{ op.entry }}</code></dt>
        <dd>{{ effects[op.effect] ?? op.effect }}<template v-if="op.cli"> with <code>{{ op.cli }}</code></template></dd>
      </div>
    </dl>
    <p v-if="guide.slug === 'group-runner'">The role check runs during session setup. It grants no permissions. The session must confirm delivery before work begins.</p>
    <p v-if="guide.slug === 'group-runner'">Bind the task to one account and location. Check permission before sending any files. If the chosen client lacks a required feature, offer a manual handoff before launch. A refusal stops the action.</p>
    <p>{{ guide.dashboard }}</p>
    <p v-for="rule of guide.ownership" :key="rule">{{ rule }}</p>
  </div>
</template>
