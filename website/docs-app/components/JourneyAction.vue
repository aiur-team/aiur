<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
import type { Action } from '../scripts/activities'
import type { ActivityContext } from './journeys.data'

const props=defineProps<{ action:Action, context:ActivityContext, optional:boolean }>()
const tool=computed(()=>props.context.components[props.action.component])
const owner=computed(()=>props.context.owners[props.action.owner])
const cli=computed(()=>withBase('/components/cli')+(props.context.agent?'?view=agent':'')+'#cli-reference')
</script>

<template>
  <details class="activity" :open="context.agent" :data-family="tool.family" :data-component="action.component">
    <summary>
      <span class="action-node">
        <span class="action-tag">
          <span aria-hidden="true" v-html="glyph(tool.icon,15)" />
          {{ tool.name }}<sup v-if="optional" title="Optional in this example" aria-label="Optional">*</sup>
        </span>
        <span class="action-title">{{ action.title }}</span>
      </span>
      <span class="action-method">
        <span class="action-kind">{{ action.kind }}</span>
        <code v-if="action.via">{{ action.via }}</code>
        <span v-else-if="action.actor!==action.kind">{{ action.actor }}</span>
      </span>
    </summary>
    <div class="action-facts">
      <p>{{ action.detail }}</p>
      <div>
        <span v-if="action.via">{{ action.actor }}</span>
        <a :href="context.guide(action.component)" :aria-label="'Open '+tool.name+' guide'">
          {{ tool.name }}<template v-if="owner && owner!==tool.name"> / {{ owner }}</template>
        </a>
        <a v-if="action.kind==='CLI'" :href="cli">Planned CLI</a>
        <small v-if="optional">* Optional in this example</small>
      </div>
    </div>
  </details>
</template>
