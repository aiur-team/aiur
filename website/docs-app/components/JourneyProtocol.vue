<script setup lang="ts">
import { computed } from 'vue'
import { glyph } from '../../src/home/glyphs.js'
import type { Activity } from '../scripts/activities'
import type { ActivityContext, Stage } from './journeys.data'
import JourneyAction from './JourneyAction.vue'
import './activity.css'

const props=defineProps<{step:Stage, activity:Activity[], context:ActivityContext}>()
function parallelLabel(node: Activity) {
  if ('component' in node) return node.across && 'In parallel across ' + node.across
  if (node.parallel) return 'In parallel — ' + node.parallel
}
const optional=computed(()=>new Set(props.step.tools.filter(t=>t[2]).map(t=>t[0])))
</script>

<template>
  <figure class="activity-map" :aria-label="step.title+' activity diagram'">
    <ol role="list" class="activity-track">
      <template v-for="(node,i) in activity" :key="i">
        <li :data-parallel="parallelLabel(node)" :data-checkpoint="node.checkpoint">
          <span v-if="parallelLabel(node)" class="parallel-stack" role="img"
                :aria-label="parallelLabel(node)" :title="parallelLabel(node)">
            <i v-for="layer in 4" :key="layer" aria-hidden="true" />
          </span>
          <JourneyAction v-if="'component' in node" :action="node" :context="context"
            :optional="optional.has(node.component)" :estimate="node.estimate ? step.estimates?.[node.estimate] : undefined"
            :output="node.output ? step.artifacts?.find(item=>item.kind===node.output) : undefined" />
          <div v-else-if="node.more" class="activity-fork parallel research-deck">
            <div class="fork-label">
              <span>In parallel</span>
              <b>{{ node.parallel }}</b>
            </div>
            <ol role="list" class="fork-paths" aria-label="Parallel research areas">
              <li v-for="path in node.paths" :key="path.label" class="fork-path">
                <b><i aria-hidden="true" v-html="glyph('agent',16)" />{{ path.label }}</b>
                <span>{{ path.actions[0].title }}</span>
                <small v-if="context.agent">{{ path.actions[0].detail }}</small>
              </li>
              <li class="other-paths" aria-label="More tickets can run in parallel"><span aria-hidden="true">•••</span></li>
            </ol>
            <p class="fork-join">{{ node.join }}</p>
          </div>
          <div v-else class="activity-fork" :class="'choice' in node?'choice':'parallel'">
            <div class="fork-label">
              <span>{{ 'choice' in node?'Decision':'In parallel' }}</span>
              <b>{{ 'choice' in node?node.choice:node.parallel }}</b>
            </div>
            <div class="fork-paths" :class="{ paired: node.parallel && node.paths.length === 2 &&
              node.paths[0].actions.length === node.paths[1].actions.length }"
              :style="{ '--pairs': node.paths[0].actions.length }">
              <div v-for="path in node.paths" :key="path.label" class="fork-path">
                <b>{{ path.label }}</b>
                <ol role="list" :aria-label="path.label" class="activity-track">
                  <li v-for="action in path.actions" :key="action.title" :data-checkpoint="action.checkpoint">
                    <JourneyAction :action="action" :context="context" :optional="optional.has(action.component)"
                      :estimate="action.estimate ? step.estimates?.[action.estimate] : undefined" />
                    <slot v-if="action.checkpoint" name="failure" :optional="optional" :checkpoint="action.checkpoint" />
                  </li>
                </ol>
              </div>
            </div>
            <p class="fork-join">{{ node.join }}</p>
          </div>
        </li>
        <li v-if="node.checkpoint" class="failure-branch">
          <slot name="failure" :optional="optional" :checkpoint="node.checkpoint" />
        </li>
      </template>
    </ol>
    <figcaption v-if="optional.size" class="optional-key" aria-hidden="true">* Optional in this example</figcaption>
  </figure>
</template>
