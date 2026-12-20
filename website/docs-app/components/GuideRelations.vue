<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import type { Row } from '../scripts/audit'
import { data } from './directory.data'
import { glyph } from '../../src/home/glyphs.js'
import { needs } from '../../src/home/needs.js'

const props = defineProps<{ row: Row }>()
const emit = defineEmits<{ select: [slug: string] }>()
const runner = computed(() => props.row.id === 'BO-01')
const build = ref(false)
const runtime = computed(() => runner.value && !build.value)
const expanded = ref('')
watch(() => props.row.id, () => {
  build.value = false
  expanded.value = ''
})

type Link = { row: Row, note?: string }
type Branch = { key: string, title: string, links: Link[], empty?: string }
const byId = new Map(data.rows.map(r => [r.id, r]))
const peer = (id: string, note: string): Link => ({ row: byId.get(id)!, note })

// Selected V1 handoffs from BO-01's boundary, launch/PROVIDERS.md and the named
// consumer specs. The provider adapter belongs to Runner. No separate package.
const collaborators: Branch[] = [
  { key: 'callers', title: 'Can start a run', links: [
    peer('BO-09', 'Dispatches ticket work'),
    peer('BO-19', 'Runs one workflow step'),
    peer('BO-37', 'Starts eligible project work')
  ] },
  { key: 'setup', title: 'Optional setup', links: [
    peer('BO-41', 'Supplies role instructions'),
    peer('BO-24', 'Chooses an eligible provider'),
    peer('BO-13', 'Isolates the worker'),
    peer('BO-25', 'Reserves a budget')
  ] },
  { key: 'results', title: 'Uses the results', links: [
    peer('BO-31', 'Collects run events'),
    peer('BO-50', 'Matches messages to turns'),
    peer('BO-10', 'Verifies required evidence')
  ] }
]

// needs maps a consumer to inputs for its integration check. Keep it separate
// from runtime calls, including when the same component appears in both.
const inputs: Record<string, readonly string[]> = needs
const branches = computed<Branch[]>(() => {
  if (runtime.value) return collaborators
  const slug = props.row.slug
  const links = (match: (r: Row) => boolean) => data.rows.filter(match)
    .sort((a,b) => a.reviewRank - b.reviewRank).map(row => ({ row }))
  return [
    { key: 'inputs', title: 'Inputs for its tests', empty: 'No earlier component required.',
      links: links(r => inputs[slug]?.includes(r.slug)) },
    { key: 'consumers', title: 'Tests that use it', empty: 'No later test depends on it.',
      links: links(r => inputs[r.slug]?.includes(slug)) }
  ]
})
const { agent } = useReadingMode()
const path = (slug: string) => guideLink(slug,agent.value)
</script>

<template>
  <figure class="guide-relations vp-raw">
    <figcaption>
      <strong>{{ runner ? 'Proposed connections' : 'Build dependencies' }}</strong>
      <div v-if="runner" role="group" aria-label="Connection type" class="modes">
        <button type="button" :aria-pressed="runtime" @click="build = false">At runtime</button>
        <button type="button" :aria-pressed="!runtime" @click="build = true">Build dependencies</button>
      </div>
    </figcaption>
    <div class="tree" :data-view="runtime ? 'runtime' : 'build'" aria-live="polite">
      <div class="root" :data-family="row.family">
        <b><span aria-hidden="true" v-html="glyph(row.icon, 21)" />{{ row.name }}</b>
        <span v-if="runtime">On its own, it needs a prompt, a workspace and an approved provider. No ticket or Executor required.</span>
        <span v-else>These links show inputs for integration tests. Install only what your task needs.</span>
      </div>
      <div class="branches">
        <div v-for="group in branches" :key="group.key" class="branch" :data-group="group.key"
          role="group" :aria-label="group.title">
          <strong>{{ group.title }}</strong>
          <span v-if="!group.links.length" class="empty">{{ group.empty }}</span>
          <a v-for="link in group.links.slice(0, expanded === group.key ? undefined : 5)"
            :key="link.row.id" :data-relation="link.row.id" :data-family="link.row.family"
            :href="path(link.row.slug)" :aria-label="link.row.name" :aria-description="link.note"
            @click.left.exact.prevent="emit('select', link.row.slug)">
            <span class="icon" aria-hidden="true" v-html="glyph(link.row.icon, 18)" />
            <b>{{ link.row.name }}</b>
            <small v-if="link.note">{{ link.note }}</small>
          </a>
          <button v-if="group.links.length > 5" class="more" type="button" :aria-expanded="expanded === group.key"
            @click="expanded = expanded === group.key ? '' : group.key">
            {{ expanded === group.key ? 'Show fewer' : 'Show ' + (group.links.length - 5) + ' more' }}
          </button>
        </div>
      </div>
    </div>
  </figure>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
