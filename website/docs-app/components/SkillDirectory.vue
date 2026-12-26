<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { data as skills } from './skills.data'
import { data } from './directory.data'
import GuideHeading from './GuideHeading.vue'
import { useReadingMode } from './reading-mode'
import { glyph } from '../../src/home/glyphs.js'

const { agent } = useReadingMode()
const { entries } = skills
const category = ref('')
const search = ref('')
const terms = computed(() => search.value.toLowerCase().trim().split(/\s+/))
const labels = { Outline:'Plan', Procedure:'Procedure', Guide:'Guide', File:'Draft SKILL.md' }
const categories = data.families.map(({id,title}) => ({
  id, title, count: entries.filter(s => s.area === id).length
}))
const areas = [{ id: 'root', title: 'Start here' }, ...categories]
const text = new Map(entries.map(s => [s.id, [s.family, s.name, s.command, s.task, s.rule?.name,
  ...s.sources.map(c => c.name)].join(' ').toLowerCase()]))
const results = computed(() => entries.filter(s => (!category.value || s.area === category.value)
  && terms.value.every(word => text.get(s.id)!.includes(word))))
const sections = computed(() => areas.map(area => {
  const rows = results.value.filter(s => s.area === area.id)
  const families = new Map<string, typeof rows>()
  for (const row of rows) {
    if (!families.has(row.family)) families.set(row.family, [])
    families.get(row.family)!.push(row)
  }
  return { ...area, count: rows.length, families: Array.from(families) }
}).filter(area => area.count))
const counts = Object.keys(labels).map(status => entries.filter(s => s.status === status).length)
const familyCount = new Set(entries.map(s => s.family)).size

function filter(id: string, query = search.value, replace = false, hash = '') {
  const url = new URL(location.href)
  category.value = id
  search.value = query
  url.hash = hash
  if (id) url.searchParams.set('category',id)
  else url.searchParams.delete('category')
  if (query) url.searchParams.set('q',query)
  else url.searchParams.delete('q')
  if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](history.state, '', url)
}

async function readLocation() {
  const url = new URL(location.href)
  const area = url.searchParams.get('category')
  category.value = categories.find(c => c.id === area || c.title === area)?.id ?? ''
  search.value = url.searchParams.get('q') ?? ''
  // Keep bookmarks to the original Component Tests procedure working.
  const id = url.hash === '#aiur-component-test-formal' ? 'aiur-verify' : url.hash.slice(1)
  if (!entries.some(s => s.id === id)) return
  // A bookmark or conditional link can leave the selected branch.
  if (!results.value.some(s => s.id === id)) filter('', '', true, id)
  await nextTick()
  const item = document.getElementById(id)
  if (!item) return
  item.querySelector('details')!.open = true
  item.querySelector('summary')!.focus({preventScroll:true})
  item.scrollIntoView({block:'start'})
}
function branch(event: MouseEvent, id: string) {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  const url = new URL(location.href)
  url.hash = id
  if (url.href !== location.href) history.pushState(history.state, '', url)
  readLocation()
}
const events = ['hashchange','popstate']
onMounted(() => {
  readLocation()
  events.forEach(name => window.addEventListener(name, readLocation))
})
onUnmounted(() => events.forEach(name => window.removeEventListener(name, readLocation)))
</script>

