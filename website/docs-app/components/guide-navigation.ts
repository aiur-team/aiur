import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, type Component } from 'vue'
import { useRouter, withBase } from 'vitepress'
import load from 'virtual:aiur-guides'
import { currentId } from '../../src/home/trials.js'
import { groupFor, guideLink, isDonatePath } from './guide-route'
import { useReadingMode } from './reading-mode'
import { data } from './directory.data'
import { beginGuideMotion, cancelGuideMotion } from './guide-motion'

type Kind = 'component' | 'group'
const oldPhases: Record<string,string> = {
  receive: 'group-chat', understand: 'request', act: 'group-runner',
  verify: 'pr-evidence-check', ship: 'merge-queue'
}

// The query identifies a single expanded card. Keep the original list's search,
// filters and position in the tab, out of links shared with another reader.
export function useGuide(enabled: boolean, initial: string | undefined, readFilters: (search: string) => void, startGroup?: string) {
  const router = useRouter()
  const { agent } = useReadingMode()
  const direct = ref(!!initial)
  const selected = ref(initial ?? startGroup ?? '')
  const kind = ref<Kind>(startGroup ? 'group' : 'component')
  const row = computed(() => kind.value === 'component' && data.rows.find(r => r.slug === selected.value))
  const group = computed(() => row.value ? groupFor.get(row.value.slug) :
    kind.value === 'group' && data.groups.find(g => g.slug === selected.value))
  const listing = () => withBase(agent.value ? '/?view=agent' : '/')
  function signal() {
    document.title = isDonatePath(location.pathname) ? 'Donate | Aiur Docs' : 'All components | Aiur Docs'
    window.dispatchEvent(new Event('aiur:guide-selection'))
  }
  let opener: HTMLElement | null = null
  function listFocus() {
    if (opener?.isConnected) return opener
    const key = opener?.dataset.guideKey
    return key ? document.querySelector<HTMLElement>('a[data-guide-key="'+CSS.escape(key)+'"]') : null
  }

  let navigation = 0
  const tool = shallowRef<Component>()
  const loading = ref(false)
  function navigate() {
    loading.value = false
    return ++navigation
  }
  // Keep the current article, focus and scroll intact while the selected
  // Markdown module loads. A later click, search, Escape or Back wins.
  function member(id: string, target: Kind) {
    if (target === 'component') return Object.hasOwn(load,id) ? id : undefined
    const members = data.groups.find(g => g.slug === id)?.members
    return members?.length === 1 ? members[0] : undefined
  }
  async function prepare(id: string, revision: number) {
    loading.value = true
    try {
      return (await load[id]()).default
    } catch {
      // A stale chunk after a deployment can still have a standalone page.
      if (revision === navigation) location.assign(withBase('/components/' + id) + (agent.value ? '?view=agent' : ''))
    } finally {
      if (revision === navigation) loading.value = false
    }
  }
  function reveal(id: string, play?: ReturnType<typeof beginGuideMotion>) {
    const revision = ++navigation
    nextTick(() => {
      if (revision !== navigation) return
      const el = document.getElementById(id)
      el?.focus({preventScroll:true})
      el?.scrollIntoView({block:'start',behavior:'instant'})
      play?.(el)
    })
  }

  async function restore(event?: Event) {
    const revision = navigate()
    const url = new URL(location.href)
    const params = url.searchParams
    const phase = params.get('phase') ?? ''
    if (Object.hasOwn(oldPhases, phase) && !['category','component','group'].some(k => params.has(k))) {
      params.delete('phase')
      params.set('component',oldPhases[phase])
      url.hash = 'component-detail'
    }
    const target = isDonatePath(url.pathname) || params.has('group') ? 'group' : 'component'
    const requested = isDonatePath(url.pathname) ? 'donate' : params.get(target) ?? ''
    const id = target === 'group' ? requested.toLowerCase() : currentId(requested)
    const slug = member(id,target)
    const page = slug ? await prepare(slug,revision) : undefined
    if (revision !== navigation || (slug && !page)) return
    const play = event?.type === 'popstate' ? beginGuideMotion() : undefined
    tool.value = page
    kind.value = target
    selected.value = id
    if (selected.value !== requested && group.value) params.set(kind.value,selected.value)
    if (url.href !== location.href) history.replaceState(history.state,'',url)
    readFilters(group.value ? '' : url.search)
    signal()
    if (group.value) {
      if (!url.hash || url.hash === '#component-detail') reveal('component-detail', play)
    }
    else if (event?.type === 'popstate' && history.state?.scrollPosition != null) {
      const top = history.state.scrollPosition
      nextTick(() => {
        if (revision !== navigation) return
        const focus = listFocus()
        focus?.focus({preventScroll:true})
        window.scrollTo({top,behavior:'instant'})
        play?.(focus)
      })
    } else if (url.hash === '#browse') reveal('browse')
  }

  async function open(id: string, trigger?: HTMLElement, target: Kind = 'component') {
    if (!(target === 'group' ? data.groups : data.rows).some(r => r.slug === id)) return
    if (direct.value) return router.go(guideLink(id,agent.value,target))
    const revision = navigate()
    const slug = member(id,target)
    const page = slug ? await prepare(slug,revision) : undefined
    if (revision !== navigation || (slug && !page)) return
    const href = guideLink(id,agent.value,target)
    const play = beginGuideMotion(trigger)
    tool.value = page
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
    reveal('component-detail', play)
  }

  function follow(event: MouseEvent, id: string, target: Kind = 'component') {
    if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    open(id, event.currentTarget as HTMLElement, target)
  }

  // A new search replaces the current selection. The All link also clears filters.
  function showList(search: string) {
    navigate()
    // A direct link already contains the directory. Keep the same input mounted
    // so typing the first character never navigates away from the keyboard.
    if (direct.value) {
      direct.value = false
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
    if (!owner) {
      navigate()
      return
    }
    if (direct.value) return router.go(listing()+'#group-'+owner.slug)
    const play = beginGuideMotion()
    const saved = history.state?.guide
    showList(saved?.filter ?? '')
    readFilters(location.search)
    const revision = navigation
    await nextTick()
    if (revision !== navigation) return
    const target = document.getElementById('group-'+owner.slug)?.closest('a')
    const focus = listFocus() ?? target ?? document.querySelector<HTMLElement>('#browse input')
    focus?.focus({preventScroll:true})
    if (saved?.top != null) window.scrollTo({top:saved.top,behavior:'instant'})
    else target?.scrollIntoView({block:'center',behavior:'instant'})
    play(focus)
    opener = null
  }
  function visit(event: Event) {
    const {slug,trigger} = (event as CustomEvent).detail
    if (slug) open(slug,trigger,'group')
    else {
      const play = group.value ? beginGuideMotion() : undefined
      showList('')
      readFilters('')
      reveal('browse',play)
    }
  }

  const beforeLoad = router.onBeforePageLoad
  const local = (href: string) => {
    const url = new URL(href,location.href)
    if ((isDonatePath(url.pathname) || [withBase('/'),withBase('/components/')].includes(url.pathname)) && history.state?.inlineGuide) return false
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
    navigation++
    cancelGuideMotion()
    if (router.onBeforePageLoad === local) router.onBeforePageLoad = beforeLoad
    window.removeEventListener('popstate',restore)
    window.removeEventListener('aiur:guide-open',visit)
  })
  return {group,row,tool,loading,direct,open,follow,close,showList}
}
