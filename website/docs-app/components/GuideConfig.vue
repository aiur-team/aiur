<script setup lang="ts">
import { computed, ref, onUnmounted } from 'vue'
import type { PublicGuide } from '../scripts/usage'
import { useReadingMode } from './reading-mode'

type Settings = Pick<PublicGuide, 'slug' | 'config' | 'guidance' | 'data' | 'metric'> & { localSettings?: string }
const props = defineProps<{ guide: Settings }>()
const { agent } = useReadingMode()
const config = computed(() => props.guide.config)
const direct: Record<string, string> = {
  'shared-contracts': 'Pass the operation definition and examples to the validator.',
  'run-snapshots': 'Supply a run history and the last event to include.',
  'experiment-statistics': 'Pass both samples and the comparison rules with each call.',
  'aiur-sdk': 'Supply a client and the operation to bind.'
}
const lines = computed(() => (config.value?.yaml ?? '').split('\n').map(line => {
  const colon = line.indexOf(':') + 1
  return { key: line.slice(0,colon), value: line.slice(colon) }
}))
const feedback = ref('')
let reset: ReturnType<typeof setTimeout>
async function copy() {
  if (!config.value) return
  try {
    await navigator.clipboard.writeText(config.value.yaml)
    feedback.value = 'Copied'
  } catch {
    feedback.value = 'Select the text to copy'
  }
  clearTimeout(reset)
  reset = setTimeout(() => { feedback.value = '' }, 3000)
}
onUnmounted(() => clearTimeout(reset))
</script>

<template>
  <template v-if="config">
    <div class="yaml-panel">
      <div class="yaml-head">
        <span>Proposed <code>{{ config.file }}</code></span>
        <button type="button" aria-label="Copy YAML example" @click="copy"><span aria-live="polite">{{ feedback || 'Copy' }}</span></button>
      </div>
      <pre aria-label="Example configuration"><code><span v-for="(line,i) of lines" :key="i"><b>{{ line.key }}</b>{{ line.value }}{{ i === lines.length - 1 ? '' : '\n' }}</span></code></pre>
    </div>
    <dl v-show="agent" class="guide-fields">
      <div v-for="[key,,help] in config.entries" :key="key">
        <dt><code>{{ key }}</code></dt>
        <dd>{{ help }}</dd>
      </div>
    </dl>
  </template>
  <p v-else><strong>No saved settings.</strong> {{ direct[guide.slug] }}</p>
  <p v-if="guide.localSettings" class="workflow-note"><strong>Only on this machine.</strong> {{ guide.localSettings }}</p>
  <div v-show="agent" class="agent-notes">
    <p v-if="config">These values illustrate one project. Check the installed version for supported settings and defaults.</p>
    <h3>Project preferences</h3>
    <p>{{ guide.guidance.preference }}</p>
    <p>{{ guide.guidance.boundary }}</p>
    <h3>Saved data</h3>
    <p>{{ guide.data }}</p>
    <h3>What to measure</h3>
    <p>{{ guide.metric }}</p>
  </div>
</template>
