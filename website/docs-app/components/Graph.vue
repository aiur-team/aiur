<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'

const { rows } = data
const focus = ref('BO-01')
const item = computed(() => rows.find(r => r.id === focus.value)!)
const parents = computed(() => rows.filter(r => item.value.dependencies.includes(r.id)))
const children = computed(() => rows.filter(r => r.dependencies.includes(focus.value)))
const skill = computed(() => item.value.skill.split(' ')[0])
const related = computed(() => rows.filter(r => r.id !== focus.value && r.skill.split(' ')[0] === skill.value))
const waves = [...new Set(rows.map(row => row.wave))].sort((a, b) => a - b)
onMounted(() => {
  const id = new URLSearchParams(location.search).get('focus')
  if (id && rows.some(r => r.id === id)) focus.value = id
  watch(focus, value => history.replaceState(history.state, '', location.pathname + '?focus=' + value))
})
</script>

<template>
  <div class="graph-panel">
    <h2>Follow an integration</h2>
    <p>The {{ rows.flatMap(r => r.dependencies).length }} arrows show which results feed each integration test.
      Install only what your operation needs. <a :href="withBase('/v1/roadmap')">See the shorter pilot →</a></p>
    <label>Focus
      <select v-model="focus">
        <option v-for="r in [...rows].sort((a,b) => a.id.localeCompare(b.id))" :key="r.id" :value="r.id">{{ r.id }} · {{ r.name }}</option>
      </select>
    </label>
    <div class="flow-grid" aria-live="polite">
      <div><h3>Test inputs · {{ parents.length }}</h3>
        <p v-if="!parents.length">Start independently</p>
        <button v-for="r in parents" :key="r.id" @click="focus = r.id">{{ r.name }}</button>
      </div>
      <span aria-hidden="true">→</span>
      <div class="focus-node">
        <small>{{ item.id }} · Wave {{ item.wave }}</small>
        <a :href="withBase('/components/' + item.slug)">{{ item.name }} ↗</a>
        <p>{{ item.goal }}</p>
      </div>
      <span aria-hidden="true">→</span>
      <div><h3>Downstream tests · {{ children.length }}</h3>
        <p v-if="!children.length">End of this path</p>
        <button v-for="r in children" :key="r.id" @click="focus = r.id">{{ r.name }}</button>
      </div>
    </div>
    <section v-if="related.length" aria-label="Related skill routes">
      <h3>Other routes under <code>{{ skill }}</code></h3>
      <p>These components share a skill name. You can use their
        <a :href="withBase('/v1/architecture#sharing-skills')">guidance</a>
        without installing them together.</p>
      <button v-for="r in related" :key="r.id" @click="focus = r.id">
        {{ r.name }} · <code>{{ r.skill.slice(skill.length + 1) }}</code>
      </button>
    </section>
    <h2>Original integration waves</h2>
    <p>Independent branches can run in parallel. The last wave tests the combined system. Start consumer tests with the first operation.</p>
    <section v-for="wave in waves" :key="wave">
      <h3>Wave {{ wave }}</h3>
      <button v-for="r in rows.filter(r => r.wave === wave)" :key="r.id" :aria-pressed="focus === r.id"
        @click="focus = r.id">{{ r.name }}</button>
    </section>
  </div>
</template>
