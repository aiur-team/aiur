<script setup lang="ts">
import type { PublicGuide } from '../scripts/usage'
import ComponentBrief from './ComponentBrief.vue'
import Directory from './Directory.vue'

defineProps<{ guide: PublicGuide, embedded?: boolean, asGroup?: boolean }>()
const emit = defineEmits<{ select: [slug: string], close: [] }>()
</script>

<template>
  <ComponentBrief v-if="embedded" :guide="guide" :as-group="asGroup" @select="emit('select',$event)" @close="emit('close')" />
  <Directory v-else view="cards" :reference="guide" />
</template>
