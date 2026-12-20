<script setup lang="ts">
defineProps<{ level: number }>()
const labels = ['Skill only','Skill-led','Shared','Code-led','Code']
</script>

<template>
  <div class="spectrum" :aria-label="'Determinism level ' + level + ' of 5, ' + labels[level-1]" role="img">
    <div v-for="(label,i) in labels" :key="label" :data-band="i" :class="{ chosen:level===i+1 }">
      <b>{{ i+1 }}</b>{{ label }}
    </div>
  </div>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
.spectrum {display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); margin: 20px 0; gap:4px;}
.spectrum div { display:grid; grid-template-rows:auto 1fr; justify-items:center; align-items:center; text-align:center;
  font:500 clamp(11px,1.1vw,14px)/1.4 var(--vp-font-family-base); gap:6px; padding:12px 2px; color:var(--vp-c-text-2);
  background:var(--vp-c-bg-soft); border-radius:8px; }
.spectrum b { font:600 13px/1 var(--vp-font-family-mono); }
.spectrum .chosen { color:var(--vp-c-bg); background-color:var(--tone); font-weight:700; }
</style>
