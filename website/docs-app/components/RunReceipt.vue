<script setup lang="ts">
import { ref, computed } from 'vue'
import { glyph } from '../../src/home/glyphs.js'

// Variations of the same offline acceptance case in BO-01 and HARNESS.md.
const cases = [
  {
    label: 'Recovered', icon: 'check', result: 'Verified',
    observed: 'After reconnecting, the caller finds one run, one report and the expected failure.',
    finding: 'The original test failed as expected. Only the report changed.',
    next: 'Hand the reproduction to the agent fixing the bug.'
  },
  {
    label: 'Test changed', icon: 'exclamation-triangle', result: 'Rejected',
    observed: 'The worker returned a report and exited successfully. It also edited the test.',
    finding: 'The report exists. The original failure is still unverified.',
    next: 'Keep the diff and check the untouched test before retrying.'
  },
  {
    label: 'No result', icon: 'question-mark-circle', result: 'Uncertain',
    observed: 'The caller disconnected after sending the job. It can read status but cannot retrieve the report.',
    finding: 'The worker may have finished. There is no verified result to use.',
    next: 'Use the original task key to recover the attempt. Do not launch a second worker.'
  }
]
const selected = ref(0)
const item = computed(() => cases[selected.value])
</script>

<template>
  <section class="receipt" aria-label="Example run receipt">
    <header>
      <strong>Example receipt</strong>
      <div role="group" aria-label="Change the outcome">
        <button v-for="(example, i) in cases" :key="example.label" type="button"
                :aria-pressed="selected === i" @click="selected = i">{{ example.label }}</button>
      </div>
    </header>
    <dl aria-live="polite" aria-atomic="true">
      <dt>Task</dt><dd>Reproduce the failing <code>trim</code> test. Write only the report.</dd>
      <dt>Observed</dt><dd>{{ item.observed }}</dd>
      <dt>Verdict</dt><dd><b :data-result="item.result"><span v-html="glyph(item.icon, 16)" aria-hidden="true" />{{ item.result }}</b> {{ item.finding }}</dd>
      <dt>Next</dt><dd>{{ item.next }}</dd>
    </dl>
  </section>
</template>

<style scoped>
.receipt{background:var(--vp-c-bg-soft);padding:14px 18px;border:1px solid var(--aiur-line);border-radius:13px;container-type:inline-size}
header,header div,b{display:flex;align-items:center;gap:5px}
header{justify-content:space-between;gap:10px;flex-wrap:wrap;border-bottom:1px dashed var(--aiur-line);padding-bottom:10px}
header div{font-size:13px;flex-wrap:wrap}
button{border-radius:7px;padding:4px 9px;color:var(--quiet);min-height:32px;font-weight:550}
button[aria-pressed=true],button:hover{color:var(--aiur-color-accent-ink);background:var(--vp-c-brand-soft)}
dl{display:grid;grid-template-columns:84px 1fr;font-size:14px;line-height:1.48;gap:8px 12px;margin:12px 0 0}
dt{font-weight:540;color:var(--quiet)}
dd{margin:0;overflow-wrap:anywhere}
b{display:inline-flex;vertical-align:middle;margin-right:5px;--result:var(--vp-c-green-1);
  color:color-mix(in srgb,var(--result) 70%,var(--vp-c-text-1))}
b[data-result=Rejected]{--result:var(--vp-c-red-1)}
b[data-result=Uncertain]{--result:var(--vp-c-yellow-1)}
@container (max-width:460px){
 dl{grid-template-columns:60px 1fr;font-size:13px}
 dt{font-size:12px}
 header div{gap:2px;font-size:12px}
 button{padding:3px 5px}
}
</style>
