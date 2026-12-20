<script setup lang="ts">
import { computed } from 'vue'
import { withBase, useRouter } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
import { needs } from '../../src/home/needs.js'
import type { Row } from '../scripts/audit'
import { data } from './directory.data'
import { useReadingMode } from './reading-mode'
import { guideLink } from './guide-route'
import GuideRelations from './GuideRelations.vue'
import RunReceipt from './RunReceipt.vue'
import RunnerDetails from './RunnerDetails.vue'
import RunnerDiagrams from './RunnerDiagrams.vue'

const props = defineProps<{ row: Row, standalone?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
const { agent, setAgent } = useReadingMode()
const router = useRouter()
const runner = computed(() => props.row.id === 'BO-01')
const order = data.rows.slice().sort((a,b) => a.reviewRank - b.reviewRank)
const next = computed(() => order[props.row.reviewRank])
const previous = computed(() => order[props.row.reviewRank - 2])
const build: Record<string,string[]> = needs
const source = 'https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const links = computed(() => [
  { name: 'Dependencies', items: order.filter(c => build[props.row.slug]?.includes(c.slug)) },
  { name: 'Dependents', items: order.filter(c => build[c.slug]?.includes(props.row.slug)) }
])
const path = (slug: string) => props.standalone ? withBase('/components/'+slug) : guideLink(slug,agent.value)
function select(slug: string) {
  if (props.standalone) router.go(path(slug))
  else emit('select',slug)
}
</script>

<template>
  <article :id="standalone ? 'component-detail' : undefined" :tabindex="standalone ? -1 : undefined" :aria-label="row.name" :data-family="row.family"
           class="componentGlass" :class="standalone ? 'brief-single' : 'brief-inline'">
    <div class="brief-head" v-if="!standalone">
      <span class="symbol" aria-hidden="true" v-html="glyph(row.icon,25)" />
      <h1 id="brief-title">{{ row.name }}</h1>
      <button class="close" type="button" aria-label="Close component details" @click="emit('close')">
        <span aria-hidden="true" v-html="glyph('x-mark', 20)" />
      </button>
    </div>
    <p class="lead">{{ runner ? 'Let one agent delegate a task to another and recover the answer after a disconnect.' : row.value }}</p>
    <div class="facts">
      <span class="scale" role="img" :aria-label="'Determinism '+row.level+' of 5, '+row.balance">
        Determinism
        <span class="meter"><i v-for="n in 5" :key="n" :class="{ lit: n <= row.level }" /></span>
        <b>{{ row.balance }}</b>
      </span>
      <span class="pair">Today<b>{{ row.current }}</b></span>
      <span class="pair">V1<b>{{ row.ready }}</b></span>
      <span class="pair" v-if="runner">Language<b>TypeScript</b></span>
    </div>

    <template v-if="runner">
      <RunnerDiagrams compact @select="select" />
      <dl class="build-links vp-raw" aria-label="Build dependencies">
        <div v-for="group in links" :key="group.name">
          <dt>{{ group.name }}</dt>
          <dd v-if="!group.items.length">None</dd>
          <dd v-else>
            <a v-for="peer in group.items" :key="peer.id" :href="path(peer.slug)" :data-family="peer.family"
               @click.left.exact.prevent="select(peer.slug)">
              <span v-html="glyph(peer.icon,16)" aria-hidden="true"/>{{ peer.name }}
            </a>
          </dd>
        </div>
      </dl>
      <div class="brief-more">
        <RunnerDetails :row="row" :expanded="agent" />
        <details :open="agent">
          <summary>Runtime connections</summary>
          <GuideRelations :row="row" @select="select" />
        </details>
        <details :open="agent">
          <summary>Example receipt</summary>
          <RunReceipt />
        </details>
        <details :open="agent">
          <summary>Why code?</summary>
          <p>Agents decide what to delegate. Code keeps one run ID across reconnects and enforces the model, effort and time limits. The caller checks the output separately from the worker’s exit.</p>
        </details>
      </div>
    </template>
    <template v-else>
      <p>{{ row.goal }}</p>
      <GuideRelations :row="row" @select="select" />
      <p class="skill">Proposed skill <code>{{ row.skill }}</code></p>
    </template>
    <div class="resources">
      <button type="button" v-if="standalone" @click="setAgent(true)">Agent reference</button>
      <a v-else :href="withBase('/components/'+row.slug+'?view=agent')">Full reference</a>
      <a :href="source+'components/'+row.id+'.md'">V1 spec ↗</a>
      <a v-if="runner" href="https://github.com/aiur-team/aiur/issues/9061">First ticket ↗</a>
    </div>
    <nav aria-label="Review components in build order" class="vp-raw">
      <a v-if="previous" :href="path(previous.slug)" @click.left.exact.prevent="select(previous.slug)">← {{ previous.name }}</a>
      <span v-else />
      <span class="position">Build order {{ row.reviewRank }} / {{ order.length }}</span>
      <a v-if="next" :href="path(next.slug)" @click.left.exact.prevent="select(next.slug)">{{ next.name }} →</a>
    </nav>
  </article>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
