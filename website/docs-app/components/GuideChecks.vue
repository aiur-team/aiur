<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import type { PublicGuide } from '../scripts/usage'
import { data } from './directory.data'
import GuideTopic from './GuideTopic.vue'

type Tool = Pick<PublicGuide, 'slug' | 'name' | 'checks'>
const props = defineProps<{ tools: readonly Tool[] }>()
const hasFormal = computed(() => props.tools.some(t => t.checks.when))
</script>

<template>
  <GuideTopic section="checks" title="Checks" :hint="hasFormal ? 'Formal options' : 'Test plan'">
    <p v-if="hasFormal" class="links-note">A formal check takes the assumptions as given. Test the implementation separately.</p>
    <section v-for="{ slug, name, checks } in tools" :key="slug" :aria-label="name + ' checks'" class="check-plan">
      <h3 v-if="tools.length > 1">{{ name }}</h3>
      <dl class="guide-fields">
        <div><dt>Rule</dt><dd>{{ checks.rule }}</dd></div>
        <div><dt>Input → output</dt><dd>{{ checks.model }}</dd></div>
        <div><dt>Assumption</dt><dd>{{ checks.assumes }}</dd></div>
        <div><dt>Direct test</dt><dd>{{ checks.boundary }}</dd></div>
        <div v-if="checks.when">
          <dt>Optional {{ checks.method === 'TLC' ? 'TLA+ with TLC' : checks.method }}</dt>
          <dd>{{ checks.when }}</dd>
        </div>
      </dl>
    </section>
    <dl v-if="hasFormal" class="guide-fields project-check">
      <div>
        <dt>Other projects</dt>
        <dd>
          <a :href="withBase(data.formal.topic)">Plan a check for your own code</a>
          <p>Proposed skill <code>{{ data.formal.name }}</code></p>
        </dd>
      </div>
    </dl>
  </GuideTopic>
</template>

<style scoped>
.user-guide .links-note{margin-bottom:12px}
.check-plan + .check-plan,.user-guide .project-check{border-top:var(--hairline);padding-top:12px;margin-top:12px}
.check-plan dt,.project-check dt{font-weight:570;color:var(--quiet);font-size:.85rem}
</style>
