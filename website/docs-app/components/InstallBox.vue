<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { initCommand } from 'aiur-style'
import 'aiur-style/css/tabs.css'
import 'aiur-style/css/button.css'
import 'aiur-style/css/command.css'
import { glyph } from '../../src/home/glyphs.js'
import { data } from './directory.data'

// Groups preview the lead tool. A proposed name never grants permission to
// install it. Keep unavailable commands out of HTML, the clipboard and search.
const props = defineProps<{ slug: string }>()
const existing: Record<string,string> = {
  'shared-contracts':'@aiur/contracts', 'ui-kit':'aiur-style', 'cli':'aiur-cli',
  'build-activity-board':'@aiur/build-activity', 'ticket-details':'@aiur/ticket-detail',
  'conversation-widget':'@aiur/conversation'
}
const name = existing[props.slug] ?? '@aiur/' + props.slug.replace(/^(group|aiur)-/,'')
const managers = ['npm','bun','pnpm','yarn']
const rust = data.rust.includes(props.slug)
if (rust) managers.push('Cargo')
const live = props.slug === 'donate'
const prompt = 'Help build Aiur with my spare tokens. Follow https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md\nConfirm my limits first. With my permission, verify a fresh v1 checkout and run the estimate with my private usage file.\nnode components/donate/donate.mjs preview < ~/usage.json\nAsk before starting work or opening a draft PR.'
const box = ref<HTMLElement>()
let command: ReturnType<typeof initCommand> | undefined
onMounted(() => {
  if (live && box.value) command = initCommand(box.value)
})
onBeforeUnmount(() => command?.destroy())
</script>

<template>
  <div class="installation">
    <div ref="box" class="aiur-command vp-raw" :class="{'aiur-command--soon':!live}"
        :aria-disabled="!live || undefined" :data-aiur-kind="live ? 'prompt' : undefined">
      <div class="aiur-tabs" role="tablist" aria-label="Get started">
        <button id="install-prompt" role="tab" class="aiur-tab" type="button" aria-selected="true"
           data-pm="prompt" data-aiur-kind="prompt" :data-aiur-text="live ? prompt : undefined"
           aria-controls="install-row" :disabled="!live">Prompt</button>
        <div class="managers" role="presentation">
          <button v-for="pm in managers" :key="pm" type="button" class="aiur-tab" role="tab" :data-pm="pm.toLowerCase()"
            :id="'install-'+pm" aria-selected="false" aria-controls="install-row" disabled>{{ pm }}</button>
          <span v-if="live" class="aiur-command__soon">Coming soon</span>
        </div>
      </div>
      <div id="install-row" role="tabpanel" aria-labelledby="install-prompt"
           class="aiur-command__row" :inert="!live" :aria-hidden="!live || undefined">
        <span class="aiur-command__text">{{ live ? prompt : name + (rust ? ' / aiur-'+slug : '') }}</span>
        <button type="button" class="aiur-command__copy aiur-button aiur-button--ghost"
          :disabled="!live" aria-label="Copy prompt">
          <span aria-hidden="true" v-html="glyph('clipboard',19)"></span>
          <span aria-hidden="true" v-html="glyph('check',19)"></span>
        </button>
      </div>
      <span v-if="!live" class="aiur-command__soon">Coming soon</span>
      <span v-else role="status" aria-live="polite"></span>
    </div>
    <a v-if="live" href="/docs/donate/agent.md" target="_self">Read the agent instructions</a>
  </div>
</template>

<style scoped>
.installation{margin:12px 0 18px;min-width:0;line-height:1.4}
.aiur-command{display:flex;width:100%;overflow:hidden;border:var(--hairline);background:var(--shade);border-radius:12px}
.aiur-tabs{flex-wrap:nowrap;border-bottom:var(--hairline)}
.managers{display:flex;flex:4;position:relative;min-width:0}
.aiur-tabs .aiur-tab{font:540 .8rem/1.2 var(--vp-font-family-mono);padding:10px 4px;min-width:0}
.aiur-tabs .aiur-tab:first-child[aria-selected=true]{flex:1.3}
.aiur-command__row{font:400 .845rem/1.52 var(--vp-font-family-mono);padding:12px 10px 12px 16px;gap:8px}
.aiur-command__text{white-space:pre-wrap;text-wrap:pretty;user-select:text}
.aiur-command__copy.aiur-button{display:grid;place-items:center;height:40px;width:40px;color:var(--quiet)}
.aiur-command__copy.aiur-button:hover,.aiur-command__copy.is-copied{color:var(--vp-c-brand-1);background:var(--shade)}
.aiur-command__copy:not(.is-copied) span+span,.aiur-command__copy.is-copied span:first-child{display:none}
.aiur-command__soon{font:600 .8rem/1.2 var(--vp-font-family-base);color:var(--vp-c-text-1);
 background:var(--vp-c-bg);border:var(--hairline);box-shadow:0 2px 12px #0001}
.aiur-command--soon :is(.aiur-tabs,.aiur-command__row),.aiur-command:not(.aiur-command--soon) .managers button{
 filter:blur(3.5px);opacity:.68;pointer-events:none;user-select:none}
.aiur-command--soon{contain:paint}
.aiur-command--soon .aiur-command__text{user-select:none}
.aiur-command--soon .aiur-command__row{padding-block:4px}
.installation a{display:inline-block;color:var(--vp-c-brand-1);font-size:.82rem;padding-top:7px}
.installation a:hover{text-decoration:underline}
.installation [role=status]{position:absolute;right:14px;bottom:3px;font-size:.74rem;color:var(--quiet)}
@container(max-width:440px){
 .aiur-command__row{font-size:.8rem;align-items:flex-start;padding:12px 4px 12px 10px;gap:3px}
 .aiur-command__copy.aiur-button{margin-top:-5px}
 .aiur-tabs .aiur-tab{font-size:.71rem;padding-inline:1px}
}
</style>
