<script setup lang="ts">
import { glyph } from '../../src/home/glyphs.js'
defineProps<{ actors: string[], messages: string[], icon: string }>()
const from = [0, 1, 2, 1]
const to = [1, 2, 1, 0]
</script>

<template>
  <figure class="sequence" aria-label="UML sequence diagram">
    <figcaption>UML sequence <span>Example interaction</span></figcaption>
    <div class="diagram">
      <div v-for="(actor,i) in actors" :key="i" class="lifeline" :style="{ gridColumn: i+1 }" aria-hidden="true">
        <div><span v-html="glyph(['user-circle',icon,'cube'][i],21)" />{{ actor }}</div>
      </div>
      <ol>
        <li v-for="(message,i) in messages" :key="i" :class="{ reply:i>1, peer:i===1||i===2 }">
          <span class="sr-only">{{ actors[from[i]] }} to {{ actors[to[i]] }}. </span>
          <span class="payload">{{ message }}</span>
        </li>
      </ol>
    </div>
  </figure>
</template>

<style scoped>
.sequence { margin:22px 0 24px; border:1px solid var(--aiur-line); border-radius:14px; overflow:hidden; container-type:inline-size; }
.sequence figcaption { display:flex; justify-content:space-between; gap:6px; padding:10px 16px;
  font:600 11px/1.4 var(--vp-font-family-mono); text-transform:uppercase; letter-spacing:.05em;
  color:var(--vp-c-text-2); border-bottom:1px solid var(--aiur-line); }
.diagram { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); grid-template-rows:76px auto; padding:18px 0 22px;
  --paper:var(--vp-c-bg-soft); background:radial-gradient(var(--aiur-line) .7px,transparent .9px) 0 0/13px 13px,var(--paper); }
.lifeline { display:flex; flex-direction:column; align-items:center; grid-row:1 / span 2; }
.lifeline div { display:flex; flex-direction:column; justify-content:center; align-items:center;
  gap:4px; height:76px; text-align:center; width:90%; padding:0 5px; border-radius:9px; background:var(--vp-c-bg);
  border:1px solid var(--aiur-line); color:var(--vp-c-text-1); font-size:14px; font-weight:600; line-height:1.2; }
.lifeline:nth-child(2) div { border-color:var(--vp-c-brand-1); background:var(--vp-button-brand-bg); color:#fff; }
.lifeline:after { content:""; flex:1; border-left:1px dashed var(--vp-c-text-2); opacity:.6; }
.lifeline:nth-child(2):after { width:7px; background:var(--vp-c-brand-soft); border:1px solid var(--vp-c-brand-1); border-top:0; }
.sequence ol { grid-area:2 / 1 / 3 / -1; padding:0 0 14px; margin:0; list-style:none; z-index:1; }
.sequence li { display:flex; width:33.333%; margin:0 0 0 16.667%; box-sizing:border-box; color:var(--vp-c-brand-1);
  min-height:51px; justify-content:center; align-items:end; position:relative; padding:10px 3px 4px;
  font-size:13px; line-height:1.3; text-align:center; border-bottom:2px solid currentColor; }
.sequence li.peer { margin-left:50%; }
.sequence li.reply { color:var(--vp-c-text-2); border-bottom-style:dashed; }
.sequence li:after { content:""; position:absolute; bottom:-6px; right:-1px; border:5px solid transparent;
  border-right:none; border-left:9px solid currentColor; }
.sequence li.reply:after { right:auto; left:-1px; transform:rotate(180deg); }
.payload { background:var(--paper); padding:1px 2px; font-weight:550; color:var(--vp-c-text-1); }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
@container(max-width:445px) {
  .sequence figcaption {font-size:10px;padding:9px}
  .lifeline div {font-size:12px;padding:0 3px; height:82px}
  .diagram {grid-template-rows:82px auto}
  .sequence li {font-size:12px;min-height:58px}
}
</style>
