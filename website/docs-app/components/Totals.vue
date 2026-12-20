<script setup lang="ts">
import { data } from './directory.data'
const labels = { current: 'Today', ready: 'V1 readiness', effort: 'Remaining', full: 'Full rewrite',
  confidence: 'Confidence', approach: 'Approach' }
</script>

<template>
  <table>
    <thead><tr><th>Scope</th><th>Components</th></tr></thead>
    <tbody>
      <tr v-for="(counts, key) in data.totals" :key="key">
        <th scope="row">{{ labels[key] }}</th>
        <td><span v-for="(n, label) in counts" :key="label">{{ label }} <b>{{ n }}</b></span></td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
td span { display:inline-block; margin-inline-end:1em; }
</style>
