<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import sources, { type ApiFile } from 'virtual:aiur-api'
import source from '../../v1-source.json'
import { useReadingMode } from './reading-mode'

const props = defineProps<{ owners: readonly string[] }>()
const { agent } = useReadingMode()
const expanded = ref(agent.value)
const choice = ref('')
const repository = 'https://github.com/aiur-team/aiur/blob/' + source.revision + '/'
const calls = new Set(['function', 'constant'])

const owners = computed(() => props.owners.filter(name => Object.hasOwn(sources, name)))
const count = computed(() => owners.value.reduce((sum, name) => sum + sources[name].count, 0))
const files = ref<ApiFile[]>([])
const unavailable = ref(false)

watch(() => expanded.value ? owners.value.join(',') : '', async (selection, _, onCleanup) => {
  files.value = []
  unavailable.value = false
  if (!selection) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const loaded = await Promise.all(owners.value.map(name => sources[name].load()))
    if (!current) return
    files.value = loaded.flatMap(chunk => chunk.default)
  } catch {
    if (!current) return
    unavailable.value = true
  }
  // Loading a reference can push a focused command below the viewport.
  const anchor = document.activeElement
  if (!anchor?.id || '#' + anchor.id !== location.hash) return
  const before = anchor.getBoundingClientRect().top
  if (before < 0 || before >= innerHeight) return
  await nextTick()
  if (current && document.activeElement === anchor && '#' + anchor.id === location.hash) {
    window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' })
  }
}, { immediate: true })

const entries = computed(() => {
  const rows = files.value
    .flatMap(file => file.entries.map(entry => ({
      ...entry, file: file.path.slice('components/'.length),
      url: repository + file.path + '#L' + entry.line,
    })))
  return rows.sort((a, b) => Number(calls.has(b.kind)) - Number(calls.has(a.kind)))
})
const selected = computed(() => entries.value.find(entry => entry.url === choice.value) ?? entries.value[0])
const repeated = computed(() => {
  const seen = new Set<string>(), names = new Set<string>()
  for (const { name } of entries.value) {
    if (seen.has(name)) names.add(name)
    seen.add(name)
  }
  return names
})
const panel = computed(() => 'source-' + props.owners[0])

watch(agent, value => { expanded.value = value })
</script>

<template>
  <section v-if="count" class="profile-topic source-api" data-section="source-api">
    <h2 id="source-api">
      <button type="button" :aria-expanded="expanded" :aria-controls="panel" @click="expanded = !expanded">
        Source API <small>Experimental</small>
        <span>{{ count }} {{ count === 1 ? 'export' : 'exports' }}</span>
      </button>
    </h2>
    <noscript><a :href="repository + 'docs/api.json'">View source</a></noscript>
    <div v-show="expanded" :id="panel" class="source-panel">
      <p v-if="unavailable" role="alert">
        Reference unavailable. <a :href="repository + 'docs/api.json'" target="_blank" rel="noopener noreferrer">View source</a>
      </p>
      <p v-else-if="expanded && !entries.length" role="status">Loading declarations…</p>
      <div v-if="!agent && entries.length > 1" class="pick" role="group" aria-label="Source declarations">
        <button v-for="entry in entries" :key="entry.url" type="button" :aria-pressed="entry === selected"
                @click="choice = entry.url">
          {{ entry.name }}
          <small v-if="repeated.has(entry.name)">
            {{ entry.file.split('/').at(-1) }}#L{{ entry.line }}
          </small>
        </button>
      </div>
      <div v-for="entry in entries" v-show="agent || entry === selected" :key="entry.url" class="declaration">
        <div class="source-heading">
          <strong>{{ entry.name }}</strong>
          <a :href="entry.url" target="_blank" rel="noopener noreferrer">{{ entry.file }}#L{{ entry.line }} ↗</a>
        </div>
        <p>{{ entry.summary }}</p>
        <pre><code>{{ entry.signature }}</code></pre>
        <dl v-if="entry.parameters || entry.returns || entry.throws?.length">
          <div v-for="[name, text] in entry.parameters" :key="name">
            <dt><code>{{ name }}</code></dt><dd>{{ text }}</dd>
          </div>
          <div v-if="entry.returns"><dt>Returns</dt><dd>{{ entry.returns }}</dd></div>
          <div v-for="(reason, index) in entry.throws" :key="'throws-' + index">
            <dt>Throws</dt><dd>{{ reason }}</dd>
          </div>
        </dl>
      </div>
    </div>
  </section>
</template>

<style scoped>
.source-api :is(button,a){border-radius:6px;overflow-wrap:anywhere}
.source-api :is(button,a):focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
.source-api h2 button,.source-heading{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;text-align:left;width:100%}
.source-api h2 button{align-items:center;min-height:38px;font:inherit}
.source-api h2 span,.source-api small{color:var(--quiet);font-size:.81rem;font-weight:500}
.source-api h2 span{margin-left:auto}
.source-api h2 button::after{content:"";width:7px;height:7px;margin:0 5px 2px 0;
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
.source-api h2 button[aria-expanded=true]::after{transform:rotate(225deg);margin-bottom:-3px}
.source-panel{padding:0 0 16px;font-size:.9rem;overflow-wrap:anywhere}
.pick{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.pick button{color:var(--quiet);font:.8rem/1.45 var(--vp-font-family-mono);padding:7px 10px;background:var(--shade)}
.pick button[aria-pressed=true]{background:var(--vp-c-brand-soft);box-shadow:inset 0 0 0 1px currentColor}
.source-api :is(a,button:hover),.pick button[aria-pressed=true]{color:var(--aiur-color-accent-ink)}
.source-heading{justify-content:space-between;font-size:.83rem;margin-bottom:4px}
.source-heading a{text-decoration:none}
.source-api pre{background:var(--shade);margin:8px 0 0;border-radius:8px;padding:10px 12px}
.source-api pre,.source-panel .declaration pre code{font:.83rem/1.5 var(--vp-font-family-mono);white-space:pre-wrap;overflow-wrap:anywhere}
.source-panel .declaration pre code{display:block;padding:0;background:none}
.source-api dl{display:grid;gap:4px;margin:8px 0 0}
.source-api dl div{display:flex;flex-wrap:wrap;gap:3px 12px}
.source-api dd{color:var(--quiet)}
.source-panel:has(.pick) .declaration{margin:0}
.source-panel:not(:has(.pick)) .declaration+.declaration{margin-top:20px}
@media(pointer:coarse){.pick button,.source-api h2 button{min-height:44px}}
</style>
