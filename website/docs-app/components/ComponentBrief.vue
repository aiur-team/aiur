<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase, useRouter } from 'vitepress'
import { providerTags } from '../../src/home/provider-tags.js'
import Walkthrough from './Walkthrough.vue'
import CliReference from './CliReference.vue'
import { glyph } from '../../src/home/glyphs.js'
import { optionalGroups } from '../../src/home/trials.js'
import type { PublicGuide } from '../scripts/usage'
import { data } from './directory.data'
import { useReadingMode, useTopics } from './reading-mode'
import { guideLink, groupFor } from './guide-route'
import GuideTopic from './GuideTopic.vue'
import SkillTag from './SkillTag.vue'
import GuideDiagram from './GuideDiagram.vue'
import GuideChecks from './GuideChecks.vue'
import GuideConnections from './GuideConnections.vue'
import GuideConfig from './GuideConfig.vue'
import GuideSignatures from './GuideSignatures.vue'
import SourceApi from './SourceApi.vue'
import GuideInterfaces from './GuideInterfaces.vue'
import ReviewNav from './ReviewNav.vue'
import RunReceipt from './RunReceipt.vue'
import RunnerDiagrams from './RunnerDiagrams.vue'
import './profile.css'
import './guide-providers.css'

const props = defineProps<{ guide: PublicGuide, standalone?: boolean, asGroup?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
const { agent } = useReadingMode()
const card = ref<HTMLElement>()
useTopics(card,agent)
const router = useRouter()
const bySlug = new Map(data.rows.map(r => [r.slug,r]))
const row = computed(() => bySlug.get(props.guide.slug)!)
const runner = computed(() => props.guide.slug === 'group-runner')
const group = computed(() => groupFor.get(props.guide.slug)!)
const parties = computed(() => [
  { name: 'Agent judgment', actions: props.guide.determinism.judgment },
  { name: 'Code', actions: props.guide.determinism.code }
].filter(p => p.actions.length))
const interfaceAliases = ['proposed-operations','provider-boundary']
const hasInterfaces = computed(() => {
  const { commands, channels, library, providers } = props.guide
  return Boolean(commands.length || channels.length || library.length || providers?.length)
})
const title = computed(() => props.asGroup ? group.value.name : props.guide.name)
const cli = computed(() => props.guide.slug === 'cli')
const path = (slug: string) => props.standalone
  ? withBase('/components/' + slug + (agent.value ? '?view=agent' : '')) : guideLink(slug,agent.value)
function select(slug: string) {
  if (props.standalone) router.go(path(slug))
  else emit('select',slug)
}
</script>

<template>
  <article ref="card" :id="standalone ? 'component-detail' : undefined" :tabindex="standalone ? -1 : undefined"
           :aria-label="title" :data-family="row.family" :data-band="row.level-1" class="componentGlass user-guide vp-raw"
           :class="standalone ? 'brief-single' : 'brief-inline'">
    <div class="agent-reference" :class="{ human: !agent }">
      <div class="guide-intro">
        <div class="intro-copy">
          <div>
            <header class="brief-head">
              <span class="symbol" aria-hidden="true" v-html="glyph(guide.icon,25)" />
              <component :is="standalone ? 'h1' : 'h2'" id="brief-title">{{ title }}</component>
              <button class="close" type="button" aria-label="Close component details" @click="emit('close')">
                <span aria-hidden="true" v-html="glyph('x-mark', 20)" />
              </button>
            </header>
            <div class="facts">
              <span class="family">{{ guide.category }}</span>
              <span class="scale" role="img" :aria-label="'Determinism '+row.level+' of 5, '+row.balance">
                <span class="meter"><i v-for="n in 5" :key="n" :class="{ lit: n <= row.level }" /></span>
                {{ row.balance }}
              </span>
              <span class="pair" :title="guide.ready==='Partial' ? 'Some parts exist. The complete standalone interface is proposed.' : 'Readiness of the proposed standalone component'">V1<b>{{ guide.ready }}</b></span>
            </div>
          </div>
          <div class="guide-summary">
            <p class="profile-value">{{ asGroup ? group.summary : guide.summary }}</p>
            <div v-if="guide.providers" v-html="providerTags(guide.providers)" />
          </div>
          <div class="guide-features">
            <h2 id="features">Features</h2>
            <ul class="feature-list">
              <li v-for="[name, body] of guide.features" :key="name">
                <span>{{ name }}</span>
                <p v-show="agent">{{ body }}</p>
              </li>
            </ul>
          </div>
        </div>
        <GuideDiagram :slug="group.slug" :focus="group.members.length > 1 ? {slug:guide.slug, name:guide.name, call:guide.calls[0]} : undefined" />
      </div>
      <p v-show="agent" class="agent-preface">V1 proposal. Check installed interfaces and permissions before use.</p>
      <div class="reference-grid" :class="{
        'with-providers': (guide.providers?.length ?? 0) > 2, 'with-accounts': guide.workflow
      }">
        <div class="reference-column">
          <GuideTopic section="skills" title="Skills" anchor="proposed-skill">
            <SkillTag :name="guide.skill" />
            <p v-show="agent" class="agent-notes">{{ guide.task }}</p>
            <template v-if="guide.workflow">
              <h3 id="account-workflows" tabindex="-1">Optional account skills</h3>
              <dl class="guide-fields account-skills">
                <div v-for="action in guide.workflow.actions" :key="action.entry">
                  <dt><SkillTag :name="action.entry" /></dt><dd>{{ action.effect }}</dd>
                </div>
              </dl>
              <p v-if="!agent" class="workflow-note">Keep the original chat open and idle until the new login replies.</p>
              <p v-show="agent" class="workflow-note">{{ guide.workflow.detail }}</p>
            </template>
            <template v-for="group in optionalGroups(guide.optionalSkills)" :key="group.slug">
              <h3>Optional skills<template v-if="group.slug !== guide.slug"> from
                <a :href="path(group.slug)" @click.left.exact.prevent="select(group.slug)">{{ bySlug.get(group.slug)?.name }}</a>
              </template></h3>
              <dl class="guide-fields optional-skills">
                <div v-for="item in group.items" :key="item.name">
                  <dt><SkillTag :name="item.name" /></dt><dd>{{ item.task }}</dd>
                </div>
              </dl>
            </template>
            <template v-if="agent && guide.related.length">
              <h3>Use when needed</h3>
              <dl class="guide-fields related">
                <div v-for="item in guide.related" :key="item.name">
                  <dt>
                    <a v-if="item.slug" :href="path(item.slug)" @click.left.exact.prevent="select(item.slug!)"><code>{{ item.name }}</code></a>
                    <a v-else-if="item.topic" :href="withBase(item.topic)"><code>{{ item.name }}</code></a>
                    <code v-else>{{ item.name }}</code>
                  </dt>
                  <dd>{{ item.cue }}<p v-show="agent">{{ item.task }}</p></dd>
                </div>
              </dl>
            </template>
          </GuideTopic>
          <GuideTopic v-if="cli" section="interfaces" title="Commands" :aliases="interfaceAliases">
            <div class="command-start">
              <a class="reference-link" href="#command-help"><code>aiur --help</code></a>
              <a class="jump-reference" href="#cli-reference">Command reference ↓</a>
            </div>
          </GuideTopic>
          <GuideTopic v-else v-show="hasInterfaces || agent" section="interfaces" title="Interfaces"
                      :anchor="hasInterfaces ? 'interfaces' : 'binding-details'" :aliases="hasInterfaces ? interfaceAliases : []">
            <GuideInterfaces :guide="guide" />
          </GuideTopic>
        </div>
        <div class="reference-column">
          <GuideTopic section="configuration" title="Configuration" anchor="configuration-and-data"
                      :aliases="['project-guidance','analytics','workspace-retention']">
            <GuideConfig :guide="guide" />
            <p v-if="guide.slug === 'web-api-host'" class="workflow-note">This example exposes ticket usage only.
              To stream builds, enable an activity route and authorize its event source.</p>
            <p v-else-if="guide.slug === 'review-policy'" class="workflow-note">A different model can check the change. Only
              <a :href="path('merge-queue')" @click.left.exact.prevent="select('merge-queue')">Merge Queue</a> decides whether the writer may submit it for merging.</p>
            <p v-else-if="guide.slug === 'merge-queue'" class="workflow-note">A merge grant never replaces
              <a :href="path('review-policy')" @click.left.exact.prevent="select('review-policy')">Review Policy</a>. An update can require a human even when agents may merge other changes.</p>
          </GuideTopic>
        </div>
        <GuideConnections :group="group" :standalone="standalone">
          <RunnerDiagrams v-if="agent && runner" compact @select="select" />
          <div v-if="runner" v-show="agent" class="agent-notes">
            <p>A person, an application or another agent can supply a working directory directly. Workspace Manager can prepare an isolated checkout. Skill Manager supplies the instructions selected for this role.</p>
            <p>The runner records a single attempt. Message Delivery forwards updates. Ticket Handling decides when a ticket can advance. A successful process exit alone proves neither delivery nor acceptance.</p>
          </div>
        </GuideConnections>
      </div>

      <!-- Keep older interface bookmarks visible when only a workflow is available. -->
      <GuideSignatures :guide="guide" :aliases="hasInterfaces ? [] : ['interfaces', ...interfaceAliases]" />

      <GuideSignatures v-if="guide.workflow" :guide="guide.workflow" account />
      <SourceApi :owners="[guide.slug]" />

      <GuideTopic class="extra-detail" section="determinism" title="Determinism" :hint="row.balance"
                  :aliases="['who-decides']">
        <div class="responsibilities">
          <div v-for="party in parties" :key="party.name">
            <h3>{{ party.name }}</h3>
            <ul><li v-for="action in party.actions" :key="action">{{ action }}</li></ul>
          </div>
        </div>
        <p v-show="agent" class="agent-notes">{{ guide.determinism.why }}</p>
      </GuideTopic>

      <GuideTopic class="extra-detail" section="capabilities" :title="guide.capabilities.length>1 ? 'Capabilities' : 'Example'"
                  :hint="guide.diagram.input[1]+' → '+guide.diagram.outputs[0][1]"
                  :aliases="['how-it-works','standalone-v1-proposal', ...(guide.slug==='group-gateway'?['one-machine-two-projects']:[]), ...(guide.slug==='elevenlabs-adapter'?['voice-routes']:[])]">
        <dl v-if="guide.capabilities.length>1" class="guide-fields parts">
          <div v-for="part in guide.capabilities" :key="part.name">
            <dt><span class="route-chip">{{ part.name }}</span></dt>
            <dd>{{ part.action }}<p v-show="agent">{{ part.detail }}</p></dd>
          </div>
        </dl>
        <dl class="guide-example">
          <div><dt>Try</dt><dd>{{ guide.example[0] }}</dd></div>
          <div><dt>Result</dt><dd>{{ guide.example[1] }}</dd></div>
        </dl>
        <div class="agent-notes" v-show="agent">
          <p v-if="guide.capabilities.length === 1">{{ guide.capabilities[0].detail }}</p>
          <p>{{ guide.detail }}</p>
        </div>
      </GuideTopic>

      <GuideChecks class="extra-detail" :tools="[guide]" />
      <GuideTopic class="extra-detail" section="recovery" title="Recovery" :hint="guide.recovery[0]" :aliases="['failure-and-recovery','example-receipt']">
        <p>{{ guide.recovery[1] }}</p>
        <template v-if="guide.workflow">
          <h3>{{ guide.workflow.recovery[0] }}</h3>
          <p>{{ guide.workflow.recovery[1] }}</p>
        </template>
        <RunReceipt v-if="runner" v-show="agent" />
      </GuideTopic>

      <CliReference v-if="cli" />
      <Walkthrough v-else :group="group" :guide="guide" />
    </div>
    <ReviewNav :component="row.id" :embedded="!standalone" @select="select" />
  </article>
</template>
