<script setup lang="ts">
import { guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import { glyph } from '../../src/home/glyphs.js'
import architecture from '../../diagrams/group-runner/group-runner.architecture.json'
import { data as icons } from './runner-icons.data'
import { data } from './directory.data'

const { agent } = useReadingMode()
defineProps<{compact?: boolean}>()
const emit = defineEmits<{select: [slug: string]}>()

// Component nodes use their guide slugs. The inline view rearranges the
// Archify connections for narrow screens without changing their direction.
const nodes = new Map(architecture.components.map(node => [node.id,node]))
const inputs = ['group-skills','client','group-tickets']
const runner = 'group-runner'
const lanes = [...inputs,runner,'reserve','bind','session','recover'].map(id => {
  const node = nodes.get(id)!
  const owner = data.rows.find(row => row.slug === id)
  const input = inputs.includes(id)
  const peer = id === 'session' ? 'bind' : runner
  const edges = architecture.connections.filter(e =>
    (e.from === id && e.to === peer) || (e.to === id && e.from === peer))
    .map(e => ({...e, reverse: input ? e.to === id : e.from === id}))
  return { ...node, owner, input, edges, link: owner && !node.emphasis ? owner.slug : undefined }
})
function select(event: MouseEvent, slug?: string) {
  if (!slug) return
  event.preventDefault()
  emit('select',slug)
}
</script>

<template>
  <div v-if="compact" class="runner-diagrams compact">
    <figure class="architecture vp-raw">
      <figcaption class="bar"><strong>{{ architecture.meta.title }}</strong><small>Optional</small></figcaption>
      <div class="network">
        <div v-for="n in lanes" :key="n.id" class="lane" :class="{input:n.input}" :data-node-id="n.id">
          <component :is="n.link ? 'a' : 'div'" class="node" :href="n.link ? guideLink(n.link,agent) : undefined" :data-family="n.owner?.family"
            :aria-label="n.link ? n.label : undefined" :aria-description="n.link ? n.explanation : undefined"
            :aria-current="n.emphasis ? 'true' : undefined" @click.left.exact="select($event,n.link)">
            <span class="head">
              <span v-if="n.owner" aria-hidden="true" v-html="glyph(n.owner.icon,20)"/>
              <svg v-else aria-hidden="true" viewBox="0 0 16 16" width="20" height="20"
                fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"
                v-html="icons[n.icon]" />
              <b>{{ n.label }}</b>
            </span>
            <span class="sub">{{ n.sublabel }}</span>
          </component>
          <div v-if="n.edges.length" class="edges">
            <span v-for="edge in n.edges" :key="edge.id" class="edge" :class="[edge.variant,{reverse:edge.reverse}]"
              :data-edge-from="edge.from" :data-edge-to="edge.to" role="img"
              :aria-label="(edge.variant === 'dashed' ? 'Optional ' : '') + edge.label + ' from ' + nodes.get(edge.from)?.label + ' to ' + nodes.get(edge.to)?.label">
              <span>{{ edge.label }}</span>
            </span>
          </div>
        </div>
      </div>
    </figure>
  </div>
</template>

<style scoped src="../../src/home/families.css"></style>
<style scoped>
.runner-diagrams { container-type:inline-size; }
.runner-diagrams figure {
  margin: 12px 0;
  border: 1px solid var(--aiur-line);
  border-radius: 14px;
  overflow: hidden;
}
.runner-diagrams a { text-decoration: none; }
.runner-diagrams a:focus-visible { outline: 3px solid var(--vp-c-brand-1); outline-offset: 2px; }
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 14px;
  line-height: 1.45;
  border-bottom: 1px solid var(--aiur-line);
}
.bar strong { color: var(--vp-c-text-1); }
.bar small {display:flex;align-items:center;gap:5px;color:var(--vp-c-text-2);font-size:12px}
.bar small::before {content:"";width:18px;border-top:1.5px dashed}
.network {
  --wire:var(--vp-c-brand-1);
  --canvas:linear-gradient(var(--vp-c-bg-soft),var(--vp-c-bg-soft)),var(--vp-c-bg);
  display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr) minmax(0,1fr);
  column-gap:clamp(8px,2cqw,20px);padding:clamp(10px,2cqw,20px);
  background:radial-gradient(var(--aiur-line) .7px,transparent 1px) 0 0/15px 15px,var(--canvas);
  text-align:center;line-height:1.3;
}
.lane {display:flex;flex-direction:column-reverse;min-width:0}
.lane.input {flex-direction:column}
.lane[data-node-id=group-runner] {grid-column:1/-1}
.lane[data-node-id=session] {grid-area:4/2}
.network .node {
  --tone:var(--family,var(--vp-c-brand-1));
  flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:4px;padding:10px 6px;min-width:0;overflow-wrap:anywhere;
  color:var(--vp-c-text-1);background:var(--vp-c-bg);border-radius:10px;
  border:1px solid color-mix(in srgb,var(--tone) 45%,var(--aiur-line));
}
.head {display:flex;align-items:center;justify-content:center;gap:4px 6px;flex-wrap:wrap;font-size:clamp(14px,2cqw,16px)}
.head span,.head svg {display:flex;flex:none;color:var(--tone)}
.sub {color:color-mix(in srgb,var(--vp-c-text-1) 30%,var(--vp-c-text-2));font-size:clamp(13px,1.7cqw,14px);text-wrap:balance}
.network .node[aria-current] {flex-direction:row;flex-wrap:wrap;gap:6px 16px;
  background:color-mix(in srgb,var(--tone) 11%,var(--vp-c-bg));border-color:var(--tone)}
