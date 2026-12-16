<script setup lang="ts">
import { ref } from 'vue'
import { checked, factories, source } from '../../src/home/factories.js'
import { groups } from '../../src/home/compare.js'

const peer = ref('')
</script>

<template>
  <div class="peers">
    <label>Compare Aiur with
      <select v-model="peer">
        <option value="">All three</option>
        <option v-for="f in factories.slice(1)" :key="f.id" :value="f.id">{{ f.name }}</option>
      </select>
    </label>
    <div tabindex="0" role="region" aria-label="Factory features">
      <table>
        <caption>Source comparison · {{ checked }}</caption>
        <thead>
          <tr>
            <th scope="col">Feature</th>
            <template v-for="f of factories" :key="f.id">
              <th v-if="!peer || f.id === 'aiur' || f.id === peer" scope="col">{{ f.name }}</th>
            </template>
          </tr>
        </thead>
        <tbody v-for="[group, features] of groups" :key="group">
          <tr><th scope="rowgroup" :colspan="peer ? 3 : 5">{{ group }}</th></tr>
          <tr v-for="[label, ...cells] of features" :key="label">
            <th scope="row">{{ label }}</th>
            <template v-for="([value, path], index) of cells" :key="index">
              <td v-if="!peer || !index || factories[index].id === peer">
                <a :href="source(factories[index], path)">{{ value }}</a>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.peers select {
  appearance: auto; padding: 6px; margin-left: 8px;
  border: 1px solid var(--aiur-line); border-radius: 6px; color: inherit;
}
.peers div { overflow-x: auto; }
.peers table { font-size: 14px; display: table; }
.peers caption { text-align: left; padding: 8px 0; }
.peers td { min-width: 130px; }
.peers th, .peers td { padding: 10px; }
.peers th:first-child { position: sticky; left: 0; min-width: 96px; background: var(--vp-c-bg-soft); }
.peers select:focus-visible, .peers div:focus-visible { outline: 2px solid var(--aiur-color-focus); }
</style>
