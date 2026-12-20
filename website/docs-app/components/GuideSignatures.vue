<script setup lang="ts">
import { computed } from 'vue'
import type { PublicGuide } from '../scripts/usage'
import GuideTopic from './GuideTopic.vue'

type Reference = Pick<PublicGuide, 'referenceKind' | 'referenceNote' | 'calls'>
const props = defineProps<{ guide: Reference, aliases?: string[], account?: boolean }>()
const callable = computed(() => props.guide.referenceKind === 'call')
const optional = computed(() => props.guide.calls.some(c => c.signature.includes('?')))
const names = computed(() => props.guide.calls.map(c => c.name).join(', '))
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
              :hint="callable ? names : 'Proposed flow'" :aliases="account ? [] : ['api-reference', ...(aliases ?? [])]">
    <p class="reference-note">{{ guide.referenceNote }}<template v-if="optional"> A <code>?</code> marks an optional field.</template></p>
    <section v-for="call in guide.calls" :key="call.name" class="call-reference" :aria-label="call.name">
      <details class="call-shape" :data-section="call.anchor">
        <summary :id="call.anchor">
          <code>{{ call.name }}<template v-if="callable">(…)</template></code>
          <span>{{ call.summary }}</span>
          <small>{{ callable ? 'Full signature' : 'Full example' }}</small>
        </summary>
        <pre><code>{{ display(call.signature) }}</code></pre>
      </details>
      <div class="call-fields">
        <div v-for="[group, title] in groups" :key="group">
          <h3>{{ title }}</h3>
          <dl>
            <div v-for="[key, type, help] in call[group]" :key="key">
              <dt>
                <code v-if="key !== 'result'">{{ key }}:</code>
                <span>{{ fieldType(type) }}</span>
              </dt>
              <dd>{{ help }}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  </GuideTopic>
</template>

<style>
.user-guide .agent-reference .reference-note{color:var(--quiet);font-size:.86rem;margin-bottom:12px}
.user-guide .agent-reference .reference-note code{padding:0 4px}
.user-guide .call-reference{
 margin:0;border:var(--hairline);border-radius:12px;min-width:0;overflow-wrap:anywhere
}
.user-guide .call-reference+.call-reference{margin-top:14px}
.user-guide .call-shape{margin:0;background:var(--shade);border-radius:11px 11px 0 0}
.user-guide .call-shape>summary{
 min-height:48px;padding:12px 15px;display:grid;grid-template-columns:auto 1fr auto auto;gap:12px;
 font-size:.91rem;font-weight:510;line-height:1.45
}
.user-guide .call-shape small{color:var(--quiet);font-size:.8rem}
.user-guide .agent-reference .call-reference code{
 padding:0;background:none;border:0;font-size:.83rem;line-height:1.48
}
.user-guide .agent-reference .call-shape summary code{color:var(--family);font-weight:640}
.user-guide .call-shape pre{white-space:pre-wrap;margin:0;padding:12px 15px;border-top:var(--hairline)}
.user-guide .agent-reference .call-shape pre code{white-space:pre-wrap;line-height:1.7}
.user-guide .call-fields{
 display:grid;grid-template-columns:repeat(2,minmax(0,1fr));padding:15px;gap:20px
}
.user-guide .call-fields dl{margin:0;display:grid;gap:11px}
.user-guide .call-fields dt{display:flex;gap:3px 6px;align-items:baseline;flex-wrap:wrap}
.user-guide .call-fields dt span{font:.77rem/1.5 var(--vp-font-family-mono);color:var(--tone)}
.user-guide .call-fields dd{color:var(--quiet);font-size:.89rem;line-height:1.45;margin:2px 0 0}
@container(max-width:710px){
 .user-guide .call-shape>summary{grid-template-columns:1fr auto auto;gap:6px 10px}
 .user-guide .call-shape summary span{grid-area:2/1/3/-1}
}
@container(max-width:580px){
 .user-guide .call-fields{grid-template-columns:minmax(0,1fr)}
}
@container(max-width:370px){
 .user-guide .call-shape>summary{grid-template-columns:1fr auto;padding:11px}
 .user-guide .call-shape small{grid-area:3/1/4/-1}
 .user-guide .call-shape pre,.user-guide .call-fields{padding:11px}
}
</style>
