<script setup lang="ts">
import { withBase } from 'vitepress'

const diagrams = [
  {
    type: 'architecture',
    title: 'Agent Runner architecture',
    size: [1214, 497],
    alt: 'A Node example calls Agent Runner directly. Skill Manager can provide a role. Ticket Handling joins only for coordinated work.',
    caption: 'The Node example (#9064) delegates a failing test without opening a ticket. Reserving the attempt (#9061) launches nothing. Before sharing private context, check for missing tools and unexpected permissions, including an inherited writer. The simulated session must receive the role before its first turn (#9062).'
  },
  {
    type: 'sequence',
    title: 'Recovery after a disconnect',
    size: [920, 758],
    alt: 'After the caller disconnects, a second process reads the original attempt. An uncertain result never triggers a second launch.',
    caption: 'After event 4, recoverAttempt (#9063) returns event 5 once even if it arrives twice. Check the saved answer, exit and output file separately. A status reader cannot inherit the worker’s access. This example uses a simulated provider. Live recovery remains unverified.'
  }
]
const source = (type: string) => withBase('/diagrams/group-runner/group-runner.' + type + '.svg')
</script>

<template>
  <div class="runner-diagrams">
    <figure v-for="diagram in diagrams" :key="diagram.type">
      <a :href="source(diagram.type)" target="_blank" rel="noopener"
         :aria-label="'Open full size · ' + diagram.title + ' (new tab)'">
        <span class="bar">
          <strong>{{ diagram.title }}</strong>
          <span>Open full size <span aria-hidden="true">↗&#xfe0e;</span></span>
        </span>
        <img :src="source(diagram.type)" :alt="diagram.alt" loading="lazy"
             :width="diagram.size[0]" :height="diagram.size[1]" />
      </a>
      <figcaption>{{ diagram.caption }}</figcaption>
    </figure>
  </div>
</template>

<style scoped>
.runner-diagrams figure {
  margin: 20px 0;
  border: 1px solid var(--aiur-line);
  border-radius: 14px;
  overflow: hidden;
}
.runner-diagrams a { display: block; text-decoration: none; }
.runner-diagrams a:focus-visible { outline: 3px solid var(--vp-c-brand-1); outline-offset: -3px; }
.bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  font-size: 14px;
  line-height: 1.45;
  border-bottom: 1px solid var(--aiur-line);
}
.bar strong { color: var(--vp-c-text-1); }
.bar > span { text-decoration: underline; text-underline-offset: 3px; }
.runner-diagrams img { display: block; width: 100%; height: auto; }
.runner-diagrams figcaption {
  padding: 12px 16px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
  border-top: 1px solid var(--aiur-line);
}
</style>
