<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRouter, withBase } from 'vitepress'
import { data } from './journeys.data'
import { useReadingMode } from './reading-mode'
import { glyph } from '../../src/home/glyphs.js'
import GuideHeading from './GuideHeading.vue'
import JourneyStep from './JourneyStep.vue'
import '../../src/home/families.css'
import '../../src/home/spectrum.css'
import './journey.css'

const {routes, tools, activities, owners} = data
const {agent}=useReadingMode()
const selected=ref(0)
const route=computed(()=>routes[selected.value])
const firstStep=computed(()=>route.value.id==='full' ? 0 : 1)
const expanded=ref<string[]>([])
const tabs=ref<HTMLButtonElement[]>([])
const labels=['Plan, build and release','Change an existing feature','Read only']
const guide=(id:string) => withBase(id==='donate' ? '/donate'+(agent.value?'?view=agent':'') :
  '/?group='+encodeURIComponent(id)+(agent.value?'&view=agent':'')+'#component-detail')

function remember(newRoute=false) {
  const url=new URL(location.href)
  if (selected.value===0) url.searchParams.delete('route')
  else url.searchParams.set('route',route.value.id)
  url.hash=expanded.value.at(-1)??''
  if (newRoute) history.pushState(history.state,'',url)
  else history.replaceState(history.state,'',url)
}

function choose(index:number) {
  if (index===selected.value) return
  selected.value=index
  expanded.value=[]
  remember(true)
}

function key(event:KeyboardEvent) {
  const i=selected.value, n=routes.length
  const targets:Record<string,number>={Home:0, End:n-1, ArrowRight:(i+1)%n, ArrowLeft:(i+n-1)%n}
  if (!Object.hasOwn(targets,event.key)) return
  event.preventDefault()
  choose(targets[event.key])
  tabs.value[selected.value]?.focus({preventScroll:true})
}

function toggle(id:string) {
  const active=expanded.value
  expanded.value=active.includes(id) ? active.filter(key=>key!==id) : [...active,id]
  remember()
}

async function restore() {
  const url=new URL(location.href)
  const id=url.hash.slice(1)
  const match=routes.findIndex(r=>r.steps.some(s=>s.id===id))
  const requested=routes.findIndex(r=>r.id===url.searchParams.get('route'))
  selected.value=match>=0 ? match : Math.max(requested,0)
  expanded.value=match>=0?[id]:[]
  if (match<0) return
  await nextTick()
  document.getElementById(id)?.scrollIntoView({block:'start'})
}
// Enter on a local search result uses router.go, which updates history
// without firing hashchange when the destination is another step here.
const router=useRouter()
const previous=router.onAfterRouteChange
async function fromSearch(href:string) {
  await previous?.(href)
  if(router.onAfterRouteChange===fromSearch) await restore()
}
onMounted(()=>{
  router.onAfterRouteChange=fromSearch
  restore()
  window.addEventListener('popstate',restore)
  window.addEventListener('hashchange',restore)
})
onUnmounted(()=>{
  if(router.onAfterRouteChange===fromSearch) router.onAfterRouteChange=previous
  window.removeEventListener('popstate',restore)
  window.removeEventListener('hashchange',restore)
})
</script>

<template>
  <main class="guide-page journey vp-raw">
    <GuideHeading id="overview" title="How Aiur works" status="V1 plan">
      <p>Aiur is a collection of modular, open-source components. Most work independently.
        <strong>Together they form a software factory.</strong></p>
      <p>Coordinate agents across computers and see where they need your input. Follow a request through these examples.</p>
    </GuideHeading>
    <section class="scenario-card" aria-label="Factory examples">
      <div class="route-tabs" role="tablist" aria-label="Example requests">
        <button v-for="(item,i) of routes" :key="item.id" ref="tabs" :id="'tab-'+item.id" role="tab"
          type="button" :aria-selected="i===selected" :tabindex="i===selected?0:-1" aria-controls="route"
          @click="choose(i)" @keydown="key">{{ item.tab }}</button>
      </div>
      <div id="route" role="tabpanel" :aria-labelledby="'tab-'+route.id" :key="route.id">
        <div class="route-prompt">
          <span>Prompt</span>
          <p>“{{ route.prompt }}”</p>
          <small>{{ labels[selected] }}</small>
        </div>
        <ol class="route-track" :start="firstStep">
          <li v-for="(step,i) of route.steps" :key="step.id" :id="step.id" class="stage"
              :class="{expanded:expanded.includes(step.id)}">
            <div class="step-front">
              <h2>
                <button class="step-toggle" type="button" :aria-expanded="expanded.includes(step.id)"
                    :aria-label="`Step ${firstStep+i}. ${step.title}. ${step.result}`"
                    :aria-controls="'scene-'+step.id" @click="toggle(step.id)">
                  <span aria-hidden="true" class="stage-number">{{ firstStep+i }}</span>
                  <span class="heading-text">{{ step.title }}<small>{{ step.result }}</small></span>
                  <span class="disclosure" aria-hidden="true" v-html="glyph('chevron-down',16)" />
                </button>
              </h2>
              <div class="tool-lane">
                <a v-for="[slug,hint,optional] of step.tools" :key="slug" :href="guide(slug)" :title="hint"
                  :id="`chip-${step.id}-${slug}`"
                  :data-family="tools[slug].family" :aria-description="optional?'Optional. '+hint:hint"
                  class="tool-chip" :class="{ aiurSpectrum: slug === 'aiur' }">
                  <span aria-hidden="true" v-html="glyph(tools[slug].icon,16)" />{{ tools[slug].name }}
                </a>
              </div>
            </div>
            <div class="slide" :id="'scene-'+step.id" :inert="!expanded.includes(step.id)">
              <div>
                <JourneyStep :step="step" :activity="activities[step.id]" :recoveries="data.recoveries[step.id]" :components="tools"
                               :owners="owners" :agent="agent" :guide="guide" />
              </div>
            </div>
          </li>
        </ol>
      </div>
    </section>
  </main>
</template>
