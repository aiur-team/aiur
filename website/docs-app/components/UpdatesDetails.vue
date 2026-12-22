<script setup lang="ts">
import { data } from './directory.data'
import { guideLink, type Group } from './guide-route'
import GuideConfig from './GuideConfig.vue'
import GuideSignatures from './GuideSignatures.vue'
import GuideTopic from './GuideTopic.vue'

const props = defineProps<{ capability: NonNullable<Group['capability']>, agent: boolean }>()
const emit = defineEmits<{ select: [slug: string] }>()
const guide = props.capability.guide!
const connections: Record<string, string> = {
  'group-triggers': 'Check on schedule even when the repo is quiet.',
  'research-spike': 'Investigate an unanswered question within the project budget.',
  request: 'Give the owner evidence, costs and an option to keep things as they are.'
}
const tools = props.capability.uses.map(slug => data.rows.find(row => row.slug === slug)!)
</script>

<template>
  <GuideTopic section="determinism" title="Determinism" hint="Code-led">
    <div class="responsibilities">
      <div>
        <h3>Code</h3>
        <ul>
          <li>Refresh providers from the project manifest.</li>
          <li>Compare approved sources with the last complete check.</li>
          <li>Spend zero model tokens when nothing changed.</li>
        </ul>
      </div>
      <div>
        <h3>Agent judgment</h3>
        <ul>
          <li>Check which callers a new capability affects.</li>
          <li>Explain the smallest useful change and its risks.</li>
        </ul>
      </div>
    </div>
    <p v-show="agent" class="agent-notes">Check the installed version, permissions and evidence of actual behavior. Keep the working fallback while support is uncertain.</p>
  </GuideTopic>
  <GuideTopic section="interfaces" title="Interfaces" hint="Skill and CLI">
    <dl class="guide-fields">
      <div><dt><code>{{ capability.skill }}</code></dt><dd>Review a change and recommend a next step.</dd></div>
      <div><dt><code>{{ capability.cli }}</code></dt><dd>Read-only check. No agent, PR or settings changes.</dd></div>
    </dl>
    <h3>Works with</h3>
    <dl class="guide-fields">
      <div v-for="tool in tools" :key="tool.slug">
        <dt><a :href="guideLink(tool.slug,agent)" @click.left.exact.prevent="emit('select',tool.slug)">{{ tool.name }}</a></dt>
        <dd>{{ connections[tool.slug] }}</dd>
      </div>
    </dl>
  </GuideTopic>
  <GuideTopic section="configuration" title="Configuration" hint="Off by default">
    <GuideConfig :guide="guide" />
    <p v-show="agent" class="agent-notes">Check dependency coverage separately for each ecosystem, target, lockfile and update type. Respect bot exclusions and pauses. Unknown ownership stays read-only. Recheck before opening a draft.</p>
  </GuideTopic>
  <GuideTopic section="decisions" title="What needs approval" hint="Drafts and merges">
    <dl class="guide-fields">
      <div><dt>Security fix</dt><dd>Match an active advisory to the installed version. Only a verified, minimal fix can use the security rule.</dd></div>
      <div><dt>Routine upgrade</dt><dd>Reuse Dependabot or the project’s updater. Aiur can draft a compatible fix when no updater covers it.</dd></div>
      <div><dt>New feature</dt><dd>Ask the owner through Request before adoption. Keep the current behavior while waiting.</dd></div>
      <div><dt>Asset pack</dt><dd>Share the release privately. Never purchase or import it automatically.</dd></div>
      <div><dt>Merge</dt><dd>Choose <code>human</code> or <code>inherit</code> for each type. A human-only repository always requires a human.</dd></div>
    </dl>
    <h3>Repository rules</h3>
    <dl class="guide-fields">
      <div><dt><a :href="guideLink('review-policy',agent)" @click.left.exact.prevent="emit('select','review-policy')">Review Policy</a></dt>
        <dd>Choose whether another model must review agent changes. Authors cannot approve their own work.</dd></div>
      <div><dt><a :href="guideLink('merge-queue',agent)" @click.left.exact.prevent="emit('select','merge-queue')">Merge Queue</a></dt>
        <dd>Choose who can merge and whether the author can do it after review.</dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">For example, let security fixes inherit the repository’s rules. Keep routine and feature changes on human merge. Mixed changes, uncertain provenance or stale advisories require a human.</p>
    <p v-show="agent" class="agent-notes">Recheck the exact revision, release evidence and policy after an answer. A feature decision never grants merge permission. Updates cannot relax review rules or allow self-approval.</p>
  </GuideTopic>
  <GuideSignatures :guide="guide" />
</template>