.guide-relations { container-type:inline-size; margin:0; min-width:0; color:var(--vp-c-text-1); line-height:1.4; }
figcaption,.modes,.root b,.icon { display:flex; align-items:center; }
figcaption { justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px; font-size:16px; }
.modes { flex-wrap:wrap; gap:2px; background:var(--vp-c-bg-soft); border-radius:10px; padding:3px; }
.modes button,.more { font-size:13px; font-weight:550; line-height:1.35; border-radius:8px; min-height:34px; padding:5px 10px; }
.modes button[aria-pressed=true] { color:var(--vp-c-brand-1); background:var(--vp-c-bg); box-shadow:var(--vp-shadow-1); }
.tree { --line:color-mix(in srgb,var(--vp-c-text-2) 48%,var(--vp-c-bg)); --arm:13px;
  border-radius:14px; border:1px solid var(--aiur-line); padding:16px 10px;
  background:radial-gradient(var(--aiur-line) .7px,transparent 1px) 0 0/15px 15px,var(--vp-c-bg-soft); }
.root { width:fit-content; max-width:min(100%,420px); text-align:center; margin:auto; font-size:13px;
  padding:10px 16px; border:1px solid color-mix(in srgb,var(--family) 58%,transparent);
  border-radius:12px; background:color-mix(in srgb,var(--family) 7%,var(--vp-c-bg)); }
.root b { justify-content:center; gap:7px; font-size:16px; color:var(--family); margin-bottom:3px; }
.branches { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); position:relative; padding-top:var(--arm); }
[data-view=build] .branches { grid-template-columns:repeat(2,minmax(0,1fr)); }
.branches::before,.branch::before,.branch::after { content:''; position:absolute; height:var(--arm); top:0; left:50%;
  border-left:1.5px solid var(--line); }
.branch { padding:var(--arm) 6px 0; position:relative; display:flex; flex-direction:column; gap:5px; }
.branch::before { left:0; right:0; border:0; border-top:1.5px solid var(--line); }
.branch:first-child::before { left:50%; }
.branch:last-child::before { right:50%; }
.branch>strong { font-size:13px; text-align:center; margin-bottom:2px; }
.branch a { display:grid; align-items:center; gap:1px 8px; grid-template-columns:auto minmax(0,1fr);
  border:1px solid var(--aiur-line); background:var(--vp-c-bg); color:var(--vp-c-text-1); padding:7px 9px;
  border-radius:10px; font-size:14px; line-height:1.3; text-decoration:none; min-height:42px; overflow-wrap:anywhere; }
.branch b { font-weight:590; }
.icon { color:var(--family); justify-content:center; width:30px; height:30px; border-radius:8px;
  background:color-mix(in srgb,var(--family) 11%,transparent); }
[data-view=runtime] .icon { grid-row:1 / 3; }
.branch small,.empty { font-size:12.5px; color:var(--vp-c-text-2); }
.empty { text-align:center; padding:9px; }
.branch a:hover { border-color:var(--family); color:var(--family); }
.more,.modes button:hover { color:var(--vp-c-brand-1); }
.guide-relations :is(a,button):focus-visible { outline:2px solid var(--vp-c-brand-1); outline-offset:2px; }
@container (max-width:660px) {
  .branches { display:flex; flex-direction:column; padding:0; }
  .branches::before,.branch::after { display:none; }
  .root { margin:0; width:100%; max-width:100%; text-align:left; padding:10px; }
  .root b { justify-content:flex-start; }
  .branch { padding:14px 0 0 23px; }
  .branch::before,.branch:first-child::before,.branch:last-child::before { border-top:0; border-left:1.5px solid var(--line);
    border-bottom:1.5px solid var(--line); left:9px; width:9px; height:23px; }
  .branch:not(:last-child)::after { display:block; height:100%; left:9px; }
  .branch>strong,.empty { text-align:left; }
  .branch a { padding:6px 8px; }
}
@container (min-width:385px) and (max-width:660px) {
  [data-view=runtime] .branch a { grid-template-columns:auto minmax(0,1fr) minmax(0,1.2fr); }
  [data-view=runtime] .icon { grid-row:auto; }
  .branch small { text-align:right; }
}
@container (max-width:345px) {
  .modes button { font-size:12px; padding-inline:7px; }
}
</style>
