<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import { glyph } from '../../src/home/glyphs.js'
import FactoryMap from './FactoryMap.vue'

const { rows, categories } = data
const path = (slug: string) => withBase('/components/' + slug)
const groups = categories.map(name => ({ name, items: rows.filter(r => r.category === name) }))
const steps = [
  ['BO-08', 'Define', 'Check for overlapping work and describe the result you need.'],
  ['BO-01', 'Run', 'Start a single attempt and preserve its result across disconnects.'],
  ['BO-10', 'Verify', 'Match each required check to the exact revision under review.'],
  ['BO-11', 'Land', 'Keep the queue moving when a combined change fails.']
].map(([id,verb,text]) => ({ ...rows.find(r => r.id === id)!, verb, text }))
const selected = ref(1)
const current = computed(() => steps[selected.value])
const pages = [
  ['Implementation matrix','Compare readiness, effort and confidence.','/components/matrix'],
  ['Dependency graph','Follow the inputs each integration test needs.','/components/graph'],
  ['Design decisions','See which parts can be simplified or retired.','/v1/decisions'],
  ['Factory comparison','Compare the evidence and plan a fair trial.','/v1/benchmark']
]
</script>

<template>
  <header class="intro">
    <div class="label"><i></i> Aiur V1 &nbsp; / &nbsp; Design preview</div>
    <h1 id="overview">Component guide</h1>
    <p>Explore how Aiur takes a request to a verified change. Start with one component or follow the work through the factory.</p>
    <div class="actions">
      <VPButton theme="brand" text="All components" href="/components/" />
      <VPButton theme="alt" text="Get started" href="/v1/quick-start" />
    </div>
    <p class="legacy">Running Aiur today? <a :href="withBase('/v0/')">Open the V0 docs →</a></p>
  </header>

  <section class="walk" aria-label="Example delivery workflow">
    <div class="label">One route through the factory</div>
    <div class="stations">
      <button v-for="(step,i) in steps" :key="step.id" type="button" :aria-pressed="i===selected"
        @click="selected=i" :aria-label="step.verb + ' with ' + step.name">
        <FactoryMap :stage="i" />
        <b>{{ step.verb }}</b>
      </button>
    </div>
    <div aria-live="polite" class="station-detail">
      <a :href="path(current.slug)">{{ current.name }} →</a>
      <span>{{ current.text }}</span>
    </div>
  </section>

  <h2 id="browse">Browse by category</h2>
  <p>{{ rows.length }} proposed components in {{ categories.length }} categories. Each guide separates working features from planned interfaces.</p>
  <div class="topics">
    <a v-for="g in groups" :key="g.name" :href="path('')+'?category='+encodeURIComponent(g.name)">
      <span aria-hidden="true" v-html="glyph(g.items[0].icon,22)" />
      <strong>{{ g.name }}</strong><small>{{ g.items.length }}</small>
    </a>
  </div>
  <h2 id="plan">Plan an integration</h2>
  <div class="resources">
    <a v-for="[title,body,href] in pages" :key="href" :href="withBase(href)">
      <strong>{{ title }} →</strong><span>{{ body }}</span>
    </a>
  </div>
</template>

<style scoped>
.intro { padding: 4px 0 14px; }
.label, .topics small { font: 600 12px/1.5 var(--vp-font-family-mono); color: var(--vp-c-text-2); }
.label { letter-spacing: .08em; text-transform: uppercase; }
.intro .label { color: var(--vp-c-brand-1); }
.label i { display:inline-block; width: 8px; height:8px; background:currentColor; border-radius:2px; }
.intro h1 { font:400 clamp(30px,4.2vw,53px)/1.14 Bungee,sans-serif; letter-spacing: -.025em; margin:16px 0; }
.intro p { font-size:18px; line-height:1.5; max-width:610px; color:var(--vp-c-text-2); }
.actions { display:flex; gap:10px; flex-wrap:wrap; margin-top:22px; }
.intro .actions :deep(.VPButton) { text-decoration:none; }
.intro .legacy { font-size:14px; }
.walk { border:1px solid var(--aiur-line); border-radius:18px; overflow:hidden;
 background:radial-gradient(var(--aiur-line) .8px, transparent 1px) 0 0/14px 14px,var(--vp-c-bg-soft); }
.walk .label { margin:20px 20px 0; }
.stations { display:grid; grid-template-columns:repeat(4,1fr); margin:0 3% 14px; }
.stations button { display:grid; justify-items:center; text-align:center; color:var(--vp-c-text-2); padding:0; min-width:0; }
.stations b { border-radius: 30px; padding: 2px 13px; font-size:14px; }
.stations button[aria-pressed=true] b { background:var(--vp-button-brand-bg); color:white; }
.stations button:hover, .stations button[aria-pressed=true] { color:var(--vp-c-brand-1); }
.station-detail { background:var(--vp-c-bg); padding:18px 22px; border-top:1px solid var(--aiur-line);
  display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 16px; font-size:15px; line-height:1.5; }
.station-detail a { font-weight:650; }
.topics, .resources { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
.topics a, .resources a { display:flex; align-items:center; gap:12px; padding:15px; border:1px solid var(--aiur-line);
  color:var(--vp-c-text-1); text-decoration:none; border-radius:10px; font-size:15px; line-height:1.45; }
.topics span, .resources strong { color:var(--vp-c-brand-1); }
.topics small { margin-left:auto; }
.resources a { align-items:start; padding:20px; flex-direction:column; gap:6px; color:var(--vp-c-text-2); }
.topics a:hover, .resources a:hover { background:var(--vp-c-brand-soft); border-color:var(--vp-c-brand-1); }
@media(max-width:700px) {
  .topics, .resources {grid-template-columns:1fr;}
  .intro p{font-size:16px}
  .stations b {font-size:13px;padding:2px 7px}
  .walk .label {font-size:10px;margin:14px 12px 4px;}
  .station-detail{padding:15px}
  .actions {gap:8px}
}
</style>
