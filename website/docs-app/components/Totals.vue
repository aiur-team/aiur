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
        <td>{{ Object.entries(counts).map(([label, n]) => label + ' ' + n).join(' · ') }}</td>
      </tr>
    </tbody>
  </table>
</template>
