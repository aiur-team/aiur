<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { glyph } from '../../src/home/glyphs.js'
import { coverage, evidence, matches, matchingRule } from '../scripts/verified'
import { data } from './directory.data'
import { guideLink, referenceLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import GuideHeading from './GuideHeading.vue'
import './verified/verified.css'

const { agent } = useReadingMode()
const { components, handoffs, revisionUrl } = coverage(data)
const all = [...components, ...handoffs]
const total = all.reduce((sum, row) => sum + row.passed, 0)
const format = (n: number) => n.toLocaleString('en-US')
const code = components.filter(row => row.codeCases > 0)
const cases = code.reduce((sum, row) => sum + row.codeCases, 0)
const onlyCode = ref(false)
const term = computed(() => query.value.toLowerCase().trim())
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
}).format(new Date(evidence.checked))
const query = ref('')
const input = ref<HTMLInputElement>()
const active = ref(new Set<string>())
const groups = computed(() => [
  { title: 'Components', label: 'Component', rows: (onlyCode.value ? code : components).filter(c => matches(c, query.value)) },
  { title: 'Handoffs', label: 'Handoff', rows: onlyCode.value ? [] : handoffs.filter(h => matches(h, query.value)) }
].filter(set => set.rows.length))
const resultCount = computed(() => groups.value.reduce((sum, set) => sum + set.rows.length, 0))

function reset() {
  query.value = ''
  input.value?.focus()
}
function toggle(slug: string) {
  const open = !active.value.has(slug)
  if (open) active.value.add(slug)
  else active.value.delete(slug)
  const url = new URL(window.location.href)
  url.hash = open ? slug : [...active.value].at(-1) ?? ''
  history.replaceState(history.state, '', url)
}
async function reveal() {
  const slug = location.hash.slice(1)
  if (!all.some(row => row.slug === slug)) return
  query.value = ''
  onlyCode.value = false
  active.value.add(slug)
  await nextTick()
  document.getElementById(slug)?.scrollIntoView({ block: 'start' })
}
onMounted(() => {
  reveal()
  window.addEventListener('hashchange', reveal)
  window.addEventListener('popstate', reveal)
})
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', reveal)
  window.removeEventListener('popstate', reveal)
})
</script>

