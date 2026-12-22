<script setup lang="ts">
import { computed } from 'vue'
import type { Activity } from '../scripts/activities'
import type { ActivityContext, Stage } from './journeys.data'
import JourneyAction from './JourneyAction.vue'
import './activity.css'

const props=defineProps<{step:Stage, activity:Activity[], context:ActivityContext}>()
const optional=computed(()=>new Set(props.step.tools.filter(t=>t[2]).map(t=>t[0])))
</script>

<template>
  <figure class="activity-map" :aria-label="step.title+' activity diagram'">
    <ol role="list" class="activity-track">
      <li v-for="(node,i) in activity" :key="i">
        <JourneyAction v-if="'component' in node" :action="node" :context="context"
          :optional="optional.has(node.component)" />
        <div v-else class="activity-fork" :class="'choice' in node?'choice':'parallel'">
          <div class="fork-label">
            <span>{{ 'choice' in node?'Decision':'In parallel' }}</span>
            <b>{{ 'choice' in node?node.choice:node.parallel }}</b>
          </div>
          <div class="fork-paths">
            <div v-for="path in node.paths" :key="path.label" class="fork-path">
              <b>{{ path.label }}</b>
              <ol role="list" :aria-label="path.label" class="activity-track">
                <li v-for="action in path.actions" :key="action.title">
                  <JourneyAction :action="action" :context="context" :optional="optional.has(action.component)" />
                </li>
              </ol>
            </div>
          </div>
          <p class="fork-join">{{ node.join }}</p>
        </div>
      </li>
    </ol>
  </figure>
</template>
