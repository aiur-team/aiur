import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vitepress'
import { currentId } from '../../src/home/trials.js'
import { guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import { data } from './directory.data'

// Keep component URLs shareable. Filter and scroll state belong to this tab's history.
export function useGuide() {
  const selected = ref('')
  const query = ref('')
  const slug = ref('')
  const kind = ref<'component' | 'group'>('component')
  const row = computed(() => kind.value === 'component' && data.rows.find(r => r.slug === slug.value))
  const group = computed(() => kind.value === 'group' && data.groups.find(g => g.slug === slug.value))
  const detail = computed(() => group.value || row.value)
  const router = useRouter()
  const { agent } = useReadingMode()
  const link = (id: string) => guideLink(id,agent.value)
  let opener: HTMLElement | null = null

  function reveal(id: string) {
    nextTick(() => requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (!el) return
      el.focus({ preventScroll: true })
      el.scrollIntoView({ block: 'start' })
    }))
  }

  function restore(event?: Event) {
    const url = new URL(location.href)
    const previous = detail.value
    // Preserve links shared from the retired phase selector.
    const legacy: Record<string,string> = {
      receive: 'group-chat', understand: 'request', act: 'group-runner',
      verify: 'pr-evidence-check', ship: 'merge-queue'
    }
    const phase = url.searchParams.get('phase')
    if (phase && Object.hasOwn(legacy,phase) && !url.searchParams.has('component') && !url.searchParams.has('group') && !url.searchParams.has('category')) {
      url.searchParams.delete('phase')
      url.searchParams.set('component',legacy[phase])
      url.hash = 'component-detail'
    }
    kind.value = url.searchParams.has('group') ? 'group' : 'component'
    const requested = url.searchParams.get(kind.value) || ''
    slug.value = kind.value === 'group' ? requested.toLowerCase() : currentId(requested)
    if (slug.value !== requested && detail.value) url.searchParams.set(kind.value, slug.value)
    if (url.href !== location.href) {
      history.replaceState(history.state,'',url)
      window.dispatchEvent(new Event('aiur:guide-selection'))
    }
    const saved = detail.value && history.state?.guide
    const filter = new URLSearchParams(saved?.filter ?? url.search)
    const family = filter.get('category')
    selected.value = data.families.find(g => g.id === family || g.title === family)?.id ?? ''
    query.value = filter.get('q') ?? ''
    if (detail.value) reveal('component-detail')
    else if (previous && event?.type === 'popstate' && history.state?.scrollPosition != null) {
      const top = history.state.scrollPosition
      nextTick(() => {
        opener?.focus({ preventScroll: true })
        window.scrollTo(0, top)
      })
    } else if (url.hash === '#browse') reveal('browse')
  }

  function filters() {
    const params = new URLSearchParams()
    if (agent.value) params.set('view','agent')
    if (selected.value) params.set('category', selected.value)
    if (query.value) params.set('q', query.value)
    return params.toString()
  }

  function updateList(focus?: string) {
    const url = new URL(location.href)
    url.search = filters()
    if (detail.value) url.hash = 'browse'
    slug.value = ''
    history.replaceState({ ...history.state, inlineGuide: true, guide: undefined }, '', url)
    window.dispatchEvent(new CustomEvent('aiur:guide-selection', {detail:{focus}}))
  }

  function open(id: string, trigger?: HTMLElement, target: 'component' | 'group' = 'component') {
    if (!(target === 'group' ? data.groups : data.rows).some(r => r.slug === id)) return
    if (!detail.value) {
      opener = trigger ?? null
      history.replaceState({ ...history.state, inlineGuide: true, scrollPosition: window.scrollY }, '')
    }
    if (id !== slug.value || target !== kind.value) {
      const guide = history.state?.guide ?? { filter: filters(), top: detail.value ? undefined : window.scrollY }
      history.pushState({ inlineGuide: true, guide }, '', guideLink(id,agent.value,target))
      kind.value = target
      slug.value = id
      window.dispatchEvent(new Event('aiur:guide-selection'))
    }
    reveal('component-detail')
  }

  // VitePress handles ordinary navigation. These are real links, so modified clicks can open a new tab.
  function follow(event: MouseEvent, id: string, target: 'component' | 'group' = 'component') {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    open(id, event.currentTarget as HTMLElement, target)
  }
  function visit(event: Event) {
    const { slug, trigger } = (event as CustomEvent).detail
    open(slug, trigger, 'group')
  }

  async function close() {
    const top = history.state?.guide?.top
    updateList()
    await nextTick()
    if (top == null) reveal('browse')
    else {
      opener?.focus({ preventScroll: true })
      window.scrollTo(0, top)
    }
  }

  // VitePress otherwise replaces even the initial, hydrated guide on Back.
  // The selected card, filter and scroll position are local to this document.
  const beforeLoad = router.onBeforePageLoad
  onMounted(() => {
    const here = location.pathname
    // Back can land directly on a deep-linked component before any list visit.
    history.replaceState({ ...history.state, inlineGuide: true }, '')
    router.onBeforePageLoad = href => {
      const url = new URL(href, location.href)
      if (url.pathname === here && history.state?.inlineGuide) return false
      return beforeLoad?.(href)
    }
    restore()
    window.addEventListener('popstate', restore)
    window.addEventListener('aiur:guide-open', visit)
  })
  onUnmounted(() => {
    router.onBeforePageLoad = beforeLoad
    window.removeEventListener('popstate', restore)
    window.removeEventListener('aiur:guide-open', visit)
  })
  return { selected, query, row, group, detail, link, follow, open, close, updateList }
}
