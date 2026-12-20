<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
const props = defineProps<{ component: string, actors: string[], messages: string[], icon: string }>()
const source = computed(() => withBase('/diagrams/examples/' + props.component + '.svg'))
const path = [0, 1, 2, 1, 0]
</script>

<template>
  <figure class="sequence" :aria-label="actors[1] + ' example'">
    <a :href="source" target="_blank" rel="noopener"
       :aria-label="'Open the full-size ' + actors[1] + ' sequence (new tab)'">
      <span class="bar">
        <strong><span aria-hidden="true" v-html="glyph(icon,20)" />{{ actors[1] }}</strong>
        <span>Open full size <span aria-hidden="true">↗&#xfe0e;</span></span>
      </span>
      <img :src="source" loading="lazy" :width="component === 'BO-50' ? 1414 : 1396" height="750"
           :alt="'Sequence from ' + actors[0] + ' through ' + actors[1] + ' to ' + actors[2] + ' and back. Steps below.'" />
    </a>
    <figcaption>
      <details>
        <summary>Read the four steps</summary>
        <ol>
          <li v-for="(message, i) in messages" :key="i">
            <span>{{ actors[path[i]] }} <span aria-hidden="true">→</span><span class="sr-only"> to </span> {{ actors[path[i+1]] }}</span>
            {{ message }}
          </li>
        </ol>
      </details>
    </figcaption>
  </figure>
</template>

<style scoped>
.sequence { margin:22px 0 24px; border:1px solid var(--aiur-line); border-radius:14px; overflow:hidden; }
.sequence a { display:block; text-decoration:none; }
.sequence a:focus-visible, summary:focus-visible { outline:3px solid var(--vp-c-brand-1); outline-offset:-3px; }
.bar, .bar strong { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.bar { justify-content:space-between; padding:12px 16px; font-size:14px; line-height:1.45; border-bottom:1px solid var(--aiur-line); }
.bar strong { color:var(--vp-c-text-1); }
.bar strong span { color:var(--vp-c-brand-1); display:flex; }
.bar > span { text-decoration:underline; text-underline-offset:3px; }
.sequence img { display:block; width:100%; height:auto; }
.sequence figcaption { font-size:14px; line-height:1.6; border-top:1px solid var(--aiur-line); }
.sequence summary { cursor:pointer; padding:12px 16px; font-weight:600; }
.sequence ol { margin:0 16px 16px; padding-left:22px; }
.sequence li > span { display:block; color:var(--vp-c-text-2); font-size:13px; }
.sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
</style>
