<script setup lang="ts">
import { computed, defineAsyncComponent, h, onMounted, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'
import GuideHeading from './GuideHeading.vue'
import { referenceLink } from './guide-route'
import { useReadingMode } from './reading-mode'

const PullActivity = defineAsyncComponent({
  loader: () => import('./PullActivity.vue'),
  errorComponent: () => h('p', { role: 'alert' }, 'Saved PR activity unavailable. Reload to try again.'),
})
const VerifyDashboard = defineAsyncComponent({
  loader: () => import('./VerifyDashboard.vue'),
  errorComponent: () => h('p', { role: 'alert' }, 'Saved examples unavailable. Reload to try again.'),
})
const { agent } = useReadingMode()
let pagePath = ''
const example = ref('')
const dashboard = computed(() => example.value === '#dashboard')
const isPreview = (hash: string) => hash === '#dashboard' || hash === '#activity'
const activity = computed(() => example.value === '#activity')
const verification = computed(() => isVerify(example.value) ? example.value : '')
const lastBoard = ref('#build-order')
const lastVerify = ref('#verify')
const isVerify = (hash: string) => /^#verify(?:\?|$)/.test(hash)
const board = ref<HTMLIFrameElement>()
const src = ref('')
const valid = (hash: string) => /^#(dag|list|build)(\?|$)/.test(hash) && hash.length <= 1800

const isBoard = (hash: string) => !hash || hash === '#build-order' || valid(hash)

// Keep only one dashboard slot mounted. Each view restores its own selection.
function navigate() {
  if (location.pathname !== pagePath) return
  const hash = location.hash
  if (isPreview(hash) || isVerify(hash)) {
    example.value = hash
    if (isVerify(hash)) lastVerify.value = hash
    return
  }
  // Page anchors such as the keyboard skip target must leave a mounted view alone.
  if (!isBoard(hash) && (example.value || src.value)) return
  example.value = ''
  const route = valid(hash) ? hash : ''
  lastBoard.value = route || '#build-order'
  src.value = withBase('/build/index.html') + route
}

function saveProof(hash: string) {
  if (location.pathname !== pagePath || !verification.value || isBoard(location.hash) || isPreview(location.hash) || !isVerify(hash)) return
  // A saved choice updates the link without remounting or losing keyboard focus.
  lastVerify.value = hash
  if (location.hash !== hash) history.replaceState(history.state, '', hash)
}

function remember(event: MessageEvent) {
  if (location.pathname !== pagePath || example.value || isPreview(location.hash) || isVerify(location.hash)) return
  if (!board.value || event.source !== board.value.contentWindow || event.origin !== location.origin) return
  const value = event.data
  if (value?.type !== 'aiur-build-view' || typeof value.hash !== 'string' || !valid(value.hash)) return
  lastBoard.value = value.hash
  if (location.hash !== value.hash) history.replaceState(history.state, '', value.hash)
}

onMounted(() => {
  pagePath = location.pathname
  window.addEventListener('message', remember)
  window.addEventListener('hashchange', navigate)
  window.addEventListener('popstate', navigate)
  navigate()
})
onBeforeUnmount(() => {
  window.removeEventListener('message', remember)
  window.removeEventListener('hashchange', navigate)
  window.removeEventListener('popstate', navigate)
})
</script>

<template>
  <main class="guide-page build-example vp-raw">
    <div class="dashboard-header">
      <GuideHeading id="build-order" :title="dashboard ? 'Dashboard' : verification ? 'Verify' : activity ? 'PR activity' : 'Build Order'" status="Dashboard example">
        <p v-if="dashboard"><a class="compare" href="#list">All tickets</a> · Sample agents, chat and usage. <a class="compare" :href="withBase('/v1/legacy#comparison')">Compare V0 and V1</a>.</p>
        <p v-else-if="verification">Compare a saved rule with a weaker version and see where it breaks. <a class="compare" :href="referenceLink('/v1/verified', 'verified', agent)">Checks by component</a></p>
        <p v-else-if="activity">Hourly merges and open pull requests on <code>v1</code>, including drafts and follow-up fixes.</p>
        <p v-else class="plan-links"><a class="compare" :href="withBase('/v1/legacy#comparison')">Compare V0 and V1</a></p>
      </GuideHeading>
      <nav aria-label="Dashboard views">
        <a :href="lastBoard" :aria-current="!example ? 'page' : undefined">Build Order</a>
        <a id="dashboard" href="#dashboard" :aria-current="dashboard ? 'page' : undefined">Dashboard</a>
        <a id="activity" href="#activity" :aria-current="activity ? 'page' : undefined">PR activity</a>
        <a id="verify" :href="lastVerify" :aria-current="verification ? 'page' : undefined">Verify</a>
      </nav>
    </div>
    <p v-if="agent && verification" class="agent-notes">
      Check the current PR attempt separately. These examples describe earlier revisions.
    </p>
    <p v-else-if="agent && dashboard" class="agent-notes">
      Inspect the linked issues and PRs for evidence. Chat, gateway status, worker progress and allowances are local examples.
    </p>
    <p v-else-if="agent && activity" class="agent-notes">
      A PR can improve completed work. Check the issue before counting a merge as a finished ticket.
    </p>
    <p v-else-if="agent" class="agent-notes">
      Read the <a :href="withBase('/build/snapshot.json')" target="_blank" rel="noopener">saved graph and status snapshot</a>.
      Check the issue and current PR before acting. An open ticket grants no permission to start or merge.
    </p>
    <VerifyDashboard v-if="verification" :key="verification" :fragment="verification" @save="saveProof" />
    <PullActivity v-else-if="activity" />
    <template v-else-if="dashboard">
      <iframe title="Aiur Dashboard with the V1 rewrite" src="/dashboard/" referrerpolicy="no-referrer" />
      <div class="audit-links">
        <a href="/dashboard/" target="_blank" rel="noopener">Open dashboard ↗</a>
        <a :href="withBase('/v1/legacy#comparison')">V0 comparison</a>
      </div>
      <aside class="case" aria-labelledby="real-pickup">
        <h2 id="real-pickup">How Aiur built this</h2>
        <p>Aiur prepared two branches and workspaces from the same build. Replaying setup created no extra assignments, branches or comments. A lead handled publishing and worker handoff.</p>
        <div>
          <a href="https://github.com/aiur-team/aiur/issues/10122#issuecomment-8153852127">Tickets #10122</a> →
          <a href="https://github.com/aiur-team/aiur/pull/10127">PR #10127</a>
        </div>
        <div>
          <a href="https://github.com/aiur-team/aiur/issues/10123#issuecomment-8153859578">Dashboard #10123</a> →
          <a href="https://github.com/aiur-team/aiur/pull/10128">PR #10128</a>
        </div>
        <a href="https://github.com/aiur-team/aiur/blob/1b55e3546f5c88527a39357f55caa20446f679c5/docs/research/2026-12-27-v0-outcomes/maintainers.md#second-pickup">Read the test notes ↗</a>
      </aside>
    </template>
    <iframe v-else-if="src" ref="board" class="ticket-board" title="Aiur V1 build dashboard" :src="src" />
    <noscript>JavaScript is required for the dashboard. <a href="https://github.com/aiur-team/aiur/tree/v1">Read the V1 plan.</a></noscript>
  </main>
</template>

<style scoped>
.compare{color:var(--vp-c-brand-1);text-decoration:underline;text-underline-offset:3px}
.build-example{max-width:1550px;padding:clamp(16px,2vw,30px) clamp(10px,2.25vw,38px) 20px}
.dashboard-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.dashboard-header nav{display:flex;flex:none;gap:3px;background:var(--vp-c-bg-soft);padding:4px;
  border:1px solid var(--vp-c-divider);border-radius:12px}
.dashboard-header nav a{display:grid;align-items:center;padding:0 14px;min-height:38px;font-size:.9rem;
  font-weight:600;border-radius:8px;color:var(--vp-c-text-2);scroll-margin-top:120px}
.dashboard-header a:hover{color:var(--vp-c-text-1)}
.dashboard-header nav a[aria-current]{background:var(--vp-c-brand-soft);color:var(--vp-c-brand-1)}
.dashboard-header a:focus-visible{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
@media(max-width:1160px){
  .dashboard-header{flex-direction:column-reverse}
  .dashboard-header nav{width:100%}
  .dashboard-header nav a{flex:1 0 auto;justify-content:center;min-height:44px;padding:0 6px;font-size:clamp(.79rem,3.8vw,.9rem)}
}
@media(min-width:720px) and (max-height:550px){
  .build-example{padding-top:8px}
  .dashboard-header:has(.plan-links){flex-direction:row;align-items:center;gap:.6rem;margin-bottom:8px}
  .dashboard-header:has(.plan-links) nav{width:auto}
  .dashboard-header:has(.plan-links) :deep(.guide-heading){margin:0}
  .dashboard-header:has(.plan-links) :deep(.guide-heading h1){font-size:1.36rem}
  .dashboard-header:has(.plan-links) :deep(.guide-heading span){display:none}
  .dashboard-header .plan-links{margin:0;font-size:.82rem}
}
@media(max-width:540px){
  .dashboard-header{gap:9px}
  .dashboard-header nav{gap:0;padding:3px}
  .dashboard-header nav a{font-size:clamp(.76rem,3.6vw,.88rem);padding:0 3px;min-height:40px}
  .dashboard-header :deep(.guide-heading){width:100%;margin-bottom:12px}
  .dashboard-header :deep(.guide-heading:has(.plan-links)){display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.35rem}
  .dashboard-header :deep(.guide-heading h1){font-size:1.45rem}
  .dashboard-header :deep(.guide-heading span){display:none}
  .dashboard-header .plan-links{margin:0;font-size:.84rem}
}
@media(max-width:345px){
  .build-example{padding-top:8px}
  .dashboard-header{gap:6px}
  .dashboard-header :deep(.guide-heading){margin-bottom:8px}
  .dashboard-header nav a{font-size:.73rem}
  .dashboard-header :deep(.guide-heading h1){font-size:1.25rem}
}
.audit-links{display:flex;align-items:center;gap:10px 24px;flex-wrap:wrap;margin:12px 0;font-size:.94rem;color:var(--vp-c-brand-1)}
.audit-links a:hover,.case a:hover{text-decoration:underline}
.case{margin:24px 0 12px;padding:clamp(14px,2vw,24px);background:var(--vp-c-bg-soft);border-radius:14px;
  display:flex;flex-wrap:wrap;gap:12px 26px;color:var(--vp-c-text-2);font-size:.95rem;line-height:1.6}
.case h2,.case p{margin:0;flex:1 0 100%;min-width:0}
.case h2{font-size:1.15rem;color:var(--vp-c-text-1);font-weight:650}
.case p{max-width:76ch;margin-right:calc(100% - min(76ch,100%))}
.case a{color:var(--vp-c-brand-1);font-weight:550}
.build-example iframe{display:block;width:100%;height:max(650px,calc(100dvh - 245px));border-radius:14px;
  border:1px solid var(--vp-c-divider);background:var(--vp-c-bg-soft)}
/* Keep the ticket drawer below the docs navigation even at the end of a zoomed page. */
.ticket-board{max-height:max(160px,calc(100svh - var(--vp-nav-height,64px) - 24px))}
.build-example :deep(.guide-heading>p){max-width:85ch}
.agent-notes{margin-bottom:1rem;color:var(--vp-c-text-2);font-size:.94rem}
.agent-notes a{color:var(--vp-c-brand-1)}
@media(max-width:650px){.build-example iframe{height:max(630px,calc(100svh - 115px))}}
</style>
