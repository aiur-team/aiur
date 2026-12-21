<script setup lang="ts">
import { computed } from 'vue'
import { data } from './directory.data'
import GuideTopic from './GuideTopic.vue'

const props = defineProps<{ slugs: readonly string[] }>()
const plans = computed(() => props.slugs.map(slug => data.plans[slug]))
const count = computed(() => plans.value.reduce((n, plan) => n + plan.issues.length, 0))
</script>

<template>
  <GuideTopic section="tickets-and-specs" title="Tickets &amp; specs"
              :hint="count + (count === 1 ? ' ticket' : ' tickets') + ' on GitHub'">
    <section v-for="plan in plans" :key="plan.spec" class="ticket-group" :aria-label="plan.name">
      <h3>{{ plan.name }}
        <a :href="plan.spec" target="_blank" rel="noopener noreferrer"
           :aria-label="plan.name + ' specification'">Read spec</a>
      </h3>
      <ul>
        <li v-for="issue in plan.issues" :key="issue.number">
          <a :href="issue.url" target="_blank" rel="noopener noreferrer">
            <span>#{{ issue.number }}</span>{{ issue.title }}
          </a>
        </li>
      </ul>
    </section>
  </GuideTopic>
</template>

<style scoped>
.ticket-group+.ticket-group{margin-top:14px}
.ticket-group h3{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px}
.ticket-group h3 a{margin-left:auto;padding:6px 0}
.ticket-group ul{list-style:none;padding:0}
.ticket-group li a{display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:baseline;
  padding:7px 0;color:var(--vp-c-text-1);font-size:.91rem;overflow-wrap:anywhere}
.ticket-group li a:hover{text-decoration:underline;text-underline-offset:3px}
.ticket-group li span{font:560 .8rem var(--vp-font-family-mono);color:var(--family)}
</style>
