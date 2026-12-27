---
title: Aiur V0
description: Compare the original Aiur factory with the V1 components under development.
layout: page
---
<script setup>
import GuideHeading from '../components/GuideHeading.vue'

const workflows = [
  ['Start work', 'An agent picked up an issue and opened an isolated workspace.', 'A missing prerequisite list holds the affected step. An empty list lets it proceed. The live Runner pilot is still on hold.'],

  ['Follow a build', 'Switch between Kanban, List, Timeline, Build Order and Gantt. Chat with a worker from its ticket.', 'Saved builds exercise the views. Live progress, replies after a reconnect and clearing data on access loss still need a full test.'],

  ['Recover a message', 'A delivery receipt could record a failed or superseded message.', 'A queued message stays unconfirmed until the intended worker reads it. An uncertain send keeps its original route.'],

  ['Connect a machine', 'Tailscale offered private dashboard access. Cloudflare Tunnel could receive GitHub webhooks.', 'The local checks cover access rules. Remote setup and reconnection still need an end-to-end check.'],
]
</script>

<main class="guide-page short-guide">
  <GuideHeading id="aiur-v0" title="Aiur V0">
    <p>Aiur V0 turns issues into pull requests. It runs agents in isolated workspaces and shows their progress, checks and reviews in a dashboard.</p>
    <p>V1 is rebuilding those workflows as components you can use independently. Keep using the V0 guides for existing projects.</p>
  </GuideHeading>
  <div class="guide-actions">
    <VPButton theme="brand" text="V0 documentation" href="/v0/" />
    <VPButton theme="alt" text="V1 components" href="/" />
  </div>
  <section class="comparison" aria-labelledby="comparison">
    <h2 id="comparison">V0 and V1 compared</h2>
    <p>Build Order counts the original implementation tickets. Follow-up work to recover V0 features sits outside that count.</p>
    <div class="head" aria-hidden="true"><span>Workflow</span><span>V0</span><span>V1 in progress</span></div>
    <article v-for="[label, original, current] of workflows" :key="label">
      <h3>{{ label }}</h3>
      <p><strong>V0</strong>{{ original }}</p>
      <p><strong>V1 in progress</strong>{{ current }}</p>
    </article>
  </section>
</main>

<style scoped>
.comparison{container-type:inline-size;margin-top:36px;max-width:980px}
.comparison h2{font:650 1.4rem/1.25 var(--vp-font-family-base);letter-spacing:-.02em;scroll-margin-top:88px}
.comparison p{margin:0;max-width:72ch;color:var(--vp-c-text-2);line-height:1.5}
.comparison>p{margin:8px 0 20px}
.comparison .head,.comparison article{display:grid;grid-template-columns:1.2fr 2.2fr 2.7fr;gap:18px;padding:16px 0;border-top:1px solid var(--vp-c-divider)}
.comparison .head,.comparison strong{color:var(--vp-c-text-2);font-size:.85rem;font-weight:600}
.comparison article h3{font:600 1rem/1.5 var(--vp-font-family-base)}
.comparison strong{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
@container (max-width:660px){
  .comparison .head{display:none}
  .comparison article{grid-template-columns:minmax(0,1fr);gap:10px}
  .comparison strong{display:block;position:static;clip-path:none;width:auto;height:auto;margin-bottom:2px;color:var(--vp-c-brand-1)}
}
</style>
