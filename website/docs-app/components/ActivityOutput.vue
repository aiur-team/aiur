<script setup lang="ts">
import ReviewArtifact from './ReviewArtifact.vue'
import type { Artifact } from '../scripts/journeys'

defineProps<{ matrix: Artifact }>()
</script>

<template>
  <ReviewArtifact v-if="matrix.kind==='mock' || matrix.kind==='prototype'" :item="matrix" />
  <div v-else class="step-output" :data-artifact="matrix.kind">
    <table class="step-table">
      <caption>{{ matrix.label }}<small v-if="matrix.kind==='settings'">Selected defaults</small></caption>
      <thead><tr>
        <th v-for="title of matrix.columns" :key="title" scope="col">{{ title }}</th>
      </tr></thead>
      <tbody>
        <tr v-for="row of matrix.rows" :key="row[0]">
          <th scope="row" :data-col="matrix.columns[0]">{{ row[0] }}</th>
          <td v-for="(field,i) in row.slice(1)" :key="i" :data-col="matrix.columns[i+1]">
            <span v-if="matrix.kind === 'tickets' && /^(role|complexity):/.test(field)" class="issue-tag"
                  :class="field.startsWith('role:') ? 'role' : 'complexity'">{{ field }}</span>
            <template v-else>{{ field }}</template>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="matrix.kind==='settings'" class="more-settings" aria-hidden="true">…</div>
    <small v-if="matrix.kind==='capacity'" class="estimate">Estimated after reserves. Each step checks capacity again.</small>
  </div>
</template>

<style scoped>
.step-output{
  container:notes / inline-size;margin:3px 9px 10px;padding:11px 13px 7px;
  background:var(--vp-c-bg);border:1px solid var(--divider);border-radius:8px
}
.step-output .step-table caption{font-size:.83rem;color:var(--ink);margin-bottom:5px}
.step-output .step-table tbody tr:last-child>*{border-bottom:0}
.step-output .step-table th,.step-output .step-table td{vertical-align:middle}
.step-output .step-table th[scope=row]{font-weight:550}
.issue-tag{
  --tag:var(--brand);display:inline-flex;max-width:100%;padding:2px 8px;
  font:540 .75rem/1.4 var(--vp-font-family-base);border-radius:20px;
  border:1px solid color-mix(in srgb,var(--tag) 33%,transparent);
  background:color-mix(in srgb,var(--tag) 12%,transparent);
  color:color-mix(in srgb,var(--tag) 81%,var(--ink));overflow-wrap:anywhere
}
.issue-tag.complexity{--tag:var(--family)}
.step-output :is(td,th){overflow-wrap:anywhere}
.step-output[data-artifact=channels] .step-table tbody tr:last-child th{color:var(--brand)}
.step-output[data-artifact=channels] .step-table tbody tr:last-child th::after{content:" ✓"}
.step-output .estimate{display:block;margin-block:4px;color:var(--subtle);font-size:.75rem;line-height:1.45}
.step-output[data-artifact=settings] .step-table caption{font-family:var(--vp-font-family-mono)}
.step-output caption small{display:inline-block;margin-inline-start:10px;font:500 .75rem var(--vp-font-family-base);color:var(--subtle)}
.step-output[data-artifact=settings] .step-table thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.step-output[data-artifact=settings] .step-table th[scope=row]{width:60%}
.step-output[data-artifact=settings] .step-table td{text-align:right;color:var(--brand);font:.8rem var(--vp-font-family-mono)}
.more-settings{position:relative;padding-block:1px 4px;text-align:center;letter-spacing:3px;line-height:1;color:var(--subtle)}
.more-settings::before{content:"";position:absolute;inset:-9px 0 0;pointer-events:none;
  background:linear-gradient(transparent,color-mix(in srgb,var(--vp-c-bg) 12%,transparent) 50%,var(--vp-c-bg))}
@container notes (max-width:480px){
  .step-output[data-artifact=tickets] .step-table{display:block}
  .step-output[data-artifact=tickets] .step-table :is(caption,tbody){display:block}
  .step-output[data-artifact=tickets] .step-table thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .step-output[data-artifact=tickets] .step-table tbody tr{
    display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding-block:9px;border-block-end:1px solid var(--divider)
  }
  .step-output[data-artifact=tickets] .step-table tbody tr:last-child{border:0}
  .step-output[data-artifact=tickets] .step-table :is(td,th){display:block;max-width:100%;width:auto;padding:0;border:0}
  .step-output[data-artifact=tickets] .step-table :is(td,th)::before{content:none}
  .step-output[data-artifact=tickets] .step-table th[scope=row]{flex:1 1 auto;min-width:0;order:-2}
  .step-output[data-artifact=tickets] .step-table td:last-child{order:-1;color:var(--subtle);font-size:.74rem}
  .step-output[data-artifact=tickets] .step-table tr::after{content:"";flex-basis:100%;order:-1;height:0}
}
</style>
