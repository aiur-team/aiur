<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { currentId } from '../../src/home/trials.js'
import { data } from './directory.data'
import { useReadingMode } from './reading-mode'

const { rows } = data
const { agent } = useReadingMode()
const names = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'en'))
const focus = ref(rows.find(r => r.reviewRank === 1)!.slug)
const item = computed(() => rows.find(r => r.slug === focus.value)!)
const parents = computed(() => names.filter(r => item.value.dependencies.includes(r.id)))
const children = computed(() => names.filter(r => r.dependencies.includes(item.value.id)))
const skill = computed(() => item.value.skill.split(' ')[0])
const related = computed(() => names.filter(r => r.slug !== focus.value && r.skill.split(' ')[0] === skill.value))
const waves = [...new Set(rows.map(row => row.wave))].sort((a, b) => a - b)
onMounted(() => {
  const initial = new URLSearchParams(location.search).get('focus')
  const canonical = currentId(initial === 'BO-79' ? 'login-profiles' : initial)
  const match = rows.find(r => r.slug === canonical || r.id === canonical)
  if (match) {
    focus.value = match.slug
    if (canonical !== initial) {
      const url = new URL(location.href)
      url.searchParams.set('focus', match.slug)
      history.replaceState(history.state, '', url)
    }
  }
  watch(focus, value => {
    const url = new URL(location.href)
    url.searchParams.set('focus', value)
    history.replaceState(history.state, '', url)
  })
})
</script>

<template>
  <div class="graph-panel">
    <h2>Explore connections</h2>
    <p>Choose a component to see which other tools it works with. The arrows show how their results
      fit together in a combined check. A single task may need fewer tools.</p>
    <label>Focus
      <select v-model="focus">
        <option v-for="r in names" :key="r.id" :value="r.slug">{{ r.name }}</option>
      </select>
    </label>
    <div class="flow-grid" aria-live="polite">
      <div><h3>Inputs from ({{ parents.length }})</h3>
        <p v-if="!parents.length">No other Aiur input listed</p>
        <button v-for="r in parents" :key="r.id" @click="focus = r.slug">{{ r.name }}</button>
      </div>
      <span aria-hidden="true">→</span>
      <div class="focus-node">
        <small>{{ item.category }}</small>
        <a :href="withBase('/components/' + item.slug) + (agent ? '?view=agent' : '')">{{ item.name }} ↗</a>
        <p>{{ item.goal }}</p>
      </div>
      <span aria-hidden="true">→</span>
      <div><h3>Used by ({{ children.length }})</h3>
        <p v-if="!children.length">End of this path</p>
        <button v-for="r in children" :key="r.id" @click="focus = r.slug">{{ r.name }}</button>
      </div>
    </div>
    <section v-if="related.length" aria-label="Related skill routes">
      <h3>More tools using <code>{{ skill }}</code></h3>
      <p>These components share <a :href="withBase('/v1/architecture#sharing-skills')">skill guidance</a>.
        You can use each one separately.</p>
      <button v-for="r in related" :key="r.id" @click="focus = r.slug">
        {{ r.name }} <code v-if="r.skill !== skill">{{ r.skill.slice(skill.length + 1) }}</code>
      </button>
    </section>
    <h2>Browse by layer</h2>
    <p>Start anywhere. The first layer has no incoming arrows. Each later layer draws on results from earlier ones.</p>
    <section v-for="wave in waves" :key="wave">
      <h3>Layer {{ wave }}</h3>
      <button v-for="r in names.filter(r => r.wave === wave)" :key="r.id" :aria-pressed="focus === r.slug"
        @click="focus = r.slug">{{ r.name }}</button>
    </section>
  </div>
</template>
