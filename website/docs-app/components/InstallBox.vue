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
const available = ref(live)
let command: ReturnType<typeof initCommand> | undefined
function syncPreview() {
  if (!box.value) return
  const selected = box.value.querySelector('[role=tab][aria-selected=true]')
  if (selected) box.value.querySelector('[role=tabpanel]')?.setAttribute('aria-labelledby',selected.id)
  available.value = live && box.value.dataset.aiurKind === 'prompt'
}
onMounted(() => {
  if (box.value) command = initCommand(box.value)
})
onBeforeUnmount(() => command?.destroy())
</script>

<template>
  <div class="installation" :class="{'installation--donate':live}">
    <div ref="box" class="aiur-command vp-raw" @aiur:layoutchange="syncPreview">
      <div class="aiur-tabs" role="tablist" aria-label="Get started">
        <button id="install-prompt" role="tab" class="aiur-tab" type="button" aria-selected="true"
           data-pm="prompt" data-aiur-kind="prompt" :data-aiur-text="live ? prompt : name"
           aria-controls="install-row">Prompt</button>
        <button v-for="pm in managers" :key="pm" type="button" class="aiur-tab" role="tab" :data-pm="pm.toLowerCase()"
          :id="'install-'+pm" aria-selected="false" aria-controls="install-row" tabindex="-1"
          :data-aiur-text="pm === 'Cargo' ? 'aiur-'+slug : name">{{ pm }}</button>
      </div>
      <div id="install-row" role="tabpanel" aria-labelledby="install-prompt" :class="{pending:!available}">
        <div class="aiur-command__row" :inert="!available" :aria-hidden="!available || undefined">
          <span class="aiur-command__text">{{ live ? prompt : name }}</span>
          <button type="button" class="aiur-command__copy aiur-button aiur-button--ghost"
            :disabled="!available" aria-label="Copy prompt">
            <span aria-hidden="true" v-html="glyph('clipboard',19)"></span>
            <span aria-hidden="true" v-html="glyph('check',19)"></span>
          </button>
        </div>
        <span v-if="!available" class="aiur-command__soon">Coming soon</span>
        <span role="status" aria-live="polite"></span>
      </div>
    </div>
    <a v-if="live" href="/docs/donate/agent.md" target="_self">Read the agent instructions</a>
  </div>
</template>

<style scoped>
.installation{min-width:0;line-height:1.4}
.aiur-command{display:flex;width:100%;overflow:hidden;border:var(--hairline);background:var(--shade);border-radius:12px}
.aiur-tabs{flex-wrap:nowrap;border-bottom:var(--hairline)}
.aiur-tabs .aiur-tab{font:540 .78rem/1.2 var(--vp-font-family-mono);min-height:36px;padding:6px 2px;min-width:0;
 color:var(--quiet);border-color:var(--aiur-line)}
.aiur-tabs .aiur-tab:first-child{flex:1.42}
.aiur-tabs .aiur-tab[aria-selected=true]{color:var(--vp-c-text-1);background:var(--shade);box-shadow:inset 0 -2px var(--family)}
.aiur-tabs .aiur-tab:hover{color:var(--vp-c-text-1);background:var(--shade)}
.aiur-tabs .aiur-tab:focus-visible{outline-offset:-3px}
[role=tabpanel]{position:relative;isolation:isolate;overflow:hidden}
.aiur-command__row{font:400 .8rem/1.52 var(--vp-font-family-mono);padding:12px 7px 14px 14px;gap:5px;align-items:flex-start}
.aiur-command__text{white-space:pre-wrap;text-wrap:pretty;user-select:text}
.aiur-command__copy.aiur-button{display:grid;place-items:center;height:38px;width:38px;margin-top:-6px;color:var(--quiet)}
.aiur-command__copy.aiur-button:hover,.aiur-command__copy.is-copied{color:var(--vp-c-brand-1);background:var(--shade)}
.aiur-command__copy:not(.is-copied) span+span,.aiur-command__copy.is-copied span:first-child{display:none}
.pending{background:#1a2433}
.pending .aiur-command__row{height:48px;align-items:center;padding-block:0;filter:blur(5px);opacity:.37;pointer-events:none}
.pending .aiur-command__text{user-select:none;white-space:nowrap;color:#bacde0}
.pending .aiur-command__copy{color:#b8d4ed;margin-top:0}
.pending .aiur-command__soon{background:none;color:white;padding:0;font:560 .84rem/1.4 var(--vp-font-family-base);letter-spacing:.01em}
.installation a{display:inline-block;color:var(--vp-c-brand-1);font-size:.82rem;padding-top:7px}
.installation a:hover{text-decoration:underline}
.installation [role=status]{position:absolute;right:14px;bottom:2px;font-size:.72rem;color:var(--quiet)}
@container(max-width:760px){
 .aiur-tabs .aiur-tab{font-size:.71rem;padding-inline:0}
}
@container(max-width:620px){
 .aiur-tabs .aiur-tab{min-height:42px}
}
</style>
