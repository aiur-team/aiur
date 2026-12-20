<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import { data } from './reuse.data'

const query = ref('')
const route = ref('')
const role = ref('')
const roles = new Map(data.map(r => [r.role, r.label]))
const order = ref('id')
const routes = new Map(data.map(r => [r.route, r.meaning]))
const routeNames = [...routes.keys()].sort()
const matches = computed(() => {
  const terms = query.value.trim().toLowerCase().split(/\s+/)
  const items = data.filter(r => {
    if (route.value && route.value !== r.route) return false
    if (role.value && role.value !== r.role) return false
    const text = [r.id, r.name, ...r.aliases, ...r.factory, r.primary, r.role === 'None' ? '' : r.label, ...r.tools].join(' ').toLowerCase()
    return terms.every(t => text.includes(t))
  })
  if (order.value === 'reuse') items.sort((a, b) => a.high - b.high)
  if (order.value === 'name') items.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  return items
})
</script>

<template>
  <section class="reuse" aria-label="Compare reuse options">
    <div class="controls">
      <label>Component, tool or factory
        <input type="search" placeholder="Try GitHub" v-model="query" />
      </label>
      <label>First approach
        <select v-model="route">
          <option value="">All approaches</option>
          <option v-for="key in routeNames" :key="key" :value="key">{{ key }}</option>
        </select>
      </label>
      <label>Bash scope
        <select v-model="role">
          <option value="">All components</option>
          <option v-for="[key, label] in roles" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label>Order by
        <select v-model="order">
          <option value="id">Component ID</option>
          <option value="name">Name</option>
          <option value="reuse" title="Lowest upper estimate first">Reuse days</option>
        </select>
      </label>
    </div>
    <div class="count">
      <span role="status">{{ matches.length }} of {{ data.length }} components</span>
      <button type="button" @click="query = ''; route = ''; role = ''; order = 'id'">Reset comparison</button>
    </div>
    <p v-if="route">{{ routes.get(route) }}</p>
    <p v-if="!matches.length">No match. Try a shorter name or reset the filters.</p>
    <ul v-else class="choices">
      <li v-for="r of matches" :key="r.id">
        <div>
          <span class="code"><span>{{ r.id }}</span><b>{{ r.route }}</b><span v-for="part in r.implementation" :key="part">{{ part }}</span></span>
          <a :href="withBase('/components/' + r.slug + '#reuse-options')">{{ r.name }}</a>
          <small>{{ r.tools.join(', ') }}</small>
          <small>Reference implementation in {{ r.factory[0] }}</small>
        </div>
        <div>
          <dl>
            <div><dt>Direct</dt><dd>{{ r.direct }}</dd></div>
            <div><dt>Reuse</dt><dd>{{ r.reuse }}</dd></div>
            <div><dt>Saved</dt><dd>{{ r.delta }}</dd></div>
          </dl>
          <small>{{ r.confidence }} confidence</small>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.reuse { margin: 1.5rem 0; font-size: 15px; }
.controls { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; }
label, small, dt, .code { color: var(--vp-c-text-2); font-size: 13px; }
label { min-width: 0; }
input, select {
  display: block; width: 100%; height: 42px; margin-top: .25rem; padding: 0 .6rem;
  background: var(--vp-c-bg); border: 1px solid var(--vp-c-divider); border-radius: 6px;
  font-size: 16px; appearance: auto; color: var(--vp-c-text-1);
}
:is(input, select, button, a):focus-visible { outline: 2px solid var(--aiur-color-focus); outline-offset: 3px; }
.count, .choices li { display: flex; gap: .5rem; justify-content: space-between; flex-wrap: wrap; align-items: center; }
.count { margin: 1rem 0; }
button { color: var(--vp-c-brand-1); text-decoration: underline; text-underline-offset: 4px; }
.choices { list-style: none; margin: 0; padding: 0; }
.choices li { border-top: 1px solid var(--vp-c-divider); padding: 1rem 0; margin: 0; }
.choices li > div:first-child { flex: 1 1 225px; min-width: 0; overflow-wrap: anywhere; }
.choices li > div:last-child { flex: 0 1 255px; }
.code, dd { font-family: var(--vp-font-family-mono); }
.code { display:flex; gap:2px 12px; flex-wrap:wrap; }
a, small { display: block; line-height: 1.55; }
a { font-size: 17px; font-weight: 600; }
dl { display: grid; grid-template-columns: 1fr 1fr 1.3fr; gap: .4rem; }
dl, dd { margin: 0; }
dd { font-size: 14px; white-space: nowrap; }
@media (max-width: 640px) {
  .controls { grid-template-columns: 1fr; }
}
</style>