.node[aria-current] .head {font-size:17px}
.network a:hover,.network a:focus-visible {color:var(--tone);border-color:var(--tone)}
.network a b {text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--tone) 60%,transparent);text-underline-offset:3px}
.edges {display:flex;min-height:58px}
.edge {position:relative;flex:1;display:grid;place-items:center;font-size:clamp(12px,1.6cqw,13px);font-weight:550}
.edge.default,.edge.dashed {--wire:var(--vp-c-text-2)}
.edge::before,.edge::after {content:"";position:absolute;color:var(--wire)}
.edge::before {height:100%;border-left:1.5px solid}
.edge.dashed::before {border-left-style:dashed}
.edge::after {bottom:0;border:5px solid transparent;border-top:7px solid;border-bottom:0}
.edge.reverse::after {top:0;bottom:auto;transform:rotate(180deg)}
.edge span {position:relative;padding:2px 3px;background:var(--canvas);text-wrap:balance}
@container (max-width:560px) {
  .network {display:flex;flex-direction:column}
  .lane,.lane.input {position:relative;display:grid;grid-template-columns:56% 44%;padding-block:4px}
  .lane[data-node-id=group-runner] {display:flex;padding:0}
  .lane[data-node-id=session] {display:flex;align-items:flex-end;padding-top:0}
  /* Leave both vertical arrows over the session card inside narrow disclosures. */
  .lane[data-node-id=session] .node {width:min(100%,max(56%,128px))}
  .lane[data-node-id=session] .edges {width:min(100%,max(65%,160px))}
  .lane:not([data-node-id=group-runner])::before {content:"";position:absolute;inset:0 auto 0 0;border-left:1.5px solid var(--wire)}
  .lane.input::before {left:auto;right:0}
  .lane:first-child::before {top:50%}
  .lane:last-child::before {bottom:50%}
  .lane:not(.input,[data-node-id=session]) {grid-template-columns:44% 56%}
  .lane:not(.input,[data-node-id=session]) .edges {order:-1}
  .lane:not([data-node-id=session]) .edges {flex-direction:column;min-height:70px}
  .lane:not([data-node-id=session]) .edge::before {height:0;width:100%;border:0;border-top:1.5px solid}
  .lane:not([data-node-id=session]) .edge.dashed::before {border-top-style:dashed}
  .lane:not([data-node-id=session]) .edge::after {inset:auto 0 auto auto;transform:rotate(-90deg)}
  .lane:not([data-node-id=session]) .edge.reverse::after {inset:auto auto auto 0;transform:rotate(90deg)}
  .lane:not([data-node-id=session]) .edge span {margin-inline:11px}
  .network .node {padding:8px 5px}
  .bar {padding:8px}
}
</style>