<template>
  <main class="guide-page skill-tree vp-raw">
    <GuideHeading id="all-skills" title="All skills">
      <p>Choose a task, then follow a link for any missing guidance.</p>
      <div class="totals">V1 preview
        <span>{{ familyCount }} families</span><span>{{ counts[0] }} plans</span>
        <span>{{ counts[1] }} procedures</span><span>{{ counts[2] }} guides</span><span>{{ counts[3] }} drafts</span>
      </div>
    </GuideHeading>
    <label class="finder">
      <span aria-hidden="true" v-html="glyph('magnifying-glass',18)" />
      <input type="search" aria-label="Find a skill" placeholder="Find a skill, task or source"
        autocomplete="off" spellcheck="false" :value="search"
        @input="filter(category, ($event.target as HTMLInputElement).value, true)" />
    </label>
    <nav aria-label="Filter skills by category">
      <button type="button" :aria-pressed="!category" @click="filter('')">All <span>{{ entries.length }}</span></button>
      <button v-for="c in categories" :key="c.id" type="button" :data-family="c.id"
        :aria-pressed="category === c.id" @click="filter(category === c.id ? '' : c.id)">
        {{ c.title }} <span>{{ c.count }}</span>
      </button>
    </nav>
    <div class="matches" role="status">
      {{ results.length }} {{ results.length === 1 ? 'action' : 'actions' }}
      <button v-if="category || search" type="button" @click="filter('','')">Clear filters</button>
      <span v-else>Expand for related skills or open the source on GitHub.</span>
    </div>
    <div v-if="!results.length" class="empty">Try another name or remove a filter.</div>
    <div class="branches">
      <section v-for="section in sections" :key="section.id" :data-family="section.id">
        <h2 :id="'area-'+section.id">{{ section.title }}<small v-if="section.id !== 'root'">{{ section.count }}</small></h2>
        <article v-for="[family, rows] in section.families" :key="family" :aria-label="family">
          <h3 v-if="rows[0].name !== family">{{ family }}</h3>
          <div v-for="s in rows" :key="s.id" :id="s.id" class="skill-row" :data-kind="s.status" :class="{ child:s.name !== family }">
            <details>
              <summary :aria-label="s.name+' — '+s.task">
                <span class="cue" aria-hidden="true" v-html="glyph('chevron-right',15)" />
                <code>{{ s.name.startsWith(family+' ') ? s.action : s.name }}</code>
                <span class="task">{{ s.task }}</span>
              </summary>
              <div class="detail">
                <p v-if="s.status === 'File'">User invocation required. This draft is not installed by Aiur.</p>
                <p v-if="s.name === '/aiur donate'"><a href="/docs/donate" target="_self">Start with the Donate prompt</a>.
                  Choose your schedule and limits at setup. Your agent rechecks them before work.</p>
                <p v-if="s.name === '/aiur updates'">An unchanged check uses no model tokens. Your existing updater handles routine upgrades.</p>
                <p v-if="s.rule" class="rule">
                  <a :href="s.rule.href">Shared rule</a> {{ s.rule.text }}
                </p>
                <template v-if="s.next.length">
                  <h4>Follow only if needed</h4>
                  <ul class="children">
                    <li v-for="link in s.next" :key="link.id+link.cue">
                      <a :href="'#'+link.id" @click="branch($event, link.id)">
                        {{ link.cue }} <code>{{ link.name }}</code>
                      </a>
                    </li>
                  </ul>
                </template>
                <template v-if="s.sources.length">
                  <h4>References</h4>
                  <div class="references">
                    <a v-for="c in s.sources" :key="c.url" :href="c.url">
                      <span>{{ c.repo }}/<b>{{ c.name }}</b></span>
                      <span v-if="agent && c.use">{{ c.use }}</span>
                    </a>
                  </div>
                </template>
                <h4><a :href="skills.names">Proposed plugin names</a></h4>
                <dl>
                  <div><dt>Claude Code</dt><dd><code>/{{ s.command }}</code></dd></div>
                  <div><dt>Codex</dt><dd><code>${{ s.command }}</code></dd></div>
                  <div v-if="s.action"><dt>Action</dt><dd><code>{{ s.action }}</code></dd></div>
                </dl>
                <div class="foot">
                  <code>{{ s.name }}</code>
                  <a :href="'#'+s.id" @click="branch($event, s.id)">Permalink</a>
                </div>
              </div>
            </details>
            <a class="source" :href="s.source" :aria-label="labels[s.status]+' for '+s.name+' on GitHub'">
              {{ labels[s.status] }} <span aria-hidden="true">↗</span>
            </a>
          </div>
        </article>
      </section>
    </div>
  </main>
</template>
<style scoped src="./skills.css"></style>
