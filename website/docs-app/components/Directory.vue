<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import type { Row } from '../scripts/audit'
import { glyph } from '../../src/home/glyphs.js'
import '../../src/home/spectrum.css'
import { levels } from '../../src/home/balance.js'
import Graph from './Graph.vue'
import GuideHeading from './GuideHeading.vue'
import GroupBrief from './GroupBrief.vue'
import ComponentBrief from './ComponentBrief.vue'
import type { PublicGuide } from '../scripts/usage'
import { useGuide } from './guide-navigation'
import { useReadingMode } from './reading-mode'
import { findGroup, groupFor, groupRating, guideLink } from './guide-route'
import { providerTerms } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'

const props = defineProps<{ view: 'cards' | 'matrix' | 'graph', reference?: PublicGuide, startGroup?: string }>()
const views = { cards: 'All components', matrix: 'Implementation matrix', graph: 'Dependency graph' }
const { rows, totals, categories, areas } = data
const { agent } = useReadingMode()
const tabs = { cards: '/', matrix: '/components/matrix', graph: '/components/graph' }
const byID = new Map(rows.map(row => [row.id, row]))
const bySlug = new Map(rows.map(row => [row.slug, row]))
const groups = data.groups.map(group => {
  const tools = group.members.map(slug => bySlug.get(slug)!)
  return { ...group, tools, rating: groupRating(group, tools) }
})
const skill = rows.find(row => row.level === 1)
const inputs = new Set(rows.flatMap(r => r.dependencies))
const fields = {
  category: categories, area: areas,
  dependencies: rows.filter(r => inputs.has(r.id)).sort((a, b) => a.name.localeCompare(b.name, 'en')).map(r => r.slug),
  current: Object.keys(totals.current), ready: Object.keys(totals.ready),
  effort: Object.keys(totals.effort), confidence: Object.keys(totals.confidence),
  approach: Object.keys(totals.approach), balance: levels.map(([name]) => name)
}
const labels = { category: 'Category', area: 'Focus area', dependencies: 'Uses input from', current: 'V0', ready: 'V1 readiness', effort: 'Effort',
  confidence: 'Confidence', approach: 'Approach', balance: 'Determinism' }
const columns = { name: 'Component', current: 'V0', ready: 'V1 readiness', effort: 'Effort', full: 'Full rebuild',
  confidence: 'Confidence', approach: 'Approach', dependencies: 'Inputs from' }
type Field = keyof typeof fields
type Column = keyof typeof columns
const filters = reactive(Object.fromEntries(Object.keys(fields).map(k => [k, ''])) as Record<Field, string>)
const query = ref('')
const searchInput = ref<HTMLInputElement>()
const ready = ref(false)
const guide = useGuide(props.view === 'cards', props.reference?.slug, readFilters, props.startGroup)
const reference = computed(() => guide.direct.value ? props.reference : undefined)
const expanded = computed(() => guide.group.value || null)
const primaryGroup = computed(() => !!props.startGroup && expanded.value?.slug === props.startGroup && !guide.row.value)
function enter() {
  if (props.view !== 'cards') return
  const group = findGroup(query.value)
  if (group && visible.value.some(g => g.slug === group.slug)) guide.open(group.slug,searchInput.value,'group')
  else if (matched.value.length === 1) guide.open(matched.value[0].slug,searchInput.value)
  else document.querySelector<HTMLElement>('.atlas-card')?.focus()
}
// Preserve older saved selections without listing internal planning categories.
const legacyMethod = ref('')
const showFilters = ref(false)
const filterCount = computed(() => keys.filter(k => filters[k]).length + Number(!!legacyMethod.value))
const sort = ref<Column>('name')
const reverse = ref(false)
const keys = Object.keys(fields) as Field[]
const rowUrl = (row: Row) => withBase('/components/' + row.slug) + (agent.value ? '?view=agent' : '')
const first = rows.find(r => r.reviewRank === 1)!
const count = (rows: Row[], category: string) => rows.filter(row => row.category === category)
const active = computed(() => query.value || filterCount.value)
// Groups match by their rounded average. Tool searches, tool-specific filters
// and the matrix use each tool's own rating.
const standalone = computed(() => findGroup(query.value)?.capability)
const browseGroups = computed(() => props.view === 'cards' && (!query.value.trim() || standalone.value) &&
  !legacyMethod.value && keys.every(k => k === 'category' || k === 'balance' || !filters[k]))
