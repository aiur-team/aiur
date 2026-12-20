<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import type { Row } from '../scripts/audit'
import { glyph } from '../../src/home/glyphs.js'
import Graph from './Graph.vue'
import { providerTerms } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'

const props = defineProps<{ view: 'cards' | 'matrix' | 'graph' }>()
const views = { cards: 'All components', matrix: 'Implementation matrix', graph: 'Dependency graph' }
const { rows, totals, categories, areas } = data
const tabs = { cards: '/components/', matrix: '/components/matrix', graph: '/components/graph' }
const fields = {
  category: categories, area: areas, method: [...new Set(rows.map(r => r.method))],
  dependencies: [...new Set(rows.flatMap(r => r.dependencies))].sort(),
  current: Object.keys(totals.current), ready: Object.keys(totals.ready),
  effort: Object.keys(totals.effort), confidence: Object.keys(totals.confidence),
  approach: Object.keys(totals.approach), balance: [...new Set(rows.map(r => r.balance))]
}
const labels = { category: 'Category', area: 'Focus area', method: 'Research method', dependencies: 'Test input', current: 'Today', ready: 'V1 readiness', effort: 'Effort',
  confidence: 'Confidence', approach: 'Approach', balance: 'Judgment' }
const columns = { name: 'Component', current: 'Today', ready: 'V1', effort: 'Effort', full: 'Full',
  confidence: 'Confidence', approach: 'Approach', dependencies: 'Test inputs' }
type Field = keyof typeof fields
type Column = keyof typeof columns
const filters = reactive(Object.fromEntries(Object.keys(fields).map(k => [k, ''])) as Record<Field, string>)
const query = ref('')
const showFilters = ref(false)
const filterCount = computed(() => keys.filter(k => filters[k]).length)
const sort = ref<Column>('name')
const reverse = ref(false)
const keys = Object.keys(fields) as Field[]
const rowUrl = (row: Row) => withBase('/components/' + row.slug)
const first = rows.find(r => r.reviewRank === 1)!
const byID = new Map(rows.map(row => [row.id, row]))
const count = (rows: Row[], category: string) => rows.filter(row => row.category === category)
const active = computed(() => query.value || keys.some(k => filters[k]))
const matched = computed(() => {
  const words = query.value.toLowerCase().trim().split(/\s+/)
  const matches = rows.filter(row => {
    if (!keys.every(k => !filters[k] || (k === 'dependencies'
      ? row.dependencies.includes(filters[k]) : row[k] === filters[k]))) return false
    const text = [row.id, row.slug, row.name, row.category, row.area, row.goal, row.value, row.skill, row.approach,
      row.availability, row.method, providerTerms[row.id], ...row.members, ...row.aliases].join(' ').toLowerCase()
    return words.every(w => text.includes(w))
  })
  // An exact title such as "Build UI" otherwise finds "ui" inside every mention of "build".
  const phrase = words.join(' ')
  const exact = matches.filter(r => [r.name, r.skill, ...r.aliases].some(label => label.toLowerCase() === phrase))
  return exact.length ? exact : matches
})
const groups = computed(() => categories.map(name => ({ name, entries: count(matched.value, name) }))
  .filter(group => group.entries.length))
function compare(a: Row, b: Row) {
  const key = sort.value
  if (key === 'dependencies') return a.dependencies.length - b.dependencies.length
  if (key === 'approach' || key === 'name') return a[key].localeCompare(b[key], 'en')
  const options = fields[key === 'full' ? 'effort' : key]
  return options.indexOf(a[key]) - options.indexOf(b[key])
}
const sorted = computed(() => [...matched.value].sort((a, b) =>
  (reverse.value ? -1 : 1) * (compare(a, b) || a.id.localeCompare(b.id))))
function order(key: Column) {
  reverse.value = sort.value === key && !reverse.value
  sort.value = key
}
function reset() {
  query.value = ''
  keys.forEach(key => { filters[key] = '' })
  sort.value = 'name'
  reverse.value = false
}
const params = computed(() => {
  const q = new URLSearchParams()
  if (query.value) q.set('q', query.value)
  for (const key of keys) if (filters[key]) q.set(key, filters[key])
  if (sort.value !== 'name') q.set('sort', sort.value)
  if (reverse.value) q.set('reverse', '1')
  return q.size ? '?' + q : ''
})
onMounted(() => {
  if (props.view === 'graph') return
  const p = new URLSearchParams(location.search)
  query.value = p.get('q') || ''
  for (const k of keys) if (fields[k].includes(p.get(k) || '')) filters[k] = p.get(k)!
  // The original category deep links identified the narrower research areas.
  const old = p.get('category') || ''
  if (areas.includes(old)) filters.area = old
  const family = rows.find(r => r.family === old)
  if (family) filters.category = family.category
  showFilters.value = filterCount.value > 0
  const key = p.get('sort') as Column
  if (Object.hasOwn(columns, key)) sort.value = key
  reverse.value = p.get('reverse') === '1'
  watch(params, value => history.replaceState(history.state, '', location.pathname + value + location.hash))
})
</script>

