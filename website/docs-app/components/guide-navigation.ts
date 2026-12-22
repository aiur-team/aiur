import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter, withBase } from 'vitepress'
import { currentId } from '../../src/home/trials.js'
import { groupFor, guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import { data } from './directory.data'

type Kind = 'component' | 'group'
const oldPhases: Record<string,string> = {
  receive: 'group-chat', understand: 'request', act: 'group-runner',
  verify: 'pr-evidence-check', ship: 'merge-queue'
}

// The query identifies a single expanded card. Keep the original list's search,
// filters and position in the tab, out of links shared with another reader.
export function useGuide(enabled: boolean, initial: string | undefined, readFilters: (search: string) => void) {
  const router = useRouter()
  const { agent } = useReadingMode()
  const direct = ref(!!initial)
  const selected = ref(initial ?? '')
  const kind = ref<Kind>('component')
  const row = computed(() => kind.value === 'component' && data.rows.find(r => r.slug === selected.value))
  const group = computed(() => row.value ? groupFor.get(row.value.slug) :
    kind.value === 'group' && data.groups.find(g => g.slug === selected.value))
  const listing = () => withBase(agent.value ? '/?view=agent' : '/')
  const signal = () => window.dispatchEvent(new Event('aiur:guide-selection'))
  let opener: HTMLElement | null = null

  function reveal(id: string) {
    nextTick(() => requestAnimationFrame(() => {
      const el = document.getElementById(id)
      el?.focus({preventScroll:true})
      el?.scrollIntoView({block:'start'})
    }))
  }

  function restore(event?: Event) {
    const url = new URL(location.href)
    const params = url.searchParams
    const phase = params.get('phase') ?? ''
    if (Object.hasOwn(oldPhases, phase) && !['category','component','group'].some(k => params.has(k))) {
      params.delete('phase')
      params.set('component',oldPhases[phase])
      url.hash = 'component-detail'
    }
    kind.value = params.has('group') ? 'group' : 'component'
    const requested = params.get(kind.value) ?? ''
    selected.value = kind.value === 'group' ? requested.toLowerCase() : currentId(requested)
    if (selected.value !== requested && group.value) params.set(kind.value,selected.value)
    if (url.href !== location.href) history.replaceState(history.state,'',url)
    readFilters(group.value ? '' : url.search)
    signal()
    if (group.value) reveal('component-detail')
    else if (event?.type === 'popstate' && history.state?.scrollPosition != null) {
      const top = history.state.scrollPosition
      nextTick(() => {
        opener?.focus({preventScroll:true})
        window.scrollTo(0,top)
      })
    } else if (url.hash === '#browse') reveal('browse')
  }

  function open(id: string, trigger?: HTMLElement, target: Kind = 'component') {
    if (!(target === 'group' ? data.groups : data.rows).some(r => r.slug === id)) return
    const href = guideLink(id,agent.value,target)
    if (direct.value) return router.go(href)
    if (!group.value) {
      opener = trigger ?? null
      history.replaceState({...history.state, scrollPosition:window.scrollY},'')
    }
    if (selected.value !== id || kind.value !== target) {
      const guide = history.state?.guide ?? {filter:location.search, top:group.value ? undefined : window.scrollY}
      history.pushState({inlineGuide:true,guide},'',href)
      readFilters('')
      kind.value = target
      selected.value = id
      signal()
    }
    reveal('component-detail')
  }

  function follow(event: MouseEvent, id: string, target: Kind = 'component') {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    open(id, event.currentTarget as HTMLElement, target)
  }

  // A new search replaces the current selection. The All link also clears filters.
  function showList(search: string) {
    // A direct link already contains the directory. Keep the same input mounted
    // so typing the first character never navigates away from the keyboard.
    if (direct.value) {
      direct.value = false
      document.title = 'All components | Aiur Docs'
      listen()
    }
    selected.value = ''
    const url = new URL(listing(),location.origin)
    url.search = search
    if (agent.value) url.searchParams.set('view','agent')
    else url.searchParams.delete('view')
    history.replaceState({...history.state,inlineGuide:true,guide:undefined},'',url)
    signal()
  }

  async function close() {
    const owner = group.value
    if (!owner) return
    if (direct.value) return router.go(listing()+'#group-'+owner.slug)
    const saved = history.state?.guide
    showList(saved?.filter ?? '')
    readFilters(location.search)
    await nextTick()
    const target = document.getElementById('group-'+owner.slug)?.closest('a')
    const entry = opener?.dataset.entry
    const result = entry ? document.querySelector<HTMLElement>('a[data-entry="'+CSS.escape(entry)+'"]') : null
    const focus = opener?.isConnected ? opener : result ?? target ?? document.querySelector<HTMLElement>('#browse input')
    focus?.focus({preventScroll:true})
    if (saved?.top != null) window.scrollTo(0,saved.top)
    else target?.scrollIntoView({block:'center'})
    opener = null
  }
  function visit(event: Event) {
    const {slug,trigger} = (event as CustomEvent).detail
    if (slug) open(slug,trigger,'group')
    else {
      showList('')
      readFilters('')
      reveal('browse')
    }
  }

  const beforeLoad = router.onBeforePageLoad
  const local = (href: string) => {
    const url = new URL(href,location.href)
    if ([withBase('/'),withBase('/components/')].includes(url.pathname) && history.state?.inlineGuide) return false
    return beforeLoad?.(href)
  }
  function listen() {
    router.onBeforePageLoad = local
    window.addEventListener('popstate',restore)
    window.addEventListener('aiur:guide-open',visit)
  }
  onMounted(() => {
    if (!enabled) return
    if (initial) {
      if (!location.hash || location.hash === '#component-detail') reveal('component-detail')
      return
    }
    history.replaceState({...history.state,inlineGuide:true},'')
    listen()
    restore()
  })
  onUnmounted(() => {
    if (router.onBeforePageLoad === local) router.onBeforePageLoad = beforeLoad
    window.removeEventListener('popstate',restore)
    window.removeEventListener('aiur:guide-open',visit)
  })
  return {group,row,direct,open,follow,close,showList}
}
