<script setup lang="ts">
import { computed } from 'vue'
import type { PublicGuide } from '../scripts/usage'
import { data } from './directory.data'
import { guideLink, type Group } from './guide-route'
import { useReadingMode } from './reading-mode'
import './walkthrough.css'

const props = defineProps<{ group: Group, guide?: PublicGuide }>()
const emit = defineEmits<{ select: [slug: string] }>()
const { agent } = useReadingMode()
const example = computed(() => data.walkthroughs[props.group.slug])
const focused = computed(() => props.guide && props.group.members.length > 1)
const steps = computed(() => focused.value
  ? example.value.steps.filter(s => s.tool === props.guide?.slug)
  : example.value.steps)

function jump(id: string) {
  const target = document.getElementById(id)
  if (!target) return
  for (const panel of target.closest('article')?.querySelectorAll('details') ?? []) {
    if (panel.contains(target)) panel.open = true
  }
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'center' })
}
</script>

<template>
  <section class="walkthrough" :data-example="group.slug" :class="{ focused }" aria-labelledby="example-task">
    <header>
      <span>{{ focused ? group.name + ' example' : 'Example' }}</span>
      <h2 id="example-task">{{ example.task }}</h2>
      <a v-if="focused" :href="guideLink(group.slug, agent, 'group')">Full {{ group.name }} flow</a>
    </header>

    <ol role="list">
      <li v-for="(step, index) in steps" :key="step.number" :data-step="step.number" :data-tool="step.tool">
        <div v-if="step.route && !focused" class="path-entry">{{ step.route }}</div>
        <div class="step-main" :id="'step-'+step.number" tabindex="-1">
          <div class="step-heading">
            <span v-if="!focused" class="step-number" aria-hidden="true">{{ step.number }}</span>
            <h3>{{ step.title }}</h3>
            <a v-if="step.tool && !guide" :href="guideLink(step.tool,agent)"
               :aria-label="step.owner+', step '+step.number" @click.left.exact.prevent="emit('select',step.tool)">
              {{ step.owner }}
            </a>
            <span v-else-if="!step.tool" class="step-party">{{ step.owner }}</span>
          </div>
          <p>{{ step.action }}</p>
        </div>

        <div v-if="step.aside" class="step-choice">
          <i class="path-edge branch" aria-hidden="true" />
          <h3>{{ step.aside[0] }}</h3>
          <p>{{ step.aside[1] }}</p>
          <a v-if="step.back" :href="'#step-'+step.back"
             @click.left.exact.prevent="jump('step-'+step.back)">Recheck the original attempt</a>
        </div>
        <i v-if="!focused && steps[index+1] && !steps[index+1].route" class="path-edge next" aria-hidden="true" />
      </li>
    </ol>

    <p class="step-record">{{ example.record }}</p>
    <nav v-if="guide" aria-label="Example reference">
      <a v-for="call in guide.calls" :key="call.anchor" :href="'#'+call.anchor"
         @click.left.exact.prevent="jump(call.anchor)"><code>{{ call.name }}</code></a>
      <a href="#recovery" @click.left.exact.prevent="jump('recovery')">Recovery</a>
    </nav>
  </section>
</template>
