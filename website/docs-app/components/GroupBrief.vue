<script setup lang="ts">
import { computed, ref } from 'vue'
import { glyph } from '../../src/home/glyphs.js'
import Walkthrough from './Walkthrough.vue'
import CliReference from './CliReference.vue'
import DonateDetails from './DonateDetails.vue'
import UpdatesDetails from './UpdatesDetails.vue'
import { groupProviders, providerTags } from '../../src/home/provider-tags.js'
import { data } from './directory.data'
import { groupRating, guideLink, type Group } from './guide-route'
import { useReadingMode, useTopics } from './reading-mode'
import GuideTopic from './GuideTopic.vue'
import GuideScope from './GuideScope.vue'
import InstallBox from './InstallBox.vue'
import GuideChecks from './GuideChecks.vue'
import GuideTickets from './GuideTickets.vue'
import './profile.css'

const props = defineProps<{ group: Group, primary?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
const { agent } = useReadingMode()
const card = ref<HTMLElement>()
useTopics(card, agent)

const tools = computed(() => props.group.members.map(slug => ({
  ...data.rows.find(t => t.slug === slug)!, ...data.bindings[slug], checks: data.checks[slug]
})))
const providers = computed(() => groupProviders(tools.value))

const rating = computed(() => groupRating(props.group, tools.value))
</script>

<template>
  <article ref="card" :aria-label="group.name" :data-family="group.family" :data-band="rating.level-1"
      class="componentGlass user-guide brief-inline group-brief vp-raw">
    <div class="agent-reference">
      <div class="guide-intro">
        <div>
          <header class="brief-head">
            <span class="symbol" aria-hidden="true" v-html="glyph(group.icon,25)" />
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
        <InstallBox :key="group.slug" :slug="group.capability?.id ?? group.members[0]" />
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
      <DonateDetails v-if="group.capability?.id === 'donate'" :helper="group.capability" :agent="agent" />
      <template v-else>
        <CliReference v-if="group.slug === 'cli'" />
        <Walkthrough v-else :group="group" @select="emit('select',$event)" />
        <p v-show="agent" class="agent-preface">These are proposed interfaces. Check the installed tool and its permissions before use.</p>
        <GuideScope :group="group" />
        <UpdatesDetails v-if="group.capability?.id === 'updates'" :capability="group.capability" :agent="agent"
                        @select="emit('select',$event)" />
        <GuideTickets :slugs="group.capability ? [group.slug] : group.members" />
        <GuideChecks v-if="tools.length" :tools="tools" />
        <div v-if="tools.length" class="tool-heading">
          <h2>Tool guides</h2>
          <span v-if="tools.length > 1">Group determinism is the rounded average of these tools.</span>
        </div>
        <GuideTopic v-for="tool in tools" :key="tool.slug" :section="'tool-'+tool.slug" :title="tool.name"
                    :hint="'V1 '+tool.ready">
          <p v-if="tool.goal !== group.summary">{{ tool.goal }}</p>
          <dl class="tool-fields">
            <div><dt>Determinism</dt><dd>{{ tool.balance }}</dd></div>
            <div><dt>Skill</dt><dd><code>{{ tool.skill }}</code></dd></div>
            <div v-if="tool.cli"><dt>CLI</dt><dd><code>{{ tool.cli }}</code></dd></div>
            <div v-if="tool.library?.length"><dt>Library</dt><dd><code v-for="fn in tool.library" :key="fn">{{ fn }}</code></dd></div>
          </dl>
          <dl v-if="tool.providers?.length" class="guide-fields" aria-label="Planned provider operations">
            <div v-for="provider in tool.providers" :key="provider.mark">
              <dt>{{ provider.name }}</dt><dd>{{ provider.use }}</dd>
            </div>
          </dl>
          <a class="tool-guide" :href="guideLink(tool.slug,agent)" @click.left.exact.prevent="emit('select',tool.slug)">
            {{ tool.name }} guide <span aria-hidden="true">→</span>
          </a>
        </GuideTopic>
      </template>
    </div>
  </article>
</template>

<style scoped>
.group-features{list-style:disc;padding:0 0 0 18px;font-size:.92rem}
.group-features li::marker{color:var(--family)}
.tool-heading,.tool-fields{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 16px}
.tool-heading{justify-content:space-between;margin-bottom:5px;color:var(--quiet);font-size:.8rem}
.tool-heading h2{margin:0;padding:0;border:0;font-size:.86rem;font-weight:600}
.tool-fields{margin:10px 0;font-size:.89rem}
.tool-fields dt{font-size:.8rem;color:var(--quiet);font-weight:570}
.tool-fields code{margin:2px 4px 2px 0}
.tool-guide{display:inline-block;color:var(--family);font-weight:600;font-size:.92rem;padding-block:6px}
.tool-guide:hover{text-decoration:underline;text-underline-offset:.18em}
.group-brief .guide-fields{margin:8px 0;font-size:.88rem}
.group-brief .guide-fields dt{font-weight:570}
</style>
