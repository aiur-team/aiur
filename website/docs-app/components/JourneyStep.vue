<script setup lang="ts">
import { computed } from 'vue'
import type { Activity, Recovery } from '../scripts/activities'
import type { Stage, Tool } from './journeys.data'
import JourneyAction from './JourneyAction.vue'
import JourneyProtocol from './JourneyProtocol.vue'
import './journey-step.css'

const props=defineProps<{
  step:Stage, activity:Activity[], recoveries:Recovery[], components:Record<string,Tool>, owners:Record<string,string>,
  guide:(id:string)=>string, agent:boolean
}>()
const byCheckpoint=computed(()=>Object.fromEntries(props.recoveries.map(route=>[route.after,route])))
</script>

<template>
  <div class="step-content">
    <JourneyProtocol :step="step" :activity="activity" :context="props">
      <template #failure="{ checkpoint, optional }">
        <details class="recovery" :data-after="checkpoint" :open="byCheckpoint[checkpoint].expanded">
          <summary>
            <span class="action-actor">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                   stroke-linecap="round" stroke-linejoin="round">
                <path d="m9.5 9.5 5 5m0-5-5 5M5 5.8a9.1 9.1 0 1 1-2 8.5M5 1.8v5h5"/>
              </svg>
              Failure
            </span>
            <span class="failure-title">{{ byCheckpoint[checkpoint].title }}</span>
          </summary>
          <div class="recovery-route">
            <p v-if="agent" class="recovery-trigger">{{ byCheckpoint[checkpoint].trigger }}</p>
            <ol role="list" class="activity-track" :aria-label="byCheckpoint[checkpoint].title+' recovery'">
              <li v-for="action in byCheckpoint[checkpoint].actions" :key="action.title">
                <JourneyAction :action="action" :context="props" :optional="optional.has(action.component)" />
              </li>
            </ol>
            <p class="recovery-outcome">{{ byCheckpoint[checkpoint].outcome }}</p>
          </div>
        </details>
      </template>
    </JourneyProtocol>
  </div>
</template>
