<script setup lang="ts">
import { withBase } from 'vitepress'
import { groupFor } from './guide-route'
import GuideMap from './GuideMap.vue'
import { data } from './directory.data'
import { useReadingMode } from './reading-mode'

const { agent } = useReadingMode()
const first = data.rows.find(r => r.reviewRank === 1)!
</script>

<template>
  <GuideMap v-slot="{ link, follow }">
    <header class="intro">
      <div class="label"><i></i> Aiur V1 &nbsp; / &nbsp; Preview</div>
      <h1 id="overview">Component guide</h1>
      <div class="actions">
        <VPButton theme="brand" text="Get started" href="/v1/quick-start" />
        <VPButton theme="alt" text="All components" href="/components/" />
        <VPButton theme="alt" text="All skills" href="/v1/skills" />
        <a id="plan" class="vp-raw" :href="link(first.slug)" @click="follow($event, first.slug)">Start with {{ groupFor.get(first.slug)?.name }} →</a>
        <a class="legacy" :href="withBase('/v0/')">V0 docs →</a>
      </div>
      <nav v-if="agent" aria-label="Agent resources" class="resources">
        <a :href="withBase('/components.json')">Component index (JSON)</a>
        <a :href="withBase('/components/matrix')">Implementation matrix</a>
        <a :href="withBase('/components/graph')">Dependency graph</a>
      </nav>
    </header>
  </GuideMap>
</template>

<style scoped>
.intro {padding-bottom:22px}
.label {font:600 12px/1.5 var(--vp-font-family-mono); color:var(--vp-c-brand-1); letter-spacing:.08em; text-transform:uppercase}
.label i {display:inline-block; width:8px; height:8px; background:currentColor; border-radius:2px}
.intro h1 {font:400 clamp(30px,4.2vw,53px)/1.14 Bungee,sans-serif; letter-spacing:-.025em; margin:16px 0}
.actions {display:flex; align-items:center; gap:8px 14px; flex-wrap:wrap}
.intro .actions :deep(.VPButton) {text-decoration:none}
.actions a {font-size:14px}
.resources{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:14px;font-size:14px}
</style>
