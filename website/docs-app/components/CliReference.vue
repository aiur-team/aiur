<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vitepress'
import { data } from './cli-reference.data'
import { guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'

const { agent } = useReadingMode()
const commands = data.map(row => {
  const flagsAt = row.command === 'aiur --help' ? -1 : row.command.indexOf(' --')
  const filters = row.viewProposal?.flags.join(' ')
  return {
    ...row,
    filters,
    search: [row.command, row.purpose, row.effect, row.owner.name, filters, row.viewProposal?.help,
      row.viewProposal && 'proposed filters'].join(' ').toLowerCase(),
    namespace: row.command.split(' ', 2)[1],
    invocation: flagsAt < 0 ? row.command : row.command.slice(0, flagsAt),
    flags: flagsAt < 0 ? '' : row.command.slice(flagsAt + 1)
  }
})
const proposals = commands.filter(row => row.proposed).length
const query = ref('')
const filter = computed(() => query.value.trim().toLowerCase())
const rows = computed(() => {
  if (!filter.value) return commands
  const terms = filter.value.split(/\s+/)
  return commands.filter(row => terms.every(term => term === 'proposed'
    ? row.proposed || row.viewProposal
    : row.search.includes(term)))
})

// Search displays each matching command directly, without changing the reader's open namespaces.
const opened = ref(new Set<string>())
const groups = computed(() => {
  const buckets = new Map<string, typeof commands>()
  for (const row of rows.value) {
    const group = buckets.get(row.namespace)
    if (group) group.push(row)
    else buckets.set(row.namespace, [row])
  }
  return Array.from(buckets, ([name, items]) => ({
    name, items,
    grouped: items.length > 1 && !filter.value,
    expanded: opened.value.has(name),
    proposed: items.every(row => row.proposed)
  }))
})

function toggle(name: string) {
  if (opened.value.has(name)) opened.value.delete(name)
  else opened.value.add(name)
}

const panel = ref<HTMLElement>()
async function revealCommand() {
  const hash = location.hash
  const command = commands.find(row => '#' + row.anchor === hash)
  if (!command) return
  if (!rows.value.includes(command)) query.value = ''
  opened.value.add(command.namespace)
  await nextTick()
  requestAnimationFrame(() => {
    const target = document.getElementById(command.anchor)
    if (!target || !panel.value?.contains(target) || location.hash !== hash) return
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start'})
  })
}

// VitePress local search can update the same page without emitting hashchange.
const router = useRouter()
let previous: typeof router.onAfterRouteChange
async function afterRoute(href: string) {
  await previous?.(href)
  if (router.onAfterRouteChange === afterRoute) await revealCommand()
}
onMounted(() => {
  previous = router.onAfterRouteChange
  router.onAfterRouteChange = afterRoute
  window.addEventListener('hashchange', revealCommand)
  revealCommand()
})
onUnmounted(() => {
  if (router.onAfterRouteChange === afterRoute) router.onAfterRouteChange = previous
  window.removeEventListener('hashchange', revealCommand)
})
</script>

<template>
  <section ref="panel" id="cli-reference" data-example="cli" aria-labelledby="cli-title">
    <header>
      <h2 id="cli-title">Command reference</h2>
      <span role="status">
        <template v-if="!filter">{{ commands.length - proposals }} planned, {{ proposals }} proposed</template>
        <template v-else>{{ rows.length ? rows.length + ' of ' + commands.length : 'No matching commands' }}</template>
      </span>
      <input v-model="query" type="search" aria-label="Filter CLI commands" placeholder="Command, flag or component"
             @keydown.esc.stop="query = ''" />
    </header>
    <p>V1 design. Proposals await approval. A dash marks unspecified flags.</p>
    <p>Use <code>--help</code> on any command. Add <code>--json</code> for structured output.
      <code>--stdin</code> reads input where listed.</p>
    <p v-if="rows.some(r => r.namespace === 'donate')"><code>aiur donate</code> is a future integration. Changes need an enrollment ID.
      <a href="/docs/donate">Current helper</a></p>
    <table v-if="rows.length" aria-label="Planned Aiur CLI commands">
      <thead>
        <tr><th scope="col">Command</th><th scope="col">Flags</th><th scope="col">Description</th></tr>
      </thead>
      <tbody v-for="group in groups" :key="group.name" :data-namespace="group.name">
        <tr v-if="group.grouped" class="namespace-row">
          <th colspan="3" scope="rowgroup">
            <button type="button" class="namespace-toggle" :aria-label="'aiur ' + group.name"
                    :aria-describedby="'commands-in-' + group.name + (group.proposed ? ' proposal-' + group.name : '')"
                    :aria-expanded="group.expanded" :aria-controls="group.items.map(r => r.anchor).join(' ')"
                    @click="toggle(group.name)">
              <span class="namespace-label">
                <code>aiur {{ group.name }}</code>
                <small v-if="group.proposed" :id="'proposal-' + group.name" class="proposed">Proposed</small>
              </span>
              <span :id="'commands-in-' + group.name" class="namespace-count">{{ group.items.length }} commands</span>
            </button>
          </th>
        </tr>
        <tr v-for="row in group.items" :key="row.anchor" :id="row.anchor" class="command-row" tabindex="-1"
            v-show="!group.grouped || group.expanded">
          <th scope="row">
            <a :href="'#'+row.anchor"><code>{{ row.invocation }}</code></a>
            <small v-if="row.proposed" class="proposed">Proposed</small>
          </th>
          <td class="flags">
            <code v-if="row.flags" class="command-flags">{{ row.flags }}</code>
            <span v-if="!row.flags && !row.filters" class="no-flags">—</span>
            <div v-if="row.filters" class="view-proposal">
              <small class="proposal-label">Proposed filters</small>
              <code>{{ row.filters }}</code>
            </div>
          </td>
          <td>
            <span class="purpose">{{ row.purpose }}</span>
            <span v-if="row.viewProposal" class="view-help">{{ row.viewProposal.help }}</span>
            <a v-if="row.owner.slug !== 'cli'" class="command-owner" :href="guideLink(row.owner.slug,agent,'group')"
               :aria-label="row.owner.name + ' component guide'">{{ row.owner.name }}</a>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
#cli-reference{border-top:var(--hairline);margin-block:16px 20px;padding-top:14px;font-size:.88rem}
#cli-reference,.command-row{scroll-margin-top:calc(var(--vp-nav-height) + 58px)}
header{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;margin-bottom:10px}
h2{margin:0;padding:0;border:0;font-size:1.04rem;line-height:1.35;letter-spacing:normal}
header span{color:var(--quiet);font-size:.82rem;font-variant-numeric:tabular-nums}
input{
  margin-left:auto;width:min(100%,16rem);min-width:0;padding:8px 12px;border-radius:9px;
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
.namespace-row th{padding:0}
.namespace-toggle{
  display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;min-height:44px;width:100%;
  padding:7px 9px;text-align:left;cursor:pointer;color:inherit
}
.namespace-label{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
#cli-reference .namespace-toggle code{font-weight:640}
.namespace-count{color:var(--quiet);font-size:.8rem;font-variant-numeric:tabular-nums}
.namespace-toggle::after{
  content:'';width:7px;height:7px;flex:none;margin:0 5px 3px 1px;color:var(--quiet);
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)
}
.namespace-toggle[aria-expanded=true]{background:var(--shade)}
.namespace-toggle[aria-expanded=true]::after{transform:rotate(225deg);margin-block:3px 0}
.namespace-row~.command-row th{padding-left:24px}
.proposed,.proposal-label{
  display:inline-block;vertical-align:middle;border:1px solid var(--aiur-line);border-radius:6px;
  background:var(--shade);color:var(--quiet);font:550 .73rem/1.5 var(--vp-font-family-base);padding:0 5px
}
.view-proposal,.view-help{display:block}
.view-proposal .proposal-label{margin-bottom:4px}
.view-help{margin-top:4px}
.command-owner{display:inline-block;color:var(--aiur-color-accent-ink);font-size:.8rem;font-weight:570;margin-left:6px}
.command-row .proposed{margin-left:5px}
.command-row a{text-decoration-color:transparent;text-underline-offset:3px}
.command-row a:is(:hover,:focus-visible){text-decoration:underline}
.command-row:target{background:var(--shade);box-shadow:inset 3px 0 var(--vp-c-brand-1)}
#cli-reference :is(.namespace-toggle,.command-row):focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:-2px}
@media(prefers-reduced-motion:no-preference){
  .namespace-toggle::after{transition:transform .18s ease}
}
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
  tbody tr{display:grid;grid-template-columns:minmax(0,1fr);gap:3px;border-top:var(--hairline)}
  .command-row{padding:9px 7px}
  .namespace-row~.command-row{padding-left:18px}
  .namespace-row~.command-row th{padding-left:0}
  .namespace-toggle{padding-inline:7px}
  th,td{padding:0;border:0}
  .flags:has(.no-flags){display:none}
  .flags:has(.command-flags)::before{content:"Flags ";margin-right:3px}
}
@media (scripting:none),print{
  .namespace-row,#cli-reference input{display:none}
  .command-row{display:table-row!important}
  @container (width < 37rem){.command-row{display:grid!important}}
}
</style>
