<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { data } from './port-checks.data'

defineProps<{ ready: boolean }>()
const github = 'https://github.com/aiur-team/aiur/'
const base = github + 'blob/' + data.revision + '/docs/research/'
const audit = base + '2026-12-27-v0-outcomes/'
const examples = base + '2026-12-15-aiur-v1-component-review/implementation/integration/history/'
const colors = ['#329879', '#7296d8', '#e49446', '#cf647b', '#878d9e']
const groups = data.statuses.map((name, i) => ({
  name, label: name === 'Replayed' ? 'Replayed locally' : name, total: data.totals[i], color: colors[i],
}))

const query = ref('')
const filter = ref('')
const page = ref(0)
const size = 4
const checks = [...data.scenarios].sort((a, b) => Number(!!b.later) - Number(!!a.later))
const found = computed(() => {
  const term = query.value.toLowerCase().trim()
  return checks.filter(row => {
    if (filter.value && filter.value !== row.result) return false
    const refs = [row.n, ...(row.later?.prs || [])].map(id => '#' + id)
    return !term || [row.id, row.title, row.name, ...refs].some(label => label.toLowerCase().includes(term))
  })
})
watch([filter, query], () => { page.value = 0 })
const start = computed(() => size * page.value)
const visible = computed(() => found.value.slice(start.value, start.value + size))
const last = computed(() => start.value + visible.value.length)

function evidenceLinks(change: string, limit: string, prs: number[]) {
  const text = change + ' ' + limit
  return text.split(/(#\d+)/).map(word => ({
    word, pr: word.startsWith('#') && prs.includes(Number(word.slice(1))) ? word.slice(1) : '',
  }))
}

function clear() {
  query.value = ''
  filter.value = ''
}
</script>

<template>
  <section class="audit vp-raw" aria-labelledby="baseline">
    <h3 id="baseline">200 V0 scenarios</h3>
    <p>Original results from December 27, 2026, with follow-up checks.</p>
    <div class="strip" aria-hidden="true">
      <span v-for="g in groups" :key="g.name" :style="{flex:g.total, background:g.color}"></span>
    </div>
    <ul aria-label="Filter original results">
      <li v-for="g in groups" :key="g.name">
        <button :disabled="!ready" :aria-pressed="filter === g.name" @click="filter = filter === g.name ? '' : g.name">
          <i :style="{background:g.color}"></i>{{ g.total }} {{ g.label }}
        </button>
      </li>
    </ul>
    <div class="controls">
      <input :disabled="!ready" type="search" v-model="query" placeholder="Workflow, component or #…" aria-label="Search V0 cases by workflow, component, ticket or PR" />
      <div class="pages">
        <span role="status">{{ found.length ? (start+1) + '–' + last + ' of ' + found.length : 'No results' }}</span>
        <button aria-label="Previous cases" :disabled="!ready || !page" @click="page--">←</button>
        <button aria-label="Next cases" :disabled="!ready || last >= found.length" @click="page++">→</button>
      </div>
    </div>
    <button v-if="!found.length" @click="clear">Clear filters</button>
    <div class="entry" v-for="item in visible" :key="item.id">
      <header>
        <h4>{{ item.title }}</h4>
        <a :href="github+'issues/'+item.n">{{ item.name }} #{{ item.n }}</a>
      </header>
      <div class="pair">
        <div>
          <b>{{ item.result }} <span aria-hidden="true">/</span> <a :href="examples+item.file+'.md#'+item.id.toLowerCase()">Case {{ item.id }}</a></b>
          <p>{{ item.original }}</p>
        </div>
        <div v-if="item.later">
          <b>Follow-up</b>
          <p><template v-for="(part, i) in evidenceLinks(item.later.change, item.later.limit, item.later.prs)" :key="i">
            <a v-if="part.pr" :href="github+'pull/'+part.pr">{{ part.word }}</a><template v-else>{{ part.word }}</template>
          </template></p>
        </div>
        <div v-else>
          <b>Scope of the original check</b>
          <p>{{ item.gap }}</p>
        </div>
      </div>
    </div>
    <nav aria-label="Port evidence">
      <a :href="audit+'README.md#what-the-checks-prove'">Original tests</a>
      <a :href="audit+'2026-12-29.md#what-changed-for-an-operator'">December 29 follow-up</a>
      <a :href="audit+'components.md'">67 component mappings</a>
    </nav>
  </section>
</template>
<style scoped>
.audit{background:var(--vp-c-bg-soft);border:1px solid var(--vp-c-divider);border-radius:14px;padding:clamp(14px,3cqi,24px);margin-top:16px;
  font-size:.91rem;line-height:1.55;container-type:inline-size}
h3{font-size:1.15rem;font-weight:650;line-height:1.25;margin:0 0 6px}
h4{font-size:1rem;font-weight:620;margin:0}
p{margin:0;color:var(--vp-c-text-2);line-height:1.55;overflow-wrap:anywhere}
.strip{display:flex;gap:2px;border-radius:10px;overflow:hidden;height:10px;margin:18px 0 12px}
ul,nav{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0}
li{margin:0}
button,input{border-radius:8px;min-height:40px;padding:4px 10px;border:1px solid var(--vp-c-divider);background:var(--vp-c-bg);
  color:var(--vp-c-text-1);font:inherit}
input{flex:1 1 200px;min-width:0;max-width:100%}
button{font-weight:550;display:inline-flex;align-items:center;gap:7px}
button:disabled{opacity:.4;cursor:default}
button:not(:disabled):hover,button[aria-pressed=true]{color:var(--vp-c-brand-1);border-color:var(--vp-c-brand-1);background:var(--vp-c-brand-soft)}
:focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
i{width:9px;height:9px;border-radius:3px}
.controls,.pages,header{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 12px}
.controls{margin:12px 0 18px}
.pages{gap:6px;margin-left:auto}
.pages span{font-variant-numeric:tabular-nums;color:var(--vp-c-text-2);margin-right:6px}
.pages button{width:40px;justify-content:center;font-size:1.08rem}
.entry,nav{border-top:1px solid var(--vp-c-divider);padding-top:16px}
.entry{padding-bottom:18px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px 28px;margin-top:10px}
b{font-size:.83rem;color:var(--vp-c-text-2);font-weight:600}
a{color:var(--vp-c-brand-1);font-weight:550}
a:hover{text-decoration:underline}
nav{gap:8px 20px}
@container (max-width:570px){
  .pair{grid-template-columns:1fr}
  ul button{font-size:.85rem;padding:4px 8px}
  .controls{gap:10px}
  header a{font-size:.87rem}
}
</style>
