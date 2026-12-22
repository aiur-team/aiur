<script setup lang="ts">
import { withBase } from 'vitepress'
import { data } from './directory.data'
import { guideLink, type Group } from './guide-route'
import GuideTopic from './GuideTopic.vue'

const props = defineProps<{ capability: NonNullable<Group['capability']>, agent: boolean }>()
const emit = defineEmits<{ select: [slug: string] }>()
const tools = props.capability.uses.map(slug => data.rows.find(row => row.slug === slug)!)
const roles: Record<string, string> = {
  'project-setup': 'Preview changes and install the parts you approve.',
  cli: 'List commands available in this installation.',
  'executor-fallback': 'Coordinate work when you delegate a task.'
}
</script>

<template>
  <GuideTopic section="determinism" title="Determinism" hint="Code-led">
    <div class="responsibilities">
      <div>
        <h3>Code</h3>
        <ul>
          <li>Check which tools are already installed.</li>
          <li>Apply only the approved changes.</li>
        </ul>
      </div>
      <div>
        <h3>Agent judgment</h3>
        <ul>
          <li>Recommend components for your workflow.</li>
          <li>Explain what each addition needs.</li>
        </ul>
      </div>
    </div>
  </GuideTopic>
  <GuideTopic section="interfaces" title="Interfaces" hint="Skill and CLI">
    <dl class="guide-fields">
      <div v-for="tool in tools" :key="tool.slug">
        <dt>
          <a :href="guideLink(tool.slug,agent)" @click.left.exact.prevent="emit('select',tool.slug)">{{ tool.name }}</a>
        </dt>
        <dd>
          <code v-if="tool.slug === 'project-setup'">{{ capability.skill }}</code>
          <code v-if="tool.slug === 'cli'">{{ capability.cli }}</code>
          {{ roles[tool.slug] }}
        </dd>
      </div>
    </dl>
    <p>Installation starts no workers and grants no permissions.</p>
    <p v-show="agent" class="agent-notes">Confirm the publisher and installed version before proposing edits. The npm name “aiur” belongs to another project.</p>
  </GuideTopic>
  <GuideTopic section="configuration" title="Configuration" hint="Factory profile">
    <dl class="guide-fields">
      <div><dt>Defaults</dt><dd>The factory profile combines each selected component’s own defaults.</dd></div>
      <div><dt>Your settings</dt><dd>Project overrides survive upgrades. Machine and policy limits always apply.</dd></div>
      <div><dt>Optional tools</dt><dd>Stream Deck support stays out unless you select it.</dd></div>
    </dl>
    <p class="workflow-note">
      <a :href="withBase('/v1/overview'+(agent?'?view=agent':'')+'#setup')">Follow setup in Step 0</a>
    </p>
    <p v-show="agent" class="agent-notes">Apply component defaults, profile choices, project overrides and active run preferences in that order. Keep inherited values out of the project file.</p>
    <p v-show="agent" class="agent-notes">If a file changes during setup, refresh the preview and skip completed steps. A missing optional tool leaves unrelated commands available.</p>
  </GuideTopic>
</template>
