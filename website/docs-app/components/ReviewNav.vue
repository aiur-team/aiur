<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import { useReadingMode } from './reading-mode'
import { guideLink } from './guide-route'

const props = defineProps<{ component: string, embedded?: boolean }>()
const emit = defineEmits<{ select: [slug: string] }>()
const { agent } = useReadingMode()
const ordered = [...data.rows].sort((a,b) => a.reviewRank - b.reviewRank)
const i = computed(() => ordered.findIndex(r => r.id === props.component))
const prev = computed(() => ordered[i.value-1])
const next = computed(() => ordered[i.value+1])
const path = (slug: string) => {
  if (!slug) return withBase('/components/')
  return props.embedded ? guideLink(slug, agent.value)
    : withBase('/components/' + slug + (agent.value ? '?view=agent' : ''))
}
function jump(event: Event) {
  emit('select', (event.target as HTMLSelectElement).value)
}
</script>

<template>
  <nav class="review-order" aria-label="Component guides">
    <a v-if="prev" :href="path(prev.slug)" @click.left.exact.prevent="emit('select',prev.slug)" :aria-label="'Previous component, '+prev.name">← <span>{{prev.name}}</span></a>
    <a v-else :href="path('')" aria-label="All components">← <span>All components</span></a>
    <label>
      <span>Guide {{i+1}} <b aria-hidden="true">⌄</b></span>
      <select aria-label="Jump to a component" :value="ordered[i]?.slug" @change="jump">
        <option v-for="r of ordered" :key="r.id" :value="r.slug">{{ r.reviewRank }}. {{r.name}}</option>
      </select>
    </label>
    <a v-if="next" :href="path(next.slug)" @click.left.exact.prevent="emit('select',next.slug)" :aria-label="'Next component, '+next.name"><span>{{next.name}}</span> →</a>
    <a v-else :href="path('')" aria-label="All components"><span>All components</span> →</a>
  </nav>
</template>

<style scoped>
.review-order {display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;font-size:14px;
  border-block:1px solid var(--aiur-line);padding:6px 0;container-type:inline-size}
.review-order a,.review-order label {display:flex;align-items:center;gap:5px;text-decoration:none;min-height:38px;
  line-height:1.3;min-width:0}
.review-order a:last-child {text-align:right;justify-self:end}
.review-order a span {overflow-wrap:anywhere}
.review-order label {position:relative;overflow:clip;background:var(--vp-c-bg-soft);border-radius:8px;
  padding:0 10px;font:550 12px/1.3 var(--vp-font-family-mono);white-space:nowrap}
/* WebKit otherwise extends the transparent hit area to its longest option. */
.review-order select {position:absolute;inset:0;min-width:0;max-width:100%;width:100%;height:100%;
  box-sizing:border-box;appearance:none;padding:0;opacity:0;cursor:pointer}
.review-order label:focus-within {outline:2px solid var(--vp-c-brand-1)}
@container (max-width:540px) {
  .review-order label {font-size:11px;padding:0 7px}
  .review-order a {font-size:20px;min-width:34px}
  .review-order a:last-child {justify-content:end}
  .review-order a span {display:none}
}
</style>
