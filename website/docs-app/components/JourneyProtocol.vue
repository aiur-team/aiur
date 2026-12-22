<script setup lang="ts">
import { computed } from 'vue'
import type { Stage } from './journeys.data'
import { lineGradient } from '../../src/home/dependencies.js'

const props=defineProps<{step:Stage}>()
// Use Archify sequence participants and directed messages. Text remains in HTML
// so narrow columns can grow without scaling down a fixed SVG canvas.
const sequence=computed(()=>{
  const participants=props.step.participants.map((label,i)=>({id:'actor-'+i,label}))
  const messages=props.step.messages.map(([source,target,label],i)=>({
    id:props.step.id+'-message-'+i, from:participants[source], to:participants[target], label,
    left:Math.min(source,target), span:Math.abs(source-target), reversed:source>target
  }))
  return {participants,messages}
})
</script>

<template>
  <figure class="protocol" :aria-label="step.title+' message sequence'">
    <div class="actors" aria-hidden="true">
      <b v-for="person in sequence.participants" :key="person.id">{{ person.label }}</b>
    </div>
    <ol role="list">
      <li class="packet" v-for="(message,i) of sequence.messages" :key="message.id"
          :style="{'--start':message.left,'--span':message.span,'--index':i}"
          :data-from="message.from.id" :data-to="message.to.id">
        <span class="packet-label">
          <span class="sr-only">{{ message.from.label }} to {{ message.to.label }}. </span>
          {{ message.label }}
        </span>
        <span aria-hidden="true" :class="['wire',{reverse:message.reversed}]">
          <svg viewBox="0 0 100 8" preserveAspectRatio="none">
            <defs v-html="lineGradient(0,4,100,4,message.id,'out',false)" />
            <path d="M0 4H100" :stroke="'url(#'+message.id+')'" vector-effect="non-scaling-stroke" />
            <path d="M0 4H100" class="signal" pathLength="100" stroke="currentColor" vector-effect="non-scaling-stroke"/>
          </svg>
        </span>
      </li>
    </ol>
  </figure>
</template>

<style scoped>
.protocol {--lane:var(--vp-c-bg);font-size:.84rem;line-height:1.35;margin:0;isolation:isolate;
  padding:12px clamp(4px,1.2vw,18px) 14px;border:1px solid var(--vp-c-divider);border-radius:12px;background:var(--lane)}
.actors{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));text-align:center;align-items:stretch}
.actors b{display:flex;align-items:center;justify-content:center;font-weight:610;border-radius:7px;
  margin:0 4px;padding:7px 2px;background:var(--vp-c-bg-soft);color:var(--vp-c-text-1);overflow-wrap:anywhere}
.actors b:nth-child(2){background:var(--vp-c-brand-soft);color:var(--vp-c-brand-1)}
.protocol ol{position:relative;margin:0;padding:6px 0 0;list-style:none}
.protocol ol::before{position:absolute;inset:0 auto 0 calc(100% / 6);width:calc(200% / 3);
  border-inline:1px dashed var(--vp-c-divider);content:"";z-index:-1}
.protocol ol::after{position:absolute;inset:0 auto 0 50%;border-left:1px dashed var(--vp-c-divider);content:"";z-index:-1}
.packet{position:relative;padding-block:6px 4px;line-height:1.32;color:var(--vp-c-text-1)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;
  clip-path:inset(50%);overflow:hidden;white-space:nowrap}
.packet-label {width:max-content;max-width:65%;position:relative;display:block;
  left:calc((.5 + var(--start) + var(--span) * .5) * 100% / 3);transform:translateX(-50%);
  overflow-wrap:anywhere;padding:1px 5px;text-align:center;background:var(--lane)}
.wire{position:relative;display:block;margin-left:calc((.5 + var(--start)) * 100% / 3);
  width:calc(var(--span) * 100% / 3);height:10px;color:var(--vp-c-brand-1)}
.reverse{transform:scaleX(-1)}
.wire::before,.wire::after{position:absolute;content:"";top:50%}
.wire::before{left:-2px;width:5px;height:5px;transform:translateY(-50%);border-radius:50%;background:currentColor;opacity:.7}
.wire::after{right:0;width:6px;height:6px;border:solid currentColor;border-width:1.5px 1.5px 0 0;
  transform:translateY(-50%) rotate(45deg)}
.wire svg{width:100%;height:100%;stroke-width:1.25}
.signal{opacity:0;stroke-width:2.5;stroke-dasharray:14 100}
@keyframes carry{0%{opacity:0;stroke-dashoffset:14}15%,75%{opacity:1}100%{opacity:0;stroke-dashoffset:-100}}
@media (prefers-reduced-motion:no-preference){
  .expanded .signal{animation:carry .9s ease-in-out calc(.21s + var(--index) * .6s) 1 both}
}
@media (max-width:540px){.protocol{font-size:.78rem}.actors b{margin:0 2px}}
</style>
