<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
import { data } from './architecture.data'
import { useReadingMode } from './reading-mode'
import { guideLink } from './guide-route'
import { data as directory } from './directory.data'
import './review-tones.css'
import './guide-diagram.css'

const props = defineProps<{
  slug:string, tools?:{slug:string, name:string}[], focus?:{slug:string, name:string, call?:{anchor:string, name:string}}
}>()
const emit = defineEmits<{select:[slug:string]}>()
const { agent } = useReadingMode()
const members = computed(()=>new Map(props.tools?.map(t=>[t.slug,t])))
const symbols = new Map(directory.rows.map(t=>[t.slug,t.icon]))
function open(event:MouseEvent, id:string) {
  if (members.value.has(id)) {
    event.preventDefault()
    emit('select',id)
  }
}
// The approved design keeps its color as it moves through each guide.
const samples: Record<string, Record<string,string>> = {
  workflows:{mock:'B', prototype:'B'}, artifacts:{approved:'B'}, ui:{'mock-a':'A','mock-b':'B'},
  request:{review:'AB'}
}
const graph = computed(() => data[props.slug])

// Row boundaries are real grid gaps. A link always ends at its neighbor,
// even if a longer label wraps or the system font changes after first paint.
const lanes = computed(() => {
  const {rows, links} = graph.value
  const nodes = new Map(rows.flat().map(n=>[n.id,n] as const))
  return rows.map((row,i) => {
    const edges = links.flatMap(link=>{
      const a = nodes.get(link.from)!, b = nodes.get(link.to)!
      if (Math.min(a.row,b.row)!==i) return []
      const across = a.row===b.row
      const reverse = across ? a.col>b.col : a.row>b.row
      const variant = link.variant || 'default'
      const from = (a.col+.5)/rows[a.row].length
      const to = (b.col+.5)/rows[b.row].length
      const start = rows[a.row].length===1 ? .5+(to-.5)*.44 : from
      const end = rows[b.row].length===1 ? .5+(from-.5)*.44 : to
      const x = start*600, y = end*600
      const d = across ? (reverse?'M24 5H5':'M0 5H19')
        : reverse ? 'M'+x+' 26C'+x+' 7 '+y+' 19 '+y+' 5'
        : 'M'+x+' 0C'+x+' 19 '+y+' 7 '+y+' 21'
      return [{ key:a.id+'-'+b.id, across, reverse, variant, d, delay:link.delay+'ms',
        tip: end*100+'%', col:Math.min(a.col,b.col), text:a.label+' → '+b.label+'. '+link.label }]
    })
    return { row, edges }
  })
})
// The illustration settles while reading. Let a second look replay it.
function replay(event:PointerEvent | FocusEvent) {
  const figure = event.currentTarget as HTMLElement
  if (!figure.getAnimations || typeof CSSAnimation==='undefined') return
  const pulses = figure.getAnimations({subtree:true}).filter(a=>a instanceof CSSAnimation && a.animationName==='map-handoff')
  if (pulses.every(a=>a.playState==='finished')) for (const a of pulses) a.play()
}
</script>

<template>
  <figure class="guide-diagram" @pointerenter="replay" @focusin="replay" :data-diagram="slug" :aria-label="graph.title">
    <figcaption>
      <strong>{{ graph.title }}</strong>
      <a v-if="slug === 'dashboard' || slug === 'group-build-order'"
         :href="withBase('/v1/build-order'+(agent?'?view=agent':''))">
        View Aiur’s build
      </a>
      <a v-if="graph.stage" :href="withBase('/v1/overview'+(agent?'?view=agent':'')+'#'+graph.stage.id)"
         :aria-label="'Full factory, '+graph.stage.title">
        {{ graph.stage.title }}<span aria-hidden="true" v-html="glyph('arrow-top-right-on-square',13)" />
      </a>
    </figcaption>
    <div class="map-board">
      <template v-for="({row, edges}, i) in lanes" :key="i">
        <div class="map-rank" :data-count="row.length" :style="{ '--slots':row.length }">
          <component v-for="n in row" :key="n.id" class="map-point"
               :is="members.has(n.id) ? 'a' : 'div'"
               :href="members.has(n.id) ? guideLink(n.id,agent) : undefined"
               :aria-label="members.has(n.id) ? [n.label,n.sublabel,n.tag,'Read '+members.get(n.id)?.name].filter(Boolean).join('. ') : undefined"
               @click.left.exact="open($event,n.id)"
               :data-symbol="n.icon" :data-point="n.id"
               :class="{ 'is-key':focus ? focus.slug===n.id : n.emphasis }">
            <span v-if="samples[slug]?.[n.id]" class="sample-pair" aria-hidden="true">
              <i v-for="tone of samples[slug][n.id]" :key="tone" :class="'tone-'+tone">
                <span v-if="n.id==='prototype'" v-html="glyph('window',18)" />
                <template v-else>{{ tone }}</template>
              </i>
            </span>
            <span v-else class="point-symbol" aria-hidden="true" v-html="glyph(n.id==='aiur'?'aiur':(symbols.get(n.id) ?? n.symbol),18)" />
            <span class="point-copy">
              <strong>{{ n.label }}</strong>
              <span>{{ n.sublabel }}</span>
            </span>
            <b v-if="n.tag" class="point-value">
              {{ n.tag }}
              <span v-if="slug==='budget'" class="credit-bar" aria-hidden="true">
                <i v-for="c in Number(n.tag.split('/')[1])" :key="c" :class="{filled:c<=parseInt(n.tag)}" />
              </span>
              <span v-if="slug==='history'" class="report-bar" aria-hidden="true"><i :style="{width:n.tag}"/></span>
            </b>
          </component>
          <div v-for="edge in edges.filter(e=>e.across)" :key="edge.key" class="map-arrow horizontal"
               :class="[edge.variant,{reverse:edge.reverse}]"
               :style="{left: 'calc((100% + var(--channel)) * '+(edge.col+1)/row.length+' - var(--channel) / 2)'}" aria-hidden="true">
            <svg viewBox="0 0 24 10" preserveAspectRatio="none">
              <path :d="edge.d" />
              <path v-if="edge.variant!=='dashed'" :d="edge.d" pathLength="100" class="pulse" :style="{animationDelay:edge.delay}" />
            </svg>
            <i/>
          </div>
        </div>
        <div v-if="i<lanes.length-1" class="map-gap" aria-hidden="true">
          <div v-for="edge in edges.filter(e=>!e.across)" :key="edge.key" class="map-arrow vertical"
               :class="[edge.variant,{reverse:edge.reverse}]">
            <svg viewBox="0 0 600 26" preserveAspectRatio="none">
              <path :d="edge.d" />
              <path v-if="edge.variant!=='dashed'" :d="edge.d" pathLength="100" class="pulse" :style="{animationDelay:edge.delay}" />
            </svg>
            <i :style="{left:edge.tip}" />
          </div>
        </div>
      </template>
    </div>
    <a v-if="focus?.call" :href="'#'+focus.call.anchor" class="map-focus">
      <span>{{ focus.name }}</span> <code>{{ focus.call.name }}</code>
    </a>
    <ul class="map-transcript">
      <li v-for="e in lanes.flatMap(l=>l.edges)" :key="e.key">{{ e.text }}</li>
    </ul>
  </figure>
</template>
