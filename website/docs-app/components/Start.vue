<script setup lang="ts">
import { withBase } from 'vitepress'
import GuideMap from './GuideMap.vue'
import { data } from './directory.data'

const first = data.rows.find(r => r.reviewRank === 1)!
</script>

<template>
  <header class="intro">
    <div class="label"><i></i> Aiur V1 &nbsp; / &nbsp; Design preview</div>
    <h1 id="overview">Component guide</h1>
    <p>Start with a prompt. See where an agent needs context, when a ticket helps and what counts as delivery.</p>
    <div class="actions">
      <VPButton theme="brand" text="Get started" href="/v1/quick-start" />
      <VPButton theme="alt" text="All components" href="/components/" />
      <a id="plan" :href="withBase('/components/'+first.slug)">Review in build order →</a>
      <a class="legacy" :href="withBase('/v0/')">V0 docs →</a>
    </div>
  </header>

  <GuideMap />
</template>

<style scoped>
.intro { padding: 0 0 22px; }
.label { font: 600 12px/1.5 var(--vp-font-family-mono); color: var(--vp-c-text-2); }
.label { letter-spacing: .08em; text-transform: uppercase; }
.intro .label { color: var(--vp-c-brand-1); }
.label i { display:inline-block; width: 8px; height:8px; background:currentColor; border-radius:2px; }
.intro h1 { font:400 clamp(30px,4.2vw,53px)/1.14 Bungee,sans-serif; letter-spacing: -.025em; margin:16px 0; }
.intro p { font-size:18px; line-height:1.5; max-width:610px; color:var(--vp-c-text-2); }
.actions { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-top:18px; }
.intro .actions :deep(.VPButton) { text-decoration:none; }
.intro .legacy {font-size:14px; margin-left:4px}
.actions a {font-size:14px}
@media(max-width:700px) {
  .intro p{font-size:16px}
  .actions{gap:8px}
}
</style>
