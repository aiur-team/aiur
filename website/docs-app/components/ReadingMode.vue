<script setup lang="ts">
import { ref } from 'vue'
import { useReadingMode } from './reading-mode'

const { agent, setAgent } = useReadingMode()
const humanButton = ref<HTMLButtonElement>()
const agentButton = ref<HTMLButtonElement>()

function navigate(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const first = ['ArrowLeft', 'ArrowUp', 'Home'].includes(event.key)
  if (!first && !['ArrowRight', 'ArrowDown', 'End'].includes(event.key)) return
  event.preventDefault()
  if (event.repeat) return
  const target = first ? humanButton : agentButton
  target.value?.focus()
  setAgent(!first)
}
</script>

<template>
  <div class="reading-mode" role="group" aria-label="Reading mode" @keydown="navigate">
    <button ref="humanButton" type="button" :aria-pressed="!agent" @click="setAgent(false)">Human</button>
    <button ref="agentButton" type="button" :aria-pressed="agent" @click="setAgent(true)">Agent</button>
  </div>
</template>

<style scoped>
.reading-mode {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  padding: 2px;
  border: 1px solid var(--aiur-color-line);
  border-radius: 12px;
  background: var(--aiur-color-pill-bg);
}

button {
  min-height: 36px;
  padding-inline: 8px;
  border: 1px solid transparent;
  border-radius: 9px;
  color: var(--aiur-color-fg);
  cursor: pointer;
  font: 600 12px/1.2 var(--vp-font-family-base);
}

button:hover {
  background: var(--aiur-color-pill-bg);
}

button[aria-pressed="true"] {
  border-color: var(--aiur-color-accent);
  color: var(--aiur-color-accent-ink);
  background: var(--aiur-color-accent-soft);
}

button:focus-visible {
  outline: 2px solid var(--aiur-color-focus);
  outline-offset: 1px;
}

@media (min-width: 768px) {
  .reading-mode { margin-inline-start: 16px; }
  button { min-height: 30px; padding-inline: 10px; }
}

@media (max-width: 389px) {
  button { padding-inline: 4px; }
}

@container guide-nav (max-width: 359px) {
  .reading-mode { grid-template-columns: 1fr; }
  button { min-height: 26px; padding-inline: 4px; }
}

@media (prefers-reduced-motion: no-preference) {
  button { transition: color .15s, background-color .15s, border-color .15s; }
}

@media (forced-colors: active) {
  button[aria-pressed="true"] { border-color: Highlight; }
}
</style>
