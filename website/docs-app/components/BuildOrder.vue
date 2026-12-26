<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'
import GuideHeading from './GuideHeading.vue'
import { useReadingMode } from './reading-mode'

const { agent } = useReadingMode()
const board = ref<HTMLIFrameElement>()
const src = ref('')
const valid = (hash: string) => /^#(dag|list|build)(\?|$)/.test(hash) && hash.length <= 1800

function remember(event: MessageEvent) {
  if (!board.value || event.source !== board.value.contentWindow || event.origin !== location.origin) return
  const value = event.data
  if (value?.type !== 'aiur-build-view' || typeof value.hash !== 'string' || !valid(value.hash)) return
  if (location.hash !== value.hash) history.replaceState(history.state, '', value.hash)
}

onMounted(() => {
  window.addEventListener('message', remember)
  src.value = withBase('/build/index.html') + (valid(location.hash) ? location.hash : '')
})
onBeforeUnmount(() => window.removeEventListener('message', remember))
</script>

<template>
  <main class="guide-page build-example vp-raw">
    <GuideHeading id="build-order" title="Build order" status="Dashboard example">
      <p>Follow Aiur V1 from the first ticket to the final check. Select a ticket to see its PRs and dependencies.</p>
    </GuideHeading>
    <p v-if="agent" class="agent-notes">
      Read the <a :href="withBase('/build/snapshot.json')" target="_blank" rel="noopener">saved graph and status snapshot</a>.
      Check the issue and current PR before acting. An open ticket grants no permission to start or merge.
    </p>
    <iframe v-if="src" ref="board" title="Aiur V1 build dashboard" :src="src" />
    <noscript>JavaScript is required for the dashboard. <a href="https://github.com/aiur-team/aiur/tree/v1">Read the V1 plan.</a></noscript>
  </main>
</template>

<style scoped>
.build-example{max-width:1550px;padding:clamp(16px,2vw,30px) clamp(10px,2.25vw,38px) 20px}
.build-example iframe{display:block;width:100%;height:max(650px,calc(100dvh - 245px));border-radius:14px;
  border:1px solid var(--vp-c-divider);background:var(--vp-c-bg-soft)}
.build-example :deep(.guide-heading>p){max-width:85ch}
.agent-notes{margin-bottom:1rem;color:var(--vp-c-text-2);font-size:.94rem}
.agent-notes a{color:var(--vp-c-brand-1)}
@media(max-width:650px){.build-example iframe{height:max(630px,calc(100svh - 115px))}}
</style>