const visible = computed(() => groups.filter(g => (!filters.category || filters.category === g.category) &&
  (!standalone.value || standalone.value.id === g.slug) &&
  (!filters.balance || filters.balance === g.rating.label)))
const matched = computed(() => {
  if (browseGroups.value) return visible.value.flatMap(g => g.tools)
  const words = query.value.toLowerCase().trim().split(/\s+/)
  const phrase = words.join(' ')
  const matches = rows.filter(row => {
    if (legacyMethod.value && row.method !== legacyMethod.value) return false
    if (!keys.every(k => !filters[k] || (k === 'dependencies'
      ? row.dependencies.includes(bySlug.get(filters[k])!.id) : row[k] === filters[k]))) return false
    if (data.bindings[row.slug]?.cli === phrase) return true
    const text = [groupFor.get(row.slug)?.name, row.id, row.slug, row.name, row.category, row.area, row.goal, row.value, row.skill, row.approach,
      row.availability, row.method, providerTerms[row.id], ...row.members, ...row.aliases].join(' ').toLowerCase()
    return words.every(w => text.includes(w))
  })
  // An exact title such as "Build UI" otherwise finds "ui" inside every mention of "build".
  const exact = matches.filter(r => [r.name, r.skill, ...r.aliases].some(label => label.toLowerCase() === phrase))
  if (exact.length) return exact
  const group = groups.find(g => g.slug === phrase)
  return group ? matches.filter(r => group.members.includes(r.slug)) : matches
})
const sections = computed(() => {
  // An old focus area can span several categories. Keep its bookmark on the
  // first visible match, including after a search or a category change.
  const placed = new Set<string>()
  return categories.map(name => {
    const entries = count(matched.value, name)
    const bookmarks: number[] = []
    for (const { area } of entries) {
      if (placed.has(area)) continue
      placed.add(area)
      bookmarks.push(areas.indexOf(area) + 1)
    }
    return {
      name, family: data.families.find(f => f.title === name)!.id, entries, bookmarks,
      groups: visible.value.filter(g => g.category === name)
    }
  }).filter(group => browseGroups.value ? group.groups.length : group.entries.length)
})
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
  legacyMethod.value = ''
  keys.forEach(key => { filters[key] = '' })
  sort.value = 'name'
  reverse.value = false
}
const filterQuery = computed(() => {
  const q = new URLSearchParams()
  if (legacyMethod.value) q.set('method', legacyMethod.value)
  if (query.value) q.set('q', query.value)
  for (const key of keys) if (filters[key]) q.set(key, filters[key])
  if (sort.value !== 'name') q.set('sort', sort.value)
  if (reverse.value) q.set('reverse', '1')
  return q.size ? '?' + q : ''
})
const params = computed(() => filterQuery.value + (agent.value ? (filterQuery.value ? '&' : '?')+'view=agent' : ''))
let restoring = false
function readFilters(search: string) {
  restoring = true
  reset()
  const p = new URLSearchParams(search)
  const initial = p.get('q') || ''
  query.value = byID.get(initial.toUpperCase())?.name || initial
  const method = p.get('method')
  if (method && rows.some(row => row.method === method)) legacyMethod.value = method
  const input = byID.get(p.get('dependencies') || '')
  if (input) p.set('dependencies', input.slug)
  for (const k of keys) if (fields[k].includes(p.get(k) || '')) filters[k] = p.get(k)!
  // The original category links identified narrower areas.
  const old = p.get('category') || ''
  if (areas.includes(old)) filters.area = old
  const family = rows.find(r => r.family === old)
  if (family) filters.category = family.category
  showFilters.value = filterCount.value > 0
  const key = p.get('sort') as Column
  if (Object.hasOwn(columns, key)) sort.value = key
  reverse.value = p.get('reverse') === '1'
  restoring = false
}
onMounted(() => {
  if (props.view === 'graph') return
  if (props.view === 'matrix') readFilters(location.search)
  ready.value = true
  watch(filterQuery, () => {
    if (restoring) return
    if (props.view === 'matrix') history.replaceState(history.state,'',location.pathname + params.value + location.hash)
    else guide.showList(params.value)
  }, {flush:'sync'})
})
</script>

