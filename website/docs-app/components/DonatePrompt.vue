<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { initCommand } from 'aiur-style'
import 'aiur-style/css/button.css'
import 'aiur-style/css/command.css'
import { glyph } from '../../src/home/glyphs.js'

const prompt = 'Help build Aiur with my spare tokens. Follow https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md\nSet my schedule and limits at setup. Verify a fresh v1 checkout and estimate my spare allowance privately.\nnode components/donate/donate.mjs preview < ~/usage.json\nWithin those limits, work on eligible issues, open draft PRs from my fork and address review fixes. Never merge.'
const box = ref<HTMLElement>()
let command: ReturnType<typeof initCommand> | undefined
onMounted(() => { if (box.value) command = initCommand(box.value) })
onBeforeUnmount(() => command?.destroy())
</script>

<template>
  <section class="donate-prompt" aria-label="Help build Aiur">
    <h2>Help build Aiur</h2>
    <div ref="box" class="aiur-command" data-aiur-kind="prompt">
      <div class="aiur-command__row">
        <span class="aiur-command__text">{{ prompt }}</span>
        <button type="button" class="aiur-command__copy aiur-button aiur-button--ghost" aria-label="Copy prompt">
          <span aria-hidden="true" v-html="glyph('clipboard',19)" />
          <span aria-hidden="true" v-html="glyph('check',19)" />
        </button>
      </div>
      <span role="status" aria-live="polite"></span>
    </div>
  </section>
</template>

<style scoped>
.donate-prompt{margin:16px 0}
.donate-prompt h2{border:0;margin:0 0 8px;padding:0;font-size:1rem}
.aiur-command{display:flex;width:100%;border:var(--hairline);background:var(--shade);border-radius:12px}
.aiur-command__row{font:400 .8rem/1.52 var(--vp-font-family-mono);padding:12px 7px 14px 14px;gap:5px;align-items:flex-start}
.aiur-command__text{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.aiur-command__copy{flex:none}
</style>
