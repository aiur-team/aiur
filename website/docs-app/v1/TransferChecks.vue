<script setup lang="ts">
// Illustrative reports only. A project supplies its own checker and evidence.
const checks = ['Transfer rule', 'Package', 'Save & reload']
const reports = [
  {
    label: 'Small range',
    results: ['Unverified', 'Passed', 'Passed'],
    action: 'Check the full range',
    reason: 'The proof stops at 10 coins. The game allows 65,535. Keep the passing examples and check the larger range.'
  },
  {
    label: 'Broken build',
    results: ['Passed', 'Failed', 'Unverified'],
    action: 'Fix the packaged code',
    reason: 'The reference rule allows an exact fill, but the installed game rejects 3 coins. Save that input and try the repaired build.'
  },
  {
    label: 'No reload',
    results: ['Passed', 'Passed', 'Unverified'],
    action: 'Reopen the save',
    reason: 'The move worked in memory. Reload this build and confirm that 1 coin remains in the chest and 10 in the pouch.'
  },
  {
    label: 'All match',
    results: ['Passed', 'Passed', 'Passed'],
    action: 'All three requirements met',
    reason: 'These reports cover this build. Two players claiming the same coins at once would need a separate check.'
  }
]
</script>

<template>
  <fieldset class="report-example" aria-label="Sample release report">
    <template v-for="(report, i) in reports" :key="report.label">
      <label>
        <!-- A dynamic checked binding would overwrite a reader’s early selection on hydration. -->
        <input v-if="i === 0" type="radio" name="transfer-report" checked aria-describedby="finding-0">
        <input v-else type="radio" name="transfer-report" :aria-describedby="'finding-' + i">
        {{ report.label }}
      </label>
      <div class="finding" :id="'finding-' + i">
        <dl>
          <div v-for="(check, index) in checks" :key="check">
            <dt>{{ check }}</dt>
            <dd :data-result="report.results[index]">{{ report.results[index] }}</dd>
          </div>
        </dl>
        <strong>{{ report.action }}</strong>
        <p>{{ report.reason }}</p>
      </div>
    </template>
  </fieldset>
</template>

<style scoped>
.report-example {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  min-inline-size: 0;
  margin: 1.25rem 0;
  padding: clamp(12px, 3vw, 22px);
  border: 1px solid var(--aiur-line);
  border-radius: 16px;
  font-size: .93rem;
  line-height: 1.5;
}
label {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 44px;
  padding: 6px;
  font-size: .85rem;
  font-weight: 600;
  line-height: 1.35;
  text-align: center;
  border-radius: 9px;
  color: var(--vp-c-text-1);
  border: 1px solid var(--aiur-line);
  background: var(--aiur-surface);
}
input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
label:is(:hover, :has(:checked)) { border-color: var(--aiur-accent); background: var(--vp-c-brand-soft); }
label:has(:focus-visible) { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
/* Native radios select the report even before the guide's scripts load. */
.finding { grid-column: 1 / -1; order: 1; }
label:has(input:not(:checked)) + .finding { display: none; }
dl { display: grid; grid-template-columns: repeat(3, 1fr); margin: 1rem 0; padding-bottom: 1rem; text-align: center; border-bottom: 1px solid var(--aiur-line); }
dt { color: var(--vp-c-text-2); font-size: .86rem; }
dd { margin: .2rem 0 0; font-weight: 600; }
dd[data-result="Passed"] { color: color-mix(in srgb, var(--aiur-color-good-ink) 80%, var(--vp-c-text-1)); }
dd[data-result="Failed"] { color: var(--aiur-color-blocking-ink); }
dd[data-result="Unverified"] { color: var(--aiur-color-attention-ink); }
.report-example p { margin: .25rem 0 0; line-height: 1.55; }
@media (max-width: 620px) {
  .report-example { grid-template-columns: 1fr 1fr; }
  dl { grid-template-columns: 1fr; gap: .45rem; }
  dl div { display: flex; align-items: baseline; justify-content: space-between; gap: .3rem; }
  dd { margin: 0; }
}
@media (forced-colors: active) {
  label:has(:checked) { outline: 2px solid Highlight; }
}
</style>