<template>
<main id="browse" class="guide-page atlas" tabindex="-1" :aria-busy="guide.loading.value || undefined" @keydown.esc="guide.close">
  <GuideHeading id="overview" class="atlas-intro" data-guide-key="directory-intro" :title="views[view]" :secondary="!!reference || primaryGroup">
    <p v-if="view === 'cards'">{{ groups.length }} components across {{ categories.length }} categories.</p>
    <p v-else-if="view === 'matrix'">Compare V0 features with each tool’s readiness for independent use in V1.</p>
    <p v-else>Follow {{ rows.reduce((sum, row) => sum + row.dependencies.length, 0) }} connections between proposed tools.</p>
    <a v-if="view === 'cards'" id="plan" class="vp-raw" :href="guideLink(first.slug,agent)" @click="guide.follow($event,first.slug)">Start with {{ first.name }} →</a>
  </GuideHeading>
  <nav v-if="view !== 'cards' || agent || showFilters" aria-label="Component views" class="view-tabs" data-guide-key="directory-tabs">
    <a v-for="(title, key) of views" :key="key" :aria-label="title" :aria-current="view === key ? 'page' : undefined"
      :href="withBase(tabs[key]) + (key === 'graph' ? (agent ? '?view=agent' : '') : params)"><span class="wide">{{ title }}</span><span class="narrow">{{ { cards: 'All', matrix: 'Matrix', graph: 'Graph' }[key] }}</span></a>
    <a v-if="agent" :href="withBase('/components.json')">JSON</a>
  </nav>
  <Graph v-if="view === 'graph'" />
  <template v-else>
    <section v-if="view === 'matrix'" class="metrics" aria-label="Totals for all components">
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
    <div role="search" aria-label="Component directory" data-guide-key="directory-search">
      <div class="search-row">
      <label class="atlas-query"><span v-html="glyph('magnifying-glass', 20)"></span>
        <input ref="searchInput" v-model="query" :disabled="!ready" @keydown.enter.prevent="enter" type="search" placeholder="Search" aria-label="Search components" />
      </label>
        <button type="button" :disabled="!ready" :aria-expanded="showFilters" aria-controls="library-filters" @click="showFilters = !showFilters">
          Filters{{ filterCount ? ' (' + filterCount + ')' : '' }} {{ showFilters ? '−' : '+' }}
        </button>
      </div>
      <div v-show="showFilters" class="atlas-filter" id="library-filters">
      <label v-for="(options, key) of fields" :key="key">
        <span>{{ labels[key] }}</span>
        <select v-model="filters[key]" :aria-label="labels[key]">
          <option value="">All</option>
          <option v-for="value of options" :key="value" :value="value">
            {{ key === 'dependencies' ? bySlug.get(value)?.name : value }}
          </option>
        </select>
      </label>
      </div>
    </div>
    <div v-if="active || view !== 'cards'" class="results" data-guide-key="directory-results">
      <span v-if="standalone && !filterCount" role="status">1 matching component</span>
      <span role="status" v-else-if="browseGroups">{{ visible.length }} of {{ groups.length }} components</span>
      <span role="status" v-else-if="matched.length === rows.length">All tools</span>
      <span role="status" v-else>{{ matched.length }} matching {{ matched.length === 1 ? 'tool' : 'tools' }}</span>
      <button v-if="active" @click="reset">Clear filters</button>
      <button v-if="legacyMethod" @click="legacyMethod = ''">Remove saved selection</button>
    </div>
    <details v-if="!browseGroups" class="atlas-help">
      <summary>What the labels mean</summary>
      <p><strong>V0</strong> covers the existing feature. <strong>V1 readiness</strong> asks whether you could use it on its own.
        Partial means some features work. Unverified means there’s too little evidence to tell.</p>
      <p><strong>Effort</strong> estimates the remaining work, from a small change (S) to a major rebuild (XL).</p>
      <p v-if="view === 'matrix'"><strong>Full rebuild</strong> estimates starting from scratch. Confidence describes the estimate.
        Inputs show which other components supply results for a combined check. Select the column to sort by count.</p>
    </details>
    <p v-if="browseGroups ? !visible.length : !matched.length">
      <template v-if="browseGroups && skill && filters.balance === skill.balance && !groups.some(g => g.rating.level === 1)">
        No group averages Skill only. <a :href="rowUrl(skill)">{{ skill.name }}</a> is a skill inside {{ groupFor.get(skill.slug)?.name }}.
      </template>
      <template v-else>No matches. Try “dashboard” or clear the filters.</template>
    </p>
    <template v-else-if="view === 'cards'">
      <span v-if="!expanded" id="component-detail" hidden></span>
      <section v-for="group in sections" :key="group.name" class="catalog-family" :data-family="group.family">
        <span v-for="id in group.bookmarks" :key="id" :id="'category-' + id" aria-hidden="true" />
        <h2 :id="'family-' + group.family" :data-guide-key="'family-' + group.family">
          <a :href="'#family-' + group.family">{{ group.name }}</a>
          <small>{{ browseGroups ? group.groups.length : group.entries.length }}</small>
        </h2>
        <div v-if="browseGroups" class="card-grid vp-raw">
          <template v-for="item in group.groups" :key="item.slug">
          <div v-if="expanded?.slug === item.slug" class="expanded-guide" :data-guide-key="item.slug"
               :id="reference ? undefined : 'component-detail'" tabindex="-1">
            <ComponentBrief v-if="reference" :guide="reference" standalone @close="guide.close" />
            <component v-else-if="guide.tool.value" :is="guide.tool.value" :key="guide.row.value ? guide.row.value.id : item.slug" embedded :as-group="!guide.row.value"
              @select="guide.open" @close="guide.close" />
            <GroupBrief v-else :group="expanded" :primary="primaryGroup" @select="guide.open" @close="guide.close" />
          </div>
          <a v-else class="atlas-card" :data-guide-key="item.slug" :href="guideLink(item.slug,agent,'group')"
             @click="guide.follow($event,item.slug,'group')"
             :aria-labelledby="'group-'+item.slug" :aria-describedby="'description-'+item.slug">
            <h3 class="group-name" :id="'group-'+item.slug">
              <span v-if="item.slug === 'aiur'" class="aiurSpectrum">
                <span aria-hidden="true" v-html="glyph(item.icon,20)" />{{ item.name }}
              </span>
              <template v-else><span aria-hidden="true" v-html="glyph(item.icon,20)" />{{ item.name }}</template>
              <small>
                <b role="img" :title="item.rating.meaning"
                   :aria-label="'Determinism '+item.rating.level+' of 5, '+item.rating.label">{{ item.rating.label }}</b>
                <template v-if="item.capability">{{ item.capability.id === 'donate' ? 'Local helper' : 'V1 proposal' }}</template>
                <template v-else>{{ item.members.length }} {{ item.members.length === 1 ? 'tool' : 'tools' }}</template>
              </small>
            </h3>
            <p :id="'description-'+item.slug">{{ item.summary }}</p>
          </a>
          </template>
        </div>
        <div v-else class="card-grid vp-raw">
          <a v-for="r in group.entries" :key="r.id" class="atlas-card" :data-entry="r.slug" :data-guide-key="'tool-'+r.slug" :href="rowUrl(r)"
             @click="guide.follow($event,r.slug)">
            <span class="card-mark" aria-hidden="true" v-html="glyph(r.icon, 19)" />
            <h3>{{ r.name }}</h3>
            <p v-if="!query">{{ r.goal }}</p>
            <div v-if="!query" class="audit-strip">
              <span class="audit-tag" :data-state="r.current">V0 <b>{{ r.current }}</b></span>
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
          <th scope="row"><a :href="rowUrl(r)">{{ r.name }}</a></th>
          <td v-for="key of (['current','ready','effort','full','confidence','approach'] as const)" :key="key">
            <span :class="{ 'audit-tag': key === 'current' || key === 'ready' }" :data-state="r[key]">{{ r[key] }}</span>
          </td>
          <td>
            <template v-if="!r.dependencies.length">None</template>
            <a v-for="id in r.dependencies" :key="id" :href="rowUrl(byID.get(id)!)">{{ byID.get(id)!.name }}</a>
          </td>
        </tr></tbody>
      </table>
    </div>
  </template>
</main>
</template>
