<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useData, useRouter, withBase } from 'vitepress'
import { data } from './directory.data'
import { glyph } from '../../src/home/glyphs.js'
import { useReadingMode } from './reading-mode'
import { families as routeFamilies, groupFor, guideLink, isDonatePath } from './guide-route'

// Keep category order aligned with the homepage.
const families = data.families.map(({ id }) => routeFamilies.find(group => group.id === id)!)
const { agent } = useReadingMode()
const { page } = useData()
const router = useRouter()
const current = ref('')
const expanded = ref('')
const nav = ref<HTMLElement>()
const browsing = ref(false)

function reflect(event?: Event) {
  const params = new URLSearchParams(location.search)
  const donate = isDonatePath(location.pathname)
  const overview = donate || ['index.md','components/index.md'].includes(page.value.relativePath) ||
    (history.state?.inlineGuide && location.pathname === withBase('/'))
  browsing.value = overview
  const slug = overview ? params.get('component') : page.value.relativePath.match(/^components\/([\w-]+)\.md$/)?.[1]
  const category = donate ? 'donate' : overview && params.get('group')
  const active = category ? data.groups.find(g => g.slug === category) : groupFor.get(slug ?? '')
  current.value = active?.slug ?? ''
  const family = overview && params.get('category')
  expanded.value = active?.family ?? families.find(g => g.id === family || g.title === family)?.id ?? ''
  const focus = (event as CustomEvent | undefined)?.detail?.focus
  if (focus) {
    // On phones the same navigation lives in VitePress's slide-out menu.
    const menu = document.querySelector<HTMLButtonElement>('.VPLocalNav .menu')
    if (menu?.offsetWidth && menu.getAttribute('aria-expanded') !== 'true') menu.click()
  }
  nextTick(() => requestAnimationFrame(() => {
    const panel = nav.value?.closest<HTMLElement>('.VPSidebar')
    if (!panel || (!panel.classList.contains('open') && !matchMedia('(min-width:960px)').matches)) return
    const el = nav.value?.querySelector<HTMLElement>(focus ? 'button[aria-expanded="true"]' : 'a[aria-current]')
    if (!el) return
    if (focus) el.focus({ preventScroll:true })
    const box = el.getBoundingClientRect()
    if (focus || box.top < 76 || box.bottom > innerHeight - 16) panel.scrollTop += box.top - 100
  }))
}

function visit(e: MouseEvent, slug: string) {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  if (document.querySelector('.VPSidebar.open')) document.querySelector<HTMLElement>('.VPBackdrop')?.click()
  if (!browsing.value) {
    router.go(slug ? guideLink(slug,agent.value,'group') : withBase(agent.value ? '/?view=agent' : '/'))
    return
  }
  window.dispatchEvent(new CustomEvent('aiur:guide-open', { detail: { slug, trigger:e.currentTarget } }))
}

const events = ['popstate','aiur:guide-selection','hashchange']
onMounted(() => {
  reflect()
  events.forEach(name => window.addEventListener(name, reflect))
})
watch(() => page.value.relativePath, () => reflect(), {flush:'post'})
onUnmounted(() => events.forEach(name => window.removeEventListener(name, reflect)))
</script>

<template>
  <div ref="nav" class="group-nav vp-raw">
    <h2>Components</h2>
    <a class="all" :href="withBase(agent ? '/?view=agent' : '/')" @click="visit($event, '')"
       :aria-current="browsing && !current ? 'page' : undefined">
      <span aria-hidden="true" v-html="glyph('squares-2x2',17)" />All
    </a>
    <section v-for="group in families" :key="group.id" :data-family="group.id">
      <button type="button" :aria-expanded="expanded === group.id" :aria-controls="'links-'+group.id"
        @click="expanded = expanded === group.id ? '' : group.id">
        <span aria-hidden="true" v-html="glyph(group.station.icon,17)" />
        {{ group.title }}<span class="chevron" aria-hidden="true" v-html="glyph('chevron-right',14)" />
      </button>
      <div v-show="expanded === group.id" :id="'links-'+group.id">
        <a v-for="row in group.groups" :key="row.slug" :href="guideLink(row.slug,agent,'group')"
           @click="visit($event,row.slug)" :aria-current="current === row.slug ? 'location' : undefined">
          <span aria-hidden="true" v-html="glyph(row.icon,16)" />{{ row.name }}
          <small v-if="row.members.length > 1" aria-hidden="true">{{ row.members.length }}</small>
        </a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.group-nav{border-top:1px solid var(--aiur-line);padding-top:15px}
h2{color:var(--vp-c-text-1);font:500 11px/1.5 var(--vp-font-family-mono);letter-spacing:.13em;text-transform:uppercase;margin:0 0 10px}
button,a{display:flex;align-items:center;gap:9px;color:var(--vp-c-text-2);text-align:left;border-radius:6px}
button,.all{font-size:14px;font-weight:560;min-height:38px;width:100%}
button span:first-child,button[aria-expanded=true],a span{color:var(--family);flex-shrink:0}
.chevron{margin-left:auto}
button[aria-expanded=true] .chevron{transform:rotate(90deg)}
a{padding:7px 4px 7px 15px;font-size:13px;line-height:1.4;min-height:34px}
.all{--family:var(--vp-c-brand-1);padding-left:0}
a small{margin-left:auto;border-radius:5px;background:color-mix(in srgb,var(--family) 10%,transparent);
 padding:1px 5px;color:var(--family);font-size:11px}
a[aria-current],a:hover,button:hover{color:var(--family)}
a[aria-current]{font-weight:650;background:color-mix(in srgb,var(--family) 10%,transparent)}
:is(a,button):focus-visible{outline:2px solid var(--vp-c-brand-1)}
@media(max-width:959px){a,button{min-height:44px}}
</style>
