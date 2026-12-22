import { computed, inject, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import type { InjectionKey, Ref } from 'vue'

interface ReadingMode {
  agent: Ref<boolean>
  setAgent(enabled: boolean): void
}

const modeKey: InjectionKey<ReadingMode> = Symbol('reading-mode')
const preferenceKey = 'aiur-docs-reading-mode'

function referenceTarget() {
  if (!location.hash) return null
  let id: string
  try {
    id = decodeURIComponent(location.hash.slice(1))
  } catch {
    return null
  }
  const target = document.getElementById(id)
  return target?.closest('.agent-reference') ? target : null
}

// The layout provides one state per render. Server output and hydration both start in Human mode.
export function provideReadingMode(page: Ref<{ relativePath: string }>) {
  const isV1 = computed(() => /^(?:(?:index|donate)\.md$|v1\/|components\/)/.test(page.value.relativePath))
  const agent = ref(false)
  let preferred: boolean | undefined

  function restore() {
    if (!isV1.value) return
    if (preferred === undefined) {
      try {
        preferred = sessionStorage.getItem(preferenceKey) === 'agent'
      } catch {
        preferred = false
      }
    }
    const view = new URLSearchParams(location.search).get('view')
    agent.value = view === 'agent' || (view !== 'human' && preferred)
    revealTopic()
  }

  function setAgent(enabled: boolean) {
    if (!isV1.value) return
    agent.value = preferred = enabled
    try {
      sessionStorage.setItem(preferenceKey, enabled ? 'agent' : 'human')
    } catch {
      // Keep the in-memory choice when browser storage is disabled.
    }
    const url = new URL(location.href)
    if (enabled) url.searchParams.set('view', 'agent')
    else {
      url.searchParams.delete('view')
      if (referenceTarget() && !referenceTarget()?.closest('details[open]')) url.hash = ''
    }
    history.replaceState(history.state, '', url)
  }

  provide(modeKey, { agent, setAgent })
  onMounted(() => {
    restore()
    watch(() => page.value.relativePath, restore, { flush: 'post' })
    window.addEventListener('popstate', restore)
    window.addEventListener('hashchange', restore)
  })
  onUnmounted(() => {
    window.removeEventListener('popstate', restore)
    window.removeEventListener('hashchange', restore)
  })
  return isV1
}

// A bookmark opens just its topic. It never changes the reader's preference.
function revealTopic() {
  const target = referenceTarget()
  if (!target) return
  nextTick(() => requestAnimationFrame(() => {
    if (!target.isConnected || target !== referenceTarget()) return
    for (const section of target.closest('article')?.querySelectorAll('details') ?? []) {
      if (section.contains(target)) section.open = true
    }
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start' })
  }))
}

// Use native disclosures. Save only what the reader chose, per mounted card.
export function useTopics(card: Ref<HTMLElement | undefined>, agent: Ref<boolean>) {
  const manual = new Set<HTMLDetailsElement>()
  function expand(all: boolean) {
    const sections = card.value?.querySelectorAll<HTMLDetailsElement>('details[data-section],details.custom-block')
    if (!sections) return
    if (all) manual.clear()
    for (const section of sections) {
      if (all && section.open) manual.add(section)
      section.open = all || manual.has(section)
    }
  }
  onMounted(() => {
    if (agent.value) expand(true)
    revealTopic()
  })
  watch(agent, expand)
}

export function useReadingMode(): ReadingMode {
  return inject(modeKey)!
}
