<script setup lang="ts">
import { computed } from 'vue'
import type { Group } from './guide-route'
import { data } from './directory.data'
import GuideTopic from './GuideTopic.vue'

const props=defineProps<{group:Group, nested?:boolean}>()
const scope=computed(()=>data.scopes[props.group.slug])
const integration={code:'Code',skill:'Skill',both:'Skill and code'}
</script>

<template>
  <GuideTopic :title="nested ? group.name+' use cases' : 'Where it fits'" section="scope"
              :hint="scope.product?'Factory and product':'Factory only'">
    <dl class="guide-fields">
      <div><dt>In the factory</dt><dd>{{ scope.factory }}</dd></div>
      <div v-if="scope.product">
        <dt>In a product <small>{{ integration[scope.boundary] }}</small></dt>
        <dd>{{ scope.product }}</dd>
      </div>
      <div><dt>Limits</dt><dd>{{ scope.guard }}</dd></div>
    </dl>
  </GuideTopic>
</template>

<style scoped>
dt small{display:inline-block;line-height:1.4;padding:2px 6px;margin-left:5px;border-radius:5px;
  color:var(--aiur-color-accent-ink);background:var(--vp-c-brand-soft)}
</style>
