<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { pullActivity } from '../../../components/dashboard/pulls'
import source from '../../v1-source.json'
import activity from './v1-activity.json'

const host = ref<HTMLElement>()
const lifetime = new AbortController()
const until = new Date(activity.untilMs)
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
})
const pulls = 'https://github.com/aiur-team/aiur/pulls?q=is%3Apr+base%3Av1+'

onMounted(() => {
  const root = document.createElement('div')
  host.value!.attachShadow({ mode: 'open' }).append(root)
  pullActivity.mount({
    root, signal: lifetime.signal, generation: 1,
    scope: {
      actor: 'reader', account: 'public', project: 'aiur', repository: 'aiur-team/aiur',
      grantRevision: source.revision,
    },
    route: { view: 'build', path: [], filter: '', scrollTop: 0, focus: '' },
    navigate() {}, save() {},
    read(section) {
      return section === 'pull-activity'
        ? { state: 'ready', value: activity, validatedAtMs: activity.untilMs }
        : { state: 'unavailable', reason: 'No saved history for this section' }
    },
  })
})
onBeforeUnmount(() => lifetime.abort())
</script>

<template>
  <section class="activity" aria-label="Saved pull request activity">
    <div ref="host" />
    <div class="history-meta">
      <span>Snapshot <time :datetime="until.toISOString()">{{ date.format(until) }} UTC</time></span>
      <nav aria-label="Current V1 pull requests">
        <a :href="pulls + 'is%3Aopen'" target="_blank" rel="noopener">Open PRs ↗</a>
        <a :href="pulls + 'is%3Amerged'" target="_blank" rel="noopener">Merged PRs ↗</a>
      </nav>
    </div>
  </section>
</template>

<style scoped>
.activity {
  --aiur-color-fg: var(--vp-c-text-1);
  --aiur-color-muted-app: var(--vp-c-text-2);
  --aiur-color-surface: var(--vp-c-bg);
  --aiur-color-line: var(--vp-c-divider);
  padding: clamp(14px, 2.4vw, 30px) clamp(12px, 2.4vw, 30px) 4px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-divider);
  border-radius: 14px;
}
.history-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  margin-top: 1rem;
  padding: 6px 0 0;
  border-top: 1px solid var(--vp-c-divider);
  font-size: .86rem;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}
.history-meta nav { display: flex; gap: 1.25rem }
.history-meta a { display: flex; align-items: center; min-height: 44px; color: var(--vp-c-brand-1); font-weight: 600 }
.history-meta a:hover { text-decoration: underline }
</style>
