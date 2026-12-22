<script setup lang="ts">
import { withBase } from 'vitepress'
import type { Stage } from './journeys.data'
import JourneyProtocol from './JourneyProtocol.vue'
import './journey-step.css'
defineProps<{step:Stage,components:Record<string,{name:string}>,agent:boolean}>()
</script>

<template>
  <div class="step-content">
    <div class="scene-grid">
      <JourneyProtocol :step="step" />
      <div class="scene-notes">
        <table v-if="step.matrix" class="step-table">
          <caption>{{ step.matrix.label }}</caption>
          <thead><tr>
            <th v-for="title of step.matrix.columns" :key="title" scope="col">{{ title }}</th>
          </tr></thead>
          <tbody>
            <tr v-for="row of step.matrix.rows" :key="row[0]">
              <th scope="row" :data-col="step.matrix.columns[0]">{{ row[0] }}</th>
              <td v-for="(field,i) in row.slice(1)" :key="i" :data-col="step.matrix.columns[i+1]">{{ field }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="step.id==='launch'" class="gateway-fleet">
          <div aria-hidden="true">
            <span v-for="n of 5" :key="n"><i v-for="k of 10" :key="k"/></span>
          </div>
          <small>At scale, five gateways could host 50 workers. Follow two here.</small>
        </div>
        <ol v-if="step.id==='plan'" class="branches" aria-label="Parallel work">
          <li>Controls export</li>
          <li>Flight tests</li>
          <li>Connect both</li>
        </ol>
        <div class="decisions">
          <details v-for="[label,text] of step.details" :key="label" :open="agent">
            <summary>{{ label }}</summary>
            <p>{{ text }}</p>
          </details>
        </div>
      </div>
    </div>
    <div v-if="step.commands.length" class="example-commands">
      <a :href="withBase('/components/cli')+(agent?'?view=agent':'')+'#cli-reference'">Planned CLI</a>
      <code v-for="command of step.commands" :key="command">{{ command }}</code>
    </div>
    <details class="component-notes" :open="agent">
      <summary>What each component does</summary>
      <dl>
        <div v-for="[slug,caption,optional] of step.tools" :key="slug">
          <dt>{{ components[slug].name }} <small v-if="optional">Optional</small></dt>
          <dd>{{ caption }}</dd>
        </div>
      </dl>
    </details>
    <details class="recovery" :open="agent">
      <summary>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
             stroke-linecap="round" stroke-linejoin="round">
          <path d="m9.5 9.5 5 5m0-5-5 5M5 5.8a9.1 9.1 0 1 1-2 8.5M5 1.8v5h5"/>
        </svg>
        {{ step.recovery[0] }}
      </summary>
      <p>{{ step.recovery[1] }}</p>
    </details>
  </div>
</template>
