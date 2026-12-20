<script setup lang="ts">
import { data } from './runner-details.data'

const { cli, symbol, issue } = data
</script>

<template>
    <dl class="interfaces">
      <dt>Proposed CLI</dt>
      <dd><code>{{ cli }}</code></dd>
      <dd>Give a worker a prompt and workspace from the terminal.</dd>
      <dt><a :href="'https://github.com/aiur-team/aiur/issues/' + issue">Node example</a></dt>
      <dd><code>{{ symbol }}</code></dd>
      <dd>Recover a simulated run by key from a second process.</dd>
    </dl>
</template>

<style scoped>
dl { margin:10px 0; font-size:14px; line-height:1.55; overflow-wrap:anywhere; }
dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 14px; }
dt { font-weight:550; }
dd { margin:0; }
.interfaces { grid-template-columns:max-content max-content minmax(0,1fr); }
code { white-space:normal; overflow-wrap:anywhere; }
a code { color:inherit; }
@container (max-width:535px) {
  .interfaces { grid-template-columns:max-content minmax(0,1fr); row-gap:3px; }
  .interfaces dd:nth-of-type(even) { grid-column:1/-1; }
  .interfaces dd+dd { margin-bottom:5px; }
}
@container (max-width:365px) {
  dl,.interfaces { display:block; }
  dt:not(:first-child) { margin-top:8px; }
}
</style>