article{container-type:inline-size;scroll-margin-top:calc(var(--vp-nav-height) + 58px)}
.componentGlass{border-radius:18px;padding:clamp(14px,2vw,22px)}
.brief-inline{margin:0 0 20px}
article:focus{outline:none}
.brief-head,.facts,.resources,.symbol,.close,nav,.scale,.meter,.pair,.build-links dd,.build-links a{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.brief-head{display:grid;grid-template-columns:auto 1fr auto}
#brief-title{padding:0;margin:0;border:none;font-size:clamp(22px,4.5cqw,29px);line-height:1.15;letter-spacing:-.025em;overflow-wrap:anywhere}
.symbol{color:var(--family);background:color-mix(in srgb,var(--family) 10%,transparent);padding:8px;border-radius:10px}
.close{margin-left:auto;width:36px;height:36px;justify-content:center;border-radius:8px}
.close:hover{background:var(--vp-c-bg-soft)}
p{font-size:15px;line-height:1.55;margin:10px 0;text-wrap:pretty}
.lead{font-size:clamp(16px,2cqw,18px);line-height:1.4;font-weight:510;color:var(--vp-c-text-1);margin:12px 0}
.facts{font-size:13px;color:var(--vp-c-text-2);gap:7px;margin:8px 0 14px}
.scale{gap:7px;margin-right:8px;color:var(--vp-c-text-1)}
.meter{gap:3px}
.meter i{width:10px;height:11px;display:block;background:var(--aiur-line);border-radius:2px}
.meter i.lit{background:var(--family)}
.scale b{color:var(--family)}
.pair{overflow:hidden;border:1px solid var(--aiur-line);border-radius:6px;background:var(--vp-c-bg-soft);gap:7px;padding-left:7px;font-size:12px;line-height:1.5}
.pair b{padding:3px 7px;background:var(--vp-c-brand-soft);color:var(--vp-c-text-1);font-weight:600}
.build-links{margin:12px 0 14px;line-height:1.35;font-size:13px}
.build-links div{display:grid;grid-template-columns:106px 1fr;padding:4px 0}
.build-links dt{font-weight:600;align-self:center}
.build-links dd{margin:0;gap:5px;color:var(--vp-c-text-2)}
.build-links a{gap:5px;text-decoration:none;background:color-mix(in srgb,var(--family) 8%,var(--vp-c-bg));padding:5px 7px;border-radius:6px;font-weight:500;color:var(--vp-c-text-1)}
.build-links a span,.build-links a:hover{color:var(--family)}
.skill,.brief-more{font-size:14px}
.brief-more :deep(details){margin:0;border:0;border-top:1px solid var(--aiur-line);border-radius:0;padding:9px 0;background:none}
.brief-more :deep(summary){cursor:pointer;font-weight:600;line-height:1.55;padding:0;margin:0}
.brief-more :deep(details[open] summary){margin-bottom:9px}
.resources{gap:6px 18px;margin-top:12px;font-size:14px}
.resources :is(a,button),nav a{text-decoration:none;font-weight:550;color:var(--vp-c-brand-1)}
.resources :is(a,button):hover,nav a:hover{text-decoration:underline}
nav{display:grid;grid-template-columns:1fr auto 1fr;margin-top:14px;border-top:1px solid var(--aiur-line);padding-top:10px;font-size:14px}
nav a:last-child{text-align:right}
.position{font-size:12px;color:var(--vp-c-text-2)}
article :deep(:is(a,button,summary):focus-visible){outline:2px solid var(--vp-c-brand-1);outline-offset:3px}
@container(max-width:510px){
 .scale{width:100%}
 .build-links div{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
 .build-links a{font-size:12px}
 .position{grid-area:1/1/2/3}
 nav{grid-template-columns:1fr 1fr}
 nav a{grid-row:2}
}
</style>
