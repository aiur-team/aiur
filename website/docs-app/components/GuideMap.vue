<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import { glyph } from '../../src/home/glyphs.js'
import diagram from '../../diagrams/intake/prompt.workflow.json'

const { rows, families } = data
const bySlug = new Map(rows.map(row => [row.slug, row]))
const examples: Record<string, string[]> = {
  receive: ['group-chat', 'speech-transcription', 'conversation-widget'],
  understand: ['group-intake', 'request', 'research-spike', 'group-build-order', 'work-claims'],
  act: ['group-runner', 'message-delivery', 'request', 'configuration', 'group-gateway'],
  verify: ['pr-evidence-check', 'group-testing', 'review-policy', 'ci-diagnosis'],
  ship: ['merge-queue', 'release-automation', 'main-branch-health']
}
// Use the editable Archify workflow for the responsive controls and the full vector drawing.
const steps = diagram.mainPath.map(id => ({
  ...diagram.nodes.find(n => n.id === id)!,
  items: examples[id].map(slug => bySlug.get(slug)!)
}))
const stage = ref(steps[0].id)
const current = computed(() => steps.find(step => step.id === stage.value)!)
const selected = ref('')
const active = computed(() => families.find(g => g.id === selected.value))
const groups = families.map(g => ({ ...g, items: rows.filter(r => r.family === g.id)
  .sort((a,b) => a.level - b.level || a.name.localeCompare(b.name, 'en')) }))
const visible = computed(() => groups.filter(g => !selected.value || g.id === selected.value))
const path = (slug: string) => withBase('/components/' + slug)
const pointing = ref('')
function pick(id: string) {
  selected.value = selected.value === id ? '' : id
  pointing.value = ''
}
onMounted(() => {
  const url = new URL(location.href)
  const phase = url.searchParams.get('phase')
  const family = url.searchParams.get('category')
  if (phase && steps.some(s => s.id === phase)) stage.value = phase
  if (family) selected.value = families.find(g => g.id === family || g.title === family)?.id || ''
  watch([stage, selected], ([step, group]) => {
    const link = new URL(location.href)
    link.searchParams.set('phase', step)
    if (group) link.searchParams.set('category', group)
    else link.searchParams.delete('category')
    history.replaceState(history.state, '', link)
  })
})
</script>

<template>
<section class="guide-map" id="browse" aria-label="Explore the proposed factory">
  <div class="journey">
    <div class="caption">
      <b>From prompt to outcome</b>
      <a :href="withBase('/diagrams/intake/prompt.workflow.svg')" target="_blank" rel="noopener">Full diagram ↗</a>
    </div>
    <div class="phases" role="group" aria-label="Factory phases">
      <button v-for="step in steps" :key="step.id" type="button" :aria-pressed="step.id === stage"
        @click="stage = step.id" aria-controls="phase-detail" :aria-label="step.label+' phase'">
        <span aria-hidden="true" v-html="glyph(step.items[0].icon,23)" />
        <strong>{{ step.label }}</strong>
        <small>{{ step.sublabel }}</small>
      </button>
    </div>
    <div id="phase-detail" aria-live="polite">
      <div>{{ current.explanation }}</div>
      <div class="picks">
        <a v-for="r in current.items" :key="r.id" :href="path(r.slug)" :data-family="r.family">
          <span aria-hidden="true" v-html="glyph(r.icon,17)" />{{ r.name }}
        </a>
      </div>
    </div>
  </div>
  <div class="catalog">
    <div class="caption">
      <b>{{ rows.length }} components</b>
      <span class="hint">{{ pointing || 'Choose a category to see names' }}</span>
    </div>
    <div role="group" aria-label="Component categories" class="choices">
      <button type="button" :aria-pressed="!selected" @click="pick('')">All</button>
      <button v-for="g in groups" :key="g.id" type="button" :data-family="g.id"
        :aria-pressed="selected === g.id" :aria-label="selected === g.id ? 'Clear '+g.title+' filter' : g.title"
        :title="g.example" @click="pick(g.id)">
        <span aria-hidden="true" v-html="glyph(selected === g.id ? 'x-mark' : g.art,16)" />
        {{ g.title }}
      </button>
    </div>
    <nav class="icons" :class="{ detailed: active }" :aria-label="(active?.title || 'All') + ' component guides'">
      <div v-for="g in visible" :key="g.id" :data-family="g.id" role="group" :aria-label="g.title">
        <a v-for="r in g.items" :key="r.id" :href="path(r.slug)" :aria-label="r.name" :title="r.name"
          @mouseenter="pointing = r.name" @mouseleave="pointing = ''" @focus="pointing = r.name" @blur="pointing = ''">
          <span aria-hidden="true" v-html="glyph(r.icon,20)" />
          <template v-if="active">{{ r.name }}</template>
        </a>
      </div>
    </nav>
    <a v-if="active" class="all-link" :href="path('')+'?category='+active.id">Compare {{ active.title }} components →</a>
  </div>
