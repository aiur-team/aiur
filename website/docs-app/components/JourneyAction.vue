<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
import type { Action } from '../scripts/activities'
import type { ActivityContext } from './journeys.data'
import type { Artifact } from '../scripts/journeys'
import ActivityOutput from './ActivityOutput.vue'

const props=defineProps<{ action:Action, context:ActivityContext, optional:boolean, output?:Artifact, estimate?:number }>()
const tool=computed(()=>props.context.components[props.action.component])
const owner=computed(()=>props.context.owners[props.action.owner])
const reference=computed(()=>{
  const link=props.action.reference
  if (!link || link.startsWith('https://')) return link
  const [path,anchor]=link.split('#')
  const view=props.context.agent ? (path.includes('?')?'&':'?')+'view=agent' : ''
  return withBase(path)+view+'#'+anchor
})
// A role may issue a command, call code or load a skill. Its icon stays the same.
const invoker=computed(()=>{
  const {actor}=props.action
  if (['Creator','Owner'].includes(actor)) return {icon:'user-circle', type:'Human'}
  if (['System','Host','GitHub','Gateway A','Gateway B','Editor'].includes(actor))
    return {icon:'cpu-chip', type:'System'}
  return {icon:'agent', type:'Agent'}
})
const method=computed(()=>{
  if (props.action.kind==='CLI') return 'Command'
  return ['Agent','Human'].includes(props.action.kind) ? '' : props.action.kind
})
const label=computed(()=>{
  if (!reference.value) return
  const target=reference.value.startsWith('https://')?'GitHub issue':'reference'
  return method.value+' '+target+' for '+(props.action.via || props.action.title)
})
const subcomponent=computed(()=>{
  const name=owner.value
  if (!name || name===tool.value.name || (name==='Project Setup' && tool.value.name==='Setup')) return undefined
  return name
})
</script>

<template>
  <div class="activity" :data-family="tool.family" :data-component="action.component">
    <div class="action-row">
      <span class="action-node">
        <span class="action-actor" :class="{symbolOnly:action.actor===tool.name}" :data-invoker="invoker.type" :title="invoker.type">
          <span aria-hidden="true" v-html="glyph(invoker.icon,17)" />
          <span v-if="invoker.type!==action.actor" class="visually-hidden">{{ invoker.type }}, </span>
          <span v-if="action.actor!==tool.name">{{ action.actor }}</span>
        </span>
        <a class="action-tag" :class="{ aiurSpectrum: action.component === 'aiur' }"
            :href="context.guide(action.component)" :title="subcomponent"
            :aria-label="'Open '+tool.name+' guide'+(optional?' (optional)':'')">
          <span aria-hidden="true" v-html="glyph(tool.icon,15)" />
          {{ tool.name }}<sup v-if="optional" title="Optional in this example" aria-hidden="true">*</sup>
        </a>
      </span>
      <span class="action-title">{{ action.title }}</span>
      <component v-if="method" class="action-method" :is="reference?'a':'span'"
          :href="reference" :aria-label="label">
        <span class="action-kind">{{ method }}</span>
        <code v-if="action.via"><template v-for="(word,i) in action.via.split(' ')" :key="i">{{ i ? ' ' : '' }}<span>{{ word }}</span></template></code>
      </component>
    </div>
    <p v-if="context.agent" class="action-context">{{ action.detail }}</p>
    <div v-if="estimate !== undefined" class="event-estimate">
      <span>Ticket progress</span>
      <progress max="100" :value="estimate" :aria-label="action.title" />
      <strong>{{ estimate }}%</strong>
    </div>
    <ActivityOutput v-if="output" :matrix="output" />
  </div>
</template>

<style scoped>
.event-estimate{display:flex;align-items:center;gap:10px;padding:0 12px 9px;line-height:1.4;color:var(--subtle);font-size:.77rem}
.event-estimate progress{appearance:none;flex:1;min-width:24px;width:0;height:6px;overflow:hidden;border:0;border-radius:5px;background:var(--divider);color:var(--brand)}
.event-estimate progress::-webkit-progress-bar{background:transparent}
.event-estimate progress::-webkit-progress-value{background:var(--brand);border-radius:5px}
.event-estimate progress::-moz-progress-bar{background:var(--brand);border-radius:5px}
.event-estimate strong{font-variant-numeric:tabular-nums;font-weight:600;color:var(--brand)}
</style>
