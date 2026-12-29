<script setup lang="ts">
import { ref } from 'vue'
import { withBase } from 'vitepress'

defineProps<{ ready: boolean }>()
const current = ref(false)
const visited = ref(false)
const reference = withBase('/images/dashboard/build-dark.png')
const preview = '/dashboard/?view=timeline'
const evidence = 'https://github.com/aiur-team/aiur/blob/1b55e3546f5c88527a39357f55caa20446f679c5/docs/research/2026-12-27-v0-outcomes/2026-12-28.md#same-queue-two-readers'
</script>

<template>
  <div class="parity vp-raw">
    <header>
      <div class="switch" role="group" aria-label="Compare dashboards">
        <button type="button" :disabled="!ready" :aria-pressed="!current" @click="current = false">V0 reference</button>
        <button type="button" :disabled="!ready" :aria-pressed="current" @click="visited = true; current = true">V1 dashboard</button>
      </div>
      <a :href="current ? preview : reference" target="_blank" rel="noopener">
        {{ current ? 'Open dashboard' : 'Full image' }} ↗
      </a>
    </header>
    <p aria-live="polite">{{ current
      ? 'Interactive V1 rewrite. Tickets are real. Workers, chat and usage are samples.'
      : 'Original V0 dashboard. Its sample project has different tickets.' }}</p>
    <div v-show="!current" class="stage original" tabindex="0" role="region" aria-label="Original V0 dashboard screenshot">
      <img :src="reference" alt="V0 Build with API limits above the live workers and a timeline of dependent tickets." width="1265" height="1300" />
    </div>
    <iframe v-if="visited" v-show="current" class="stage" :src="preview" title="V1 timeline and ticket preview" referrerpolicy="no-referrer" />
    <dl>
      <div>
        <dt>Matched</dt>
        <dd><a :href="evidence">14 of 14 ticket checks</a> across two snapshots. Both versions agreed on order, holds, pauses and status.</dd>
      </div>
      <div>
        <dt>Changed</dt>
        <dd>API and model limits moved to the sidebar. On phones, expand them above the workers.</dd>
      </div>
      <div>
        <dt>Still to verify</dt>
        <dd><a href="https://github.com/aiur-team/aiur/issues/9906">Worker cards and timeline</a> on a real build. <a href="https://github.com/aiur-team/aiur/issues/9282">Check ticket visibility</a> when access changes.</dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.parity{margin:20px 0 30px;min-width:0}
header,.switch{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
header{justify-content:space-between;gap:8px 16px}
.switch{background:var(--vp-c-bg-soft);border:1px solid var(--vp-c-divider);border-radius:12px;padding:4px}
button{padding:0 clamp(8px,1.5cqi,16px);min-height:40px;font-weight:600;font-size:.9rem;border-radius:8px}
button[aria-pressed=true]{color:var(--vp-c-brand-1);background:var(--vp-c-brand-soft)}
button:disabled{opacity:.55;cursor:wait}
button:enabled:hover{color:var(--vp-c-brand-1)}
a{color:var(--vp-c-brand-1);font-weight:550;font-size:.94rem}
a:hover{text-decoration:underline;text-underline-offset:3px}
:focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
p,dd{color:var(--vp-c-text-2);line-height:1.55;font-size:.95rem;margin:0}
p{margin:.65rem 0}
.stage{display:block;height:clamp(540px,72svh,800px);width:100%;border:1px solid var(--vp-c-divider);
  border-radius:14px;background:var(--vp-c-bg-soft);overflow:auto}
.original img{display:block;width:100%;min-width:770px;max-width:none;height:auto}
dl{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));margin:18px 0}
dt{font-weight:650;margin-bottom:4px}
@container(max-width:360px){button{font-size:.81rem;padding:0 6px}.switch{gap:1px}header a{font-size:.85rem}}
</style>