<template>
<main class="atlas">
  <div class="atlas-intro">
    <div class="kicker"><a :href="withBase('/')">Aiur docs</a> / V1 design review</div>
    <h1>{{ views[view] }}</h1>
    <p>{{ rows.length }} proposals in {{ categories.length }} categories. Compare current behavior with standalone V1 readiness.</p>
    <a :href="rowUrl(first)">Review in build order →</a>
  </div>
  <nav aria-label="Component views" class="view-tabs">
    <a v-for="(title, key) of views" :key="key" :aria-label="title" :aria-current="view === key ? 'page' : undefined"
      :href="withBase(tabs[key]) + (key === 'graph' ? '' : params)"><span class="wide">{{ title }}</span><span class="narrow">{{ { cards: 'All', matrix: 'Matrix', graph: 'Graph' }[key] }}</span></a>
  </nav>
  <Graph v-if="view === 'graph'" />
  <template v-else>
    <section v-if="view === 'matrix'" class="metrics" aria-label="Whole inventory">
      <div v-for="key in (['current','ready','effort'] as const)" :key="key">
        <strong>{{ labels[key] }}</strong>
        <div class="meter" aria-hidden="true">
          <i v-for="(n, state) in totals[key]" :key="state" :data-state="state" :style="{ width: n / rows.length * 100 + '%' }"></i>
        </div>
        <div class="legend">
          <button v-for="(n, state) in totals[key]" :key="state" :aria-pressed="filters[key] === state"
            @click="filters[key] = filters[key] === state ? '' : String(state)">{{ state }} <b>{{ n }}</b></button>
        </div>
      </div>
    </section>
    <div role="search" aria-label="Component directory">
      <div class="search-row">
      <label class="atlas-query"><span v-html="glyph('magnifying-glass', 20)"></span>
        <input v-model="query" type="search" placeholder="Search components, IDs, skills…" aria-label="Search components" />
      </label>
        <button type="button" :aria-expanded="showFilters" aria-controls="library-filters" @click="showFilters = !showFilters">
          Filters{{ filterCount ? ' (' + filterCount + ')' : '' }} {{ showFilters ? '−' : '+' }}
        </button>
      </div>
      <div v-show="showFilters" class="atlas-filter" id="library-filters">
      <label v-for="(options, key) of fields" :key="key">
        <span>{{ labels[key] }}</span>
        <select v-model="filters[key]" :aria-label="labels[key]">
          <option value="">All</option>
          <option v-for="value of options" :key="value" :value="value">
            {{ key === 'dependencies' ? byID.get(value)?.name + ' (' + value + ')' : value }}
          </option>
        </select>
      </label>
      </div>
    </div>
    <div class="results">
      <span role="status">{{ matched.length }} of {{ rows.length }} components</span>
      <button v-if="active" @click="reset">Clear filters</button>
      <a :href="withBase('/v1/roadmap#estimates')">How to read the estimates</a>
    </div>
    <p v-if="!matched.length">No matches. Try a capability such as “provider-adapters” or clear the filters.</p>
    <template v-else-if="view === 'cards'">
      <section v-for="group in groups" :key="group.name" class="family">
        <span v-for="area in areas.filter(a => group.entries.some(r => r.area === a))"
          :key="area" :id="'category-' + (areas.indexOf(area) + 1)" aria-hidden="true" />
        <h2 :id="'family-' + group.entries[0].family">
          <a :href="'#family-' + group.entries[0].family">{{ group.name }}</a>
          <small>{{ group.entries.length }}</small>
        </h2>
        <div class="card-grid">
          <a v-for="r in group.entries" :key="r.id" class="atlas-card" :href="rowUrl(r)">
            <div class="card-mark"><span v-html="glyph(r.icon, 26)"></span>{{ r.id }}</div>
            <h3>{{ r.name }}</h3>
            <p>{{ r.value }}</p>
            <div class="audit-strip">
              <span class="audit-tag" :data-state="r.current">Today <b>{{ r.current }}</b></span>
              <span class="audit-tag" :data-state="r.ready">V1 <b>{{ r.ready }}</b></span>
              <span class="audit-tag">Effort <b>{{ r.effort }}</b></span>
            </div>
          </a>
        </div>
      </section>
    </template>
    <div v-else class="matrix-wrap" tabindex="0" role="region" aria-label="Scrollable implementation matrix">
      <table class="matrix">
        <thead><tr>
          <th v-for="(title,key) in columns" :key="key" scope="col"
            :aria-sort="sort !== key ? 'none' : reverse ? 'descending' : 'ascending'">
            <button @click="order(key)">{{ title }} {{ sort === key ? (reverse ? '↓' : '↑') : '↕' }}</button>
          </th>
        </tr></thead>
        <tbody><tr v-for="r in sorted" :key="r.id">
          <th scope="row"><a :href="rowUrl(r)">{{ r.name }}</a> <small>{{ r.id }}</small></th>
          <td v-for="key of (['current','ready','effort','full','confidence','approach'] as const)" :key="key">
            <span :class="{ 'audit-tag': key === 'current' || key === 'ready' }" :data-state="r[key]">{{ r[key] }}</span>
          </td>
          <td>
            <template v-if="!r.dependencies.length">None</template>
            <a v-for="id in r.dependencies" :key="id" :href="rowUrl(byID.get(id)!)"
              :title="byID.get(id)!.name">{{ id }} </a>
          </td>
        </tr></tbody>
      </table>
    </div>
  </template>
</main>
</template>
