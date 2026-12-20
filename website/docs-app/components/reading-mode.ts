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
  const isV1 = computed(() => /^(?:index\.md$|v1\/|components\/)/.test(page.value.relativePath))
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
    // Existing bookmarks into the reference open it for this page only.
    const view = new URLSearchParams(location.search).get('view')
    const target = referenceTarget()
    agent.value = !!target || view === 'agent' || (view !== 'human' && preferred)
    if (target) {
      // VitePress schedules its own scroll while the server-rendered reference is still hidden.
      nextTick(() => requestAnimationFrame(() => {
        if (!agent.value || !target.isConnected || target !== referenceTarget()) return
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'start' })
      }))
    }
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
      if (referenceTarget()) {
        url.hash = ''
        window.scrollTo(0, 0)
      }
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

export function useReadingMode(): ReadingMode {
  return inject(modeKey)!
}
