<script setup lang="ts">
import { computed, ref } from 'vue'
import { glyph } from '../../src/home/glyphs.js'
import Walkthrough from './Walkthrough.vue'
import AiurDetails from './AiurDetails.vue'
import DonateDetails from './DonateDetails.vue'
import UpdatesDetails from './UpdatesDetails.vue'
import VerifyDetails from './VerifyDetails.vue'
import { groupProviders, providerTags } from '../../src/home/provider-tags.js'
import { data } from './directory.data'
import { commandLink, groupRating, guideLink, referenceLink, type Group } from './guide-route'
import { useReadingMode, useTopics } from './reading-mode'
import GuideTopic from './GuideTopic.vue'
import GuideConnections from './GuideConnections.vue'
import GuideDiagram from './GuideDiagram.vue'
import DonatePrompt from './DonatePrompt.vue'
import GuideChecks from './GuideChecks.vue'
import SourceApi from './SourceApi.vue'
import SkillTag from './SkillTag.vue'
import './profile.css'

const props = defineProps<{ group: Group, primary?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
const { agent } = useReadingMode()
const card = ref<HTMLElement>()
useTopics(card, agent)

const tools = computed(() => props.group.members.map(slug => ({
  ...data.rows.find(t => t.slug === slug)!, ...data.bindings[slug], ...data.previews[slug], checks: data.checks[slug]
})))
const unique = (items: string[]) => [...new Set(items)]
const skills = computed(() => unique(tools.value.map(t => t.skill)))
const commands = computed(() => unique(tools.value.flatMap(t => t.commands)))
const channels = computed(() => unique(tools.value.flatMap(t => [...t.channels, ...(t.library ?? [])])))
const settings = computed(() => tools.value.flatMap(t => t.setting ? [{ ...t.setting, slug: t.slug, name: t.name }] : []))
const reference = (slug: string, anchor: string) => referenceLink('/components/' + slug, anchor, agent.value)
const providers = computed(() => groupProviders(tools.value))

const rating = computed(() => groupRating(props.group, tools.value))
</script>

<template>
  <article ref="card" :aria-label="group.name" :data-family="group.family" :data-band="rating.level-1"
      class="componentGlass user-guide brief-inline group-brief vp-raw">
    <div class="agent-reference" :class="{ human: !agent }">
      <div class="guide-intro">
        <div class="intro-copy">
          <div>
            <header class="brief-head">
              <span class="symbol" :class="{ aiurSpectrum: group.slug === 'aiur' }" aria-hidden="true" v-html="glyph(group.icon,25)" />
              <component :is="primary ? 'h1' : 'h2'" id="brief-title">{{ group.name }}</component>
              <button class="close" type="button" aria-label="Close component details" @click="emit('close')">
                <span aria-hidden="true" v-html="glyph('x-mark',20)" />
              </button>
            </header>
            <div class="facts">
              <span class="family">{{ group.category }}</span>
              <span class="scale" role="img" :title="rating.meaning" :aria-description="rating.meaning"
                    :aria-label="'Determinism '+rating.level+' of 5, '+rating.label">
                <span class="meter"><i v-for="n in 5" :key="n" :class="{ lit: n <= rating.level }" /></span>
                {{ rating.label }}
              </span>
              <span v-if="group.capability?.id === 'donate'" class="pair">V1<b>Local helper</b></span>
              <template v-else>
                <span v-if="tools.length">{{ tools.length }} {{ tools.length === 1 ? 'tool' : 'tools' }}</span>
                <span class="pair">V1<b>Proposal</b></span>
              </template>
            </div>
          </div>
          <div class="guide-summary">
            <p class="profile-value">{{ group.summary }}</p>
            <div v-if="providers.length" v-html="providerTags(providers)" />
          </div>
          <div class="guide-features">
            <h2 id="features">Features</h2>
            <ul class="group-features">
              <li v-for="feature in group.features" :key="feature">{{ feature }}</li>
            </ul>
          </div>
        </div>
        <GuideDiagram :slug="group.slug" :tools="tools" @select="emit('select',$event)" />
      </div>
      <DonatePrompt v-if="group.slug === 'donate'" />
      <template v-if="tools.length">
        <div class="reference-grid">
          <div class="reference-column">
            <GuideTopic section="skills" title="Skills" anchor="proposed-skill">
              <div class="tag-wrap"><SkillTag v-for="skill in skills" :key="skill" :name="skill" /></div>
            </GuideTopic>
            <GuideTopic v-if="commands.length || channels.length" section="interfaces" title="Interfaces">
              <div class="tag-wrap">
                <a v-for="cmd in commands" :key="cmd" :href="commandLink(cmd, agent)"
                    class="reference-link"><code>{{ cmd }}</code></a>
                <span v-for="channel in channels" :key="channel" class="route-chip">{{ channel }}</span>
              </div>
            </GuideTopic>
          </div>
          <div class="reference-column">
            <GuideTopic section="configuration" title="Configuration" anchor="configuration-and-data" :hint="settings.length ? 'Example' : undefined">
              <div v-for="tool of settings" :key="tool.slug" class="settings-link">
                <a :href="reference(tool.slug,'configuration-and-data')" :aria-label="tool.name + ' configuration'">
                  <code>{{ tool.section }}</code>
                </a>
                <span>{{ tool.key }}: <b>{{ tool.value }}</b></span>
              </div>
              <p v-if="!settings.length">Per call</p>
            </GuideTopic>
          </div>
          <GuideConnections :group="group" />
        </div>
        <GuideTopic section="signatures" hint="Proposed" :title="tools.some(t => t.callable) ? 'Function reference' : 'Inputs and outputs'">
          <section v-for="tool in tools" :key="tool.slug" :data-section="'tool-'+tool.slug"
                   :id="'tool-'+tool.slug" class="tool-section">
            <h3>
              <a class="tool-guide" :href="guideLink(tool.slug,agent)" :aria-label="tool.name+' guide'"
                 @click.left.exact.prevent="emit('select',tool.slug)">
                {{ tool.name }} <span aria-hidden="true">↗</span>
              </a>
              <span class="tool-balance">{{ tool.balance }}</span>
            </h3>
            <dl class="guide-fields">
              <div v-for="call in tool.calls" :key="call.anchor">
                <dt><a class="reference-link" :href="reference(tool.slug,call.anchor)"><code>{{ call.name }}{{ tool.callable ? '(…)' : '' }}</code></a></dt>
                <dd>{{ call.summary }}</dd>
              </div>
            </dl>
            <dl v-if="agent && tool.providers?.length" class="guide-fields" aria-label="Planned provider operations">
              <div v-for="provider in tool.providers" :key="provider.mark">
                <dt>{{ provider.name }}</dt><dd>{{ provider.use }}</dd>
              </div>
            </dl>
          </section>
        </GuideTopic>
        <SourceApi :owners="group.members" />
        <GuideChecks class="extra-detail" :tools="tools" />
      </template>
      <SourceApi v-if="group.capability" :owners="[group.capability.id]" />
      <DonateDetails v-if="group.capability?.id === 'donate'" :helper="group.capability" :agent="agent" />
      <template v-else>
        <section v-if="group.capability" class="capability-topics">
          <AiurDetails v-if="group.capability.id === 'aiur'" :capability="group.capability" :agent="agent"
                       @select="emit('select',$event)" />
          <UpdatesDetails v-else-if="group.capability.id === 'updates'" :capability="group.capability" :agent="agent"
                          @select="emit('select',$event)" />
          <VerifyDetails v-else-if="group.capability.id === 'verify'" :capability="group.capability" :agent="agent" />
          <GuideConnections :group="group" />
        </section>
        <Walkthrough :group="group" @select="emit('select',$event)" />
      </template>
    </div>
  </article>
</template>

<style scoped>
.group-features{list-style:disc;margin:0;padding:0 0 0 18px;font-size:.92rem}
.group-features li::marker{color:var(--family)}
.tool-section + .tool-section{margin-top:16px}
.tool-section h3{display:flex;gap:6px 12px;align-items:baseline;flex-wrap:wrap}
.tool-section .tool-guide,.settings-link a{color:var(--family);font-weight:600;font-size:.9rem;text-decoration:none}
.tool-balance{font-weight:500;font-size:.78rem}
.group-brief .guide-fields{margin:8px 0;font-size:.88rem}
.settings-link{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px;font-size:.86rem;color:var(--quiet)}
.settings-link+.settings-link{margin-top:10px}
.settings-link span{overflow-wrap:anywhere;font:.78rem/1.55 var(--vp-font-family-mono)}
.settings-link b{font-weight:500;color:var(--vp-c-text-1)}
</style>
