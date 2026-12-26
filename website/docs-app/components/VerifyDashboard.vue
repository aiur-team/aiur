<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { verifyPage, type Route } from '../../../components/verify/src/page'
import css from '../../../components/verify/src/page.css?inline'
import { data as proofs } from './verify-history.data'
import source from '../../v1-source.json'

const props = defineProps<{ fragment: string }>()
const emit = defineEmits<{ save: [fragment: string] }>()
const host = ref<HTMLElement>()
const lifetime = new AbortController()
const first = 'review'

function save({ path, filter }: Route) {
  const query = new URLSearchParams()
  if (path[0] !== first) query.set('rule', path[0])
  if (filter === 'challenge') query.set('path', filter)
  emit('save', query.size ? '#verify?' + query : '#verify')
}

onMounted(() => {
  const shadow = host.value!.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = css
  const root = document.createElement('div')
  shadow.append(style, root)

  const query = new URLSearchParams(props.fragment.slice('#verify'.length))
  const scope = {
    actor: 'reader', account: 'public', project: 'aiur', repository: 'aiur-team/aiur',
    grantRevision: source.revision,
  }
  verifyPage.mount({
    root, scope, signal: lifetime.signal, save,
    route: {
      view: verifyPage.id, path: [query.get('rule') ?? first],
      filter: query.get('path') === 'challenge' ? 'challenge' : '', focus: '', scrollTop: 0,
    },
    // Only the public, pinned history is readable here. No PR status or checker.
    read(section) {
      if (section !== 'verify') {
        return { state: 'unavailable', reason: 'Missing saved examples' }
      }
      return { state: 'ready', value: { scope, proofs }, validatedAtMs: 0 }
    },
  })
})
onBeforeUnmount(() => lifetime.abort())
</script>

<template>
  <section ref="host" class="verify-slot" aria-label="Saved verification examples" />
</template>

<style scoped>
.verify-slot {
  --bg:var(--vp-c-bg); --surface:var(--aiur-color-surface); --surface-2:var(--aiur-color-surface-2);
  --ink:var(--vp-c-text-1); --ink-2:var(--vp-c-text-2); --border:var(--vp-c-divider);
  --accent:var(--aiur-color-accent-ink); --ok:var(--aiur-color-good-ink); --risk:var(--aiur-color-blocking-ink);
  --sans:var(--vp-font-family-base); --mono:var(--vp-font-family-mono);
  min-width:0; container-type:inline-size;
}
</style>
