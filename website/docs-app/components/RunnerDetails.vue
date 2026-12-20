<script setup lang="ts">
import { withBase } from 'vitepress'
import type { Row } from '../scripts/audit'
import { data } from './runner-details.data'

defineProps<{ row: Row, expanded?: boolean }>()
const { capabilities, guides, cli, symbol, issue } = data
const overview = capabilities.map(c => c.name).join(', ')
</script>

<template>
  <details class="runner-detail" data-section="capabilities" :open="expanded">
    <summary>Capabilities<small aria-hidden="true">{{ overview }}</small></summary>
    <dl>
      <template v-for="cap in capabilities" :key="cap.name">
        <dt>{{ cap.name }}</dt>
        <dd>{{ cap.description }}</dd>
      </template>
    </dl>
  </details>
  <details class="runner-detail" data-section="skills" :open="expanded">
    <summary>Skills<small aria-hidden="true">{{ row.skill }}</small></summary>
    <p>Ask your agent to use <code>{{ row.skill }}</code> to start or recover a run.</p>
    <ul>
      <li v-for="guide in guides" :key="guide.slug">
        <a :href="withBase('/components/' + guide.slug + '#proposed-skill')"><code>{{ guide.skill }}</code></a>
        when {{ guide.cue }}.
      </li>
    </ul>
  </details>
  <details class="runner-detail" data-section="interfaces" :open="expanded">
    <summary>Interfaces<small aria-hidden="true">Proposed CLI and Node example</small></summary>
    <dl class="interfaces">
      <dt>Proposed CLI</dt>
      <dd><code>{{ cli }}</code></dd>
      <dd>Give a worker a prompt and workspace from the terminal.</dd>
      <dt><a :href="'https://github.com/aiur-team/aiur/issues/' + issue">Node example</a></dt>
      <dd><code>{{ symbol }}</code></dd>
      <dd>Recover a simulated run by key from a second process.</dd>
    </dl>
  </details>
</template>

<style scoped>
.runner-detail { container:runner / inline-size; font-size:14px; line-height:1.45; overflow-wrap:anywhere; }
summary { cursor:pointer; font-weight:600; }
small { color:var(--vp-c-text-2); font-weight:400; font-size:13px; margin-left:14px; }
details[open] small { display:none; }
dl,p,ul { margin:8px 0 3px; }
dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 14px; }
dt { font-weight:550; }
dd { margin:0; }
.interfaces { grid-template-columns:max-content max-content minmax(0,1fr); }
ul { padding-left:19px; list-style:disc; }
li+li { margin-top:4px; }
code { white-space:normal; overflow-wrap:anywhere; }
a code { color:inherit; }
@container runner (max-width:535px) {
  [data-section=capabilities] small { display:none; }
  .interfaces { grid-template-columns:max-content minmax(0,1fr); row-gap:3px; }
  .interfaces dd:nth-of-type(even) { grid-column:1/-1; }
  .interfaces dd+dd { margin-bottom:5px; }
}
@container runner (max-width:365px) {
  small { display:none; }
  dl,.interfaces { display:block; }
  dt:not(:first-child) { margin-top:8px; }
}
</style>
