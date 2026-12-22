<script setup lang="ts">
import { computed } from 'vue'
import type { PublicGuide } from '../scripts/usage'
import GuideTopic from './GuideTopic.vue'
import { useReadingMode } from './reading-mode'

type Reference = Pick<PublicGuide, 'referenceKind' | 'referenceNote' | 'calls'>
const props = defineProps<{ guide: Reference, aliases?: string[], account?: boolean }>()
const { agent } = useReadingMode()
const callable = computed(() => props.guide.referenceKind === 'call')
const optional = computed(() => props.guide.calls.some(c => [...c.inputs, ...c.outputs].some(([key]) => key.endsWith('?'))))
const groups = [['inputs', 'Inputs'], ['outputs', 'Returns']] as const
const fieldType = (value: string) => value.replace(/([:,])\s*/g, '$1 ').replace(/\s*\|\s*/g, ' | ')

// Format the sketch for reading. Preserve parameters, nested types and failure alternatives.
function display(signature: string) {
  return fieldType(signature).replace(' -> ', '\n→ ').replace(' and reports ', '\nand reports ')
}
</script>

<template>
  <GuideTopic :section="account ? 'account-examples' : 'signatures'"
              :title="account ? 'Account skill examples' : callable ? 'Function reference' : 'Inputs and outputs'"
              :aliases="account ? [] : ['api-reference', ...(aliases ?? [])]">
    <p class="reference-note">
      <template v-if="agent">{{ guide.referenceNote }}</template>
      <template v-else>{{ callable ? 'Proposed API.' : 'Proposed ' + guide.referenceKind + ' workflow.' }}</template>
      <template v-if="optional">{{ ' ' }}<code>?</code> marks optional fields.</template>
    </p>
    <section v-for="call in guide.calls" :key="call.name" class="call-reference" :aria-label="call.name">
      <details class="call-shape" :data-section="call.anchor">
        <summary :id="call.anchor">
          <code :id="call.name === 'mountActivityViews' ? 'signature-mountBuildActivity' : undefined">{{ call.name }}<template v-if="callable">(…)</template></code>
          <small>{{ callable ? 'Full signature' : 'Full example' }}</small>
        </summary>
        <pre><code>{{ display(call.signature) }}</code></pre>
      </details>
      <p class="call-purpose">{{ call.summary }}</p>
      <div class="call-fields">
        <div v-for="[group, title] in groups" :key="group">
          <h3>{{ title }}</h3>
          <ul role="list">
            <li v-for="[key, type, help] in call[group]" :key="key">
              <code><template v-if="key !== 'result'">{{ key }}: </template><span>{{ fieldType(type) }}</span></code>
              <span class="field-help">{{ help }}</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </GuideTopic>
</template>

<style>
.user-guide .agent-reference .reference-note{color:var(--quiet);font-size:.83rem;margin-bottom:5px}
.user-guide .agent-reference .reference-note code{padding:0 4px}
.user-guide .call-reference{
 display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2.15fr);align-items:start;
 gap:5px 18px;min-width:0;overflow-wrap:anywhere
}
.user-guide .call-reference+.call-reference{margin-top:11px;border-top:var(--hairline);padding-top:5px}
.user-guide .call-shape{grid-column:1/-1;margin:0;min-width:0}
.user-guide .call-shape>summary{
 display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;
 min-height:36px;line-height:1.35
}
.user-guide .call-shape small{color:var(--quiet);font-size:.8rem}
.user-guide .call-purpose{font-size:.89rem;text-wrap:pretty}
.user-guide .agent-reference .call-reference code{
 display:inline;padding:0;background:none;border:0;font-size:.8rem;line-height:1.5;white-space:normal
}
.user-guide .agent-reference .call-shape summary code{font-size:.89rem;color:var(--family);font-weight:640}
.user-guide .call-shape pre{margin:2px 0 7px;padding:10px 12px;border-radius:8px;background:var(--shade)}
.user-guide .call-shape pre,.user-guide .agent-reference .call-shape pre code{white-space:pre-wrap;overflow-wrap:anywhere}
.user-guide .call-fields{
 display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px
}
.user-guide .call-fields ul{padding:0;margin:0;list-style:none}
.user-guide .call-fields li{font-size:.83rem}
.user-guide .call-fields code span{color:var(--tone)}
.user-guide .field-help{display:block;color:var(--quiet);line-height:1.4}
.user-guide .call-shape:not([open])~.call-fields .field-help{display:none}
.user-guide .call-shape[open]~.call-fields li+li{margin-top:6px}
@container(max-width:670px){
 .user-guide .call-reference{grid-template-columns:minmax(0,1fr)}
 .user-guide .call-fields{margin-top:4px}
}
@container(max-width:440px){
 .user-guide .call-fields{grid-template-columns:minmax(0,1fr)}
 .user-guide .call-fields>div{display:grid;grid-template-columns:4rem minmax(0,1fr);gap:6px;align-items:baseline}
}
@container(max-width:315px){
 .user-guide .call-shape>summary{grid-template-columns:minmax(0,1fr) auto;gap:0;padding-block:5px}
 .user-guide .call-shape small{grid-column:1}
 .user-guide .call-shape>summary::after{grid-area:1/2/3/3}
}
</style>
