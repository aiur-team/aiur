<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase, useRouter } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
import { needs } from '../../src/home/needs.js'
import type { Row } from '../scripts/audit'
import { data } from './directory.data'
import { useReadingMode, useTopics } from './reading-mode'
import { guideLink } from './guide-route'
import GuideRelations from './GuideRelations.vue'
import ReviewNav from './ReviewNav.vue'
import RunnerDiagrams from './RunnerDiagrams.vue'

const props = defineProps<{ row: Row, standalone?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
const { agent } = useReadingMode()
const card = ref<HTMLElement>()
useTopics(card,agent)
const router = useRouter()
const runner = computed(() => props.row.id === 'BO-01')
const order = data.rows.slice().sort((a,b) => a.reviewRank - b.reviewRank)
const build: Record<string,string[]> = needs
const source = 'https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/'
const links = computed(() => [
  { name: 'Build dependencies', items: order.filter(c => build[props.row.slug]?.includes(c.slug)) },
  { name: 'Build dependents', items: order.filter(c => build[c.slug]?.includes(props.row.slug)) }
])
const path = (slug: string) => props.standalone ? withBase('/components/'+slug) : guideLink(slug,agent.value)
function select(slug: string) {
  if (props.standalone) router.go(path(slug))
  else emit('select',slug)
}
</script>

<template>
  <article ref="card" :id="standalone ? 'component-detail' : undefined" :tabindex="standalone ? -1 : undefined" :aria-label="row.name" :data-family="row.family"
           class="componentGlass" :class="standalone ? 'brief-single' : 'brief-inline'">
    <div class="brief-head" v-if="!standalone">
      <span class="symbol" aria-hidden="true" v-html="glyph(row.icon,25)" />
      <h1 id="brief-title">{{ row.name }}</h1>
      <button class="close" type="button" aria-label="Close component details" @click="emit('close')">
        <span aria-hidden="true" v-html="glyph('x-mark', 20)" />
      </button>
    </div>
    <p class="profile-value">{{ runner ? 'Let one agent delegate a task to another and recover the answer after a disconnect.' : row.value }}</p>
    <div class="facts">
      <span class="scale" :data-band="row.level-1" role="img" :aria-label="'Determinism '+row.level+' of 5, '+row.balance">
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
    </template>
    <template v-else>
      <p>{{ row.goal }}</p>
      <GuideRelations :row="row" @select="select" />
    </template>
    <slot :select="select" />
    <div class="resources">
      <a :href="source+'components/'+row.id+'.md'">V1 specification</a>
      <a v-if="runner" href="https://github.com/aiur-team/aiur/issues/9061">First ticket ↗</a>
      <a :href="'/#component/'+row.slug" target="_self">Homepage example</a>
    </div>
    <ReviewNav :component="row.id" :embedded="!standalone" @select="select" />
  </article>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
article{container-type:inline-size;scroll-margin-top:calc(var(--vp-nav-height) + 58px)}
.componentGlass{border-radius:18px;padding:clamp(14px,2vw,22px)}
.brief-inline{margin:0 0 20px}
article:focus{outline:none}
.brief-head,.facts,.resources,.symbol,.close,.scale,.meter,.pair,.build-links dd,.build-links a{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.brief-head{display:grid;grid-template-columns:auto 1fr auto}
#brief-title{padding:0;margin:0;border:none;font-size:clamp(22px,4.5cqw,29px);line-height:1.15;letter-spacing:-.025em;overflow-wrap:anywhere}
.symbol{color:var(--family);background:color-mix(in srgb,var(--family) 10%,transparent);padding:8px;border-radius:10px}
.close{margin-left:auto;width:36px;height:36px;justify-content:center;border-radius:8px}
.close:hover{background:var(--vp-c-bg-soft)}
p{font-size:15px;line-height:1.55;margin:10px 0;text-wrap:pretty}
.profile-value{font-size:clamp(16px,2cqw,18px);line-height:1.4;font-weight:510;color:var(--vp-c-text-1);margin:12px 0}
.facts{font-size:13px;color:var(--vp-c-text-2);gap:7px;margin:8px 0 14px}
.scale{gap:7px;margin-right:8px;color:var(--vp-c-text-1)}
.meter{gap:3px}
.meter i{width:10px;height:11px;display:block;background:var(--aiur-line);border-radius:2px}
.meter i.lit{background:var(--tone)}
.scale b{color:var(--tone)}
.pair{overflow:hidden;border:1px solid var(--aiur-line);border-radius:6px;background:var(--vp-c-bg-soft);gap:7px;padding-left:7px;font-size:12px;line-height:1.5}
.pair b{padding:3px 7px;background:var(--vp-c-brand-soft);color:var(--vp-c-text-1);font-weight:600}
.build-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0 14px;line-height:1.35;font-size:13px}
.build-links dt{font-weight:600;margin-bottom:6px;color:var(--vp-c-text-2)}
.build-links dd{margin:0;gap:5px;color:var(--vp-c-text-2)}
.build-links a{gap:5px;max-width:100%;overflow-wrap:anywhere;text-decoration:none;background:color-mix(in srgb,var(--family) 8%,var(--vp-c-bg));padding:5px 7px;border-radius:6px;font-weight:500;color:var(--vp-c-text-1)}
.build-links a span,.build-links a:hover{color:var(--family)}
.resources{gap:6px 18px;margin-top:12px;font-size:14px}
.resources a{text-decoration:none;font-weight:550;color:var(--vp-c-brand-1)}
.resources a:hover{text-decoration:underline}
.resources{margin-bottom:12px}
article :deep(:is(a,button,summary):focus-visible){outline:2px solid var(--vp-c-brand-1);outline-offset:3px}
@container(max-width:510px){
 .scale{width:100%}
 .build-links a{font-size:12px}
}
</style>