</section>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
.guide-map { container-type:inline-size; border-radius:18px; border:1px solid var(--aiur-line); overflow:hidden; }
.journey {background:radial-gradient(var(--aiur-line) .7px,transparent 1px) 0 0/15px 15px,var(--vp-c-bg-soft);
  border-bottom:1px solid var(--aiur-line)}
.journey,.catalog {padding:20px}
.caption,.choices,.picks,.icons,.icons a,.picks a,.choices button {display:flex; align-items:center}
.caption {justify-content:space-between; gap:8px; font-size:14px; line-height:1.4}
.caption b {font-size:16px}
.caption a,.hint {font-size:13px; text-align:right}
.hint {color:var(--vp-c-text-2)}
.phases {display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:clamp(12px,3cqw,32px); margin:16px 0;}
.phases button {position:relative; display:flex; flex-direction:column; align-items:center;
  padding:12px 4px; background:var(--vp-c-bg); border:1px solid var(--aiur-line); border-radius:12px;
  justify-content:start; font-size:clamp(12px,2cqw,15px); line-height:1.4; gap:5px}
.phases button span {color:var(--vp-c-brand-1)}
.phases button small {font-size:12px; color:var(--vp-c-text-2); text-align:center}
.phases button:not(:last-child)::after {content:''; position:absolute; width:clamp(12px,3cqw,32px);
  height:10px; left:100%; top:calc(50% - 5px); background:var(--vp-c-text-2);
  clip-path:polygon(0 43%,calc(100% - 6px) 43%,calc(100% - 6px) 0,100% 50%,calc(100% - 6px) 100%,calc(100% - 6px) 57%,0 57%)}
.phases button:is(:hover,[aria-pressed=true]) {border-color:var(--vp-c-brand-1);
  background:color-mix(in srgb,var(--vp-c-brand-1) 9%,var(--vp-c-bg)); color:var(--vp-c-brand-1)}
#phase-detail {font-size:15px; line-height:1.52}
.choices,.picks,.icons {gap:6px; flex-wrap:wrap; margin-top:12px}
.choices button,.picks a,.icons a {--tint:color-mix(in srgb,var(--family) 9%,var(--vp-c-bg));
  color:var(--family); min-height:34px; background:var(--tint); font-size:13px; gap:5px; text-align:left;
  line-height:1.35; border:1px solid transparent; padding:4px 9px; font-weight:550; border-radius:22px; text-decoration:none}
.choices button:first-child {--family:var(--vp-c-text-1)}
.choices button:is([aria-pressed=true],:hover),.icons a:hover,.picks a:hover {border-color:currentColor}
.guide-map :is(button,a):focus-visible {outline:2px solid var(--vp-c-brand-1); outline-offset:1px}
.icons {gap:4px; margin-top:16px}
.icons>div {display:contents}
.icons a {width:36px; height:36px; border-radius:8px; padding:0; justify-content:center}
.icons span {flex-shrink:0}
@container (min-width:975px) {
  .icons:not(.detailed) a {width:calc((100% - 100px) / 26)}
}
.detailed>div {display:grid; width:100%; grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr)); gap:6px}
.detailed a {width:auto; height:auto; padding:8px 10px; gap:9px; justify-content:start; font-size:14px}
.all-link {display:inline-block; margin-top:14px; font-size:14px}
@container (max-width:620px) {
  .journey,.catalog {padding:14px}
  .phases {gap:6px; display:flex; flex-wrap:wrap}
  .phases button {flex:1 0 27%; font-size:13px; padding:8px 4px}
  .phases button:not(:last-child)::after,.phases button small,.hint {display:none}
  .caption b {font-size:14px}
  .caption a {font-size:12px}
  .choices button,.picks a {min-height:38px}
  .icons a {width:38px; height:38px}
  .detailed a {width:auto; height:auto; min-height:42px}
}
</style>