<template>
  <main class="guide-page vp-raw verified">
    <div class="vf-mast">
      <GuideHeading id="verified" title="Verified">
        <p><strong>{{ format(total) }} model checks</strong> passed across {{ components.length }} components and {{ handoffs.length }} handoffs.<br>
          <strong>{{ format(cases) }} code cases</strong> tested functions in {{ code.length }} components against expected results.</p>
      </GuideHeading>
      <a class="vf-replay" :href="referenceLink('/v1/build-order', 'verify', agent)">
        <span aria-hidden="true" v-html="glyph('play-circle', 18)" />Replay examples
      </a>
    </div>
    <div class="vf-tools">
      <div class="vf-search" role="search">
        <span aria-hidden="true" v-html="glyph('magnifying-glass', 17)" />
        <input ref="input" v-model="query" placeholder="Find a component or rule" aria-label="Find a component or rule"
          type="search" autocomplete="off" @keydown.esc="reset">
        <button v-if="query" type="button" aria-label="Clear search" @click="reset" v-html="glyph('x-mark', 17)" />
      </div>
      <button type="button" class="vf-filter" :aria-pressed="onlyCode" @click="onlyCode = !onlyCode">
        <span aria-hidden="true" v-html="glyph(onlyCode ? 'check' : 'code-bracket', 16)" />Code comparisons
      </button>
      <div class="vf-stamp">
        <time :datetime="evidence.checked">{{ date }}</time>
        <a :href="revisionUrl" :aria-label="'Model sources at ' + evidence.revision">
          <code>{{ evidence.revision.slice(0, 8) }}</code>
          <span aria-hidden="true" v-html="glyph('arrow-top-right-on-square', 14)" />
        </a>
      </div>
    </div>
    <div role="status" class="vf-status" :class="{ 'vf-empty': !resultCount }">
      <template v-if="!resultCount">No matching rules. <button type="button" @click="onlyCode = false; reset()">Show all</button></template>
      <template v-else-if="query">{{ resultCount }} matching {{ resultCount === 1 ? 'row' : 'rows' }}</template>
    </div>
    <p v-if="resultCount" class="vf-key">Checks cover specific rules within a model’s limits. A dash means no direct code comparison in this snapshot.</p>
    <section v-for="group in groups" :key="group.title" class="vf-section">
      <h2 v-if="group.title === 'Handoffs'" id="handoffs">Between components</h2>
      <table :aria-label="group.title + ' and verified model checks'">
        <colgroup><col class="vf-name"><col><col class="vf-total"><col v-if="group.title === 'Components'" class="vf-cases"></colgroup>
        <thead>
          <tr>
            <th scope="col">{{ group.label }}</th>
            <th scope="col">Example rule</th>
            <th scope="col" class="vf-measure">Model checks</th>
            <th v-if="group.title === 'Components'" scope="col" class="vf-measure">Code cases</th>
          </tr>
        </thead>
        <tbody v-for="row in group.rows" :id="row.slug" :key="row.slug"
          :data-family="'family' in row ? row.family : undefined" :class="{ 'vf-open': active.has(row.slug) }">
          <tr class="vf-row" @click="toggle(row.slug)">
            <th scope="row">
              <button type="button" :aria-expanded="active.has(row.slug)" :aria-controls="'models-' + row.slug"
                @click.stop="toggle(row.slug)">
                <span class="vf-symbol" aria-hidden="true" v-html="glyph('icon' in row ? row.icon : 'arrows-right-left', 18)" />
                {{ row.name }}
              </button>
            </th>
            <td class="vf-rule">{{ matchingRule(row, query).rule }}</td>
            <td class="vf-count">
              <span><span v-html="glyph('check', 15)" aria-hidden="true" />{{ row.passed }}<small> model checks</small></span>
              <span v-if="group.title === 'Handoffs'" class="vf-angle" aria-hidden="true" v-html="glyph('chevron-down', 15)" />
            </td>
            <td v-if="group.title === 'Components'" class="vf-count vf-direct">
              <span v-if="row.codeCases">{{ format(row.codeCases) }}<small> code cases</small></span>
              <span v-else class="vf-none">
                <span aria-hidden="true">—<small> code cases</small></span>
                <span class="vf-sr">No code comparison in this snapshot</span>
              </span>
              <span class="vf-angle" aria-hidden="true" v-html="glyph('chevron-down', 15)" />
            </td>
          </tr>
          <tr class="vf-info" :inert="!active.has(row.slug)" :aria-hidden="!active.has(row.slug)">
            <td :colspan="group.title === 'Components' ? 4 : 3">
              <div :id="'models-' + row.slug" class="vf-drawer">
                <div>
                  <div class="vf-content">
                    <section v-for="model in row.models" :key="model.id" class="vf-model">
                      <h3>{{ model.name }} <small>{{ model.passed }} {{ model.passed === 1 ? 'check' : 'checks' }}</small></h3>
                      <div>
                        <p v-if="model.rule !== matchingRule(row, query).rule">{{ model.rule }}</p>
                        <p class="vf-scope">{{ model.scope }}</p>
                        <details class="vf-rules">
                          <summary :aria-label="model.rules.length + (model.rules.length === 1 ? ' model rule for ' : ' model rules for ') + model.name">
                            <span aria-hidden="true" v-html="glyph('chevron-right', 14)" />
                            {{ model.rules.length }} model {{ model.rules.length === 1 ? 'rule' : 'rules' }}
                          </summary>
                          <ul>
                            <li v-for="(rule, i) in model.rules" :key="i"
                              :class="{ 'vf-hit': term && rule.toLowerCase().includes(term) }">{{ rule }}</li>
                          </ul>
                        </details>
                        <p v-for="fixture in model.comparisons" :key="fixture.url" class="vf-fixture">
                          <a :href="fixture.url">{{ format(fixture.cases) }} code cases <span aria-hidden="true" v-html="glyph('arrow-top-right-on-square', 13)" /></a>
                          {{ fixture.rule }}
                        </p>
                        <div v-if="agent" class="vf-agent">
                          <code>node components/verify/tools/check.mts {{ model.id }}</code>
                          <code>SHA-256 {{ model.sha256 }}</code>
                        </div>
                      </div>
                      <a :href="model.url" :aria-label="'Read ' + model.name + ' model'">
                        Model <span aria-hidden="true" v-html="glyph('arrow-top-right-on-square', 14)" />
                      </a>
                    </section>
                    <a v-if="'family' in row" class="vf-guide" :href="guideLink(row.slug, agent, 'group')">
                      {{ row.name }} guide <span aria-hidden="true" v-html="glyph('chevron-right', 13)" />
                    </a>
                  </div>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
    <p v-if="resultCount" class="vf-note">Each model lists the rules it declares. A single check can cover several rules. Code cases exercise selected functions with test inputs.
      <span v-if="agent">Run the commands in a trusted checkout at {{ evidence.revision.slice(0, 8) }} with Node {{ evidence.node }}.</span>
    </p>
  </main>
</template>
