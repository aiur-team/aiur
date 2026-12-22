<script setup lang="ts">
import { computed, ref } from 'vue'
import { data } from './cli-reference.data'

const commands = data.map(row => {
  const flagsAt = row.command.indexOf(' --')
  return {
    ...row,
    invocation: flagsAt < 0 ? row.command : row.command.slice(0, flagsAt),
    flags: flagsAt < 0 ? '' : row.command.slice(flagsAt + 1)
  }
})
const query = ref('')
const rows = computed(() => {
  const filter = query.value.trim().toLowerCase()
  return commands.filter(row => [row.command, row.purpose, row.effect].some(value => value.toLowerCase().includes(filter)))
})
</script>

<template>
  <section id="cli-reference" data-example="cli" aria-labelledby="cli-title">
    <header>
      <h2 id="cli-title">Command reference</h2>
      <span role="status">{{ rows.length ? rows.length + ' of ' + data.length : 'No matching commands' }}</span>
      <input v-model="query" type="search" aria-label="Filter CLI commands" placeholder="Search commands or flags"
             @keydown.esc.stop="query = ''" />
    </header>
    <p>Planned V1 commands. A dash marks unspecified flags.</p>
    <p v-show="!query || rows.some(r => r.flags.includes('--json'))"><code>--json</code> returns structured output. <code>--stdin</code> reads a saved build order.</p>
    <p v-show="!query || rows.some(r => r.invocation.startsWith('aiur donate'))"><code>aiur donate</code> is a future integration. Changes need an enrollment ID.
      <a href="/docs/donate">Current helper</a></p>
    <table v-if="rows.length" aria-label="Planned Aiur CLI commands">
      <thead>
        <tr><th scope="col">Command</th><th scope="col">Flags</th><th scope="col">Description</th></tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.command">
          <th scope="row"><code>{{ row.invocation }}</code></th>
          <td class="flags"><code v-if="row.flags">{{ row.flags }}</code><span v-else>—</span></td>
          <td>{{ row.purpose }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
#cli-reference{border-top:var(--hairline);margin-block:16px 20px;padding-top:14px;font-size:.88rem}
header{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;margin-bottom:10px}
h2{margin:0;padding:0;border:0;font-size:1.04rem;line-height:1.35;letter-spacing:normal}
header span{color:var(--quiet);font-size:.82rem;font-variant-numeric:tabular-nums}
input{
  margin-left:auto;width:min(100%,16rem);padding:8px 12px;border-radius:9px;
  color:inherit;background:var(--vp-c-bg);border:var(--hairline);font:inherit
}
input::placeholder{color:var(--quiet)}
input:focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
#cli-reference p{color:var(--quiet);margin:5px 0}
#cli-reference code{display:inline;padding:0;background:none;color:var(--vp-c-text-1);white-space:normal}
table{border-collapse:collapse;width:100%;table-layout:fixed;margin-top:12px;text-align:left;line-height:1.4}
th,td{text-align:left;vertical-align:baseline;padding:8px 9px;border-bottom:var(--hairline);overflow-wrap:anywhere}
thead th{background:var(--shade);font-weight:590;font-size:.8rem}
thead th:first-child{width:35%}
thead th:nth-child(2){width:22%}
tbody th{font-weight:500}
.flags{color:var(--quiet);font-size:.82rem}
#cli-reference .flags code,#cli-reference p a{color:var(--aiur-color-accent-ink)}
#cli-reference p code{white-space:nowrap}
#cli-reference p a{text-decoration:underline;text-underline-offset:3px}
tbody th code{font-size:.85rem}
td:last-child{color:var(--quiet)}
tbody tr:hover{background:var(--shade)}
@container (width < 37rem){
  input{width:100%;font-size:1rem}
  header span{margin-left:auto}
  table,tbody{display:block}
  thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  tbody tr{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;border-top:var(--hairline);padding:9px 0}
  th,td{padding:0;border:0}
  .flags:has(span){display:none}
  .flags:has(code)::before{content:"Flags ";margin-right:3px}
}
</style>
