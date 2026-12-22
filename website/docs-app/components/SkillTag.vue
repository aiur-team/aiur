<script setup lang="ts">
import { useReadingMode } from './reading-mode'
import { referenceLink } from './guide-route'
import { data } from './directory.data'
defineProps<{ name: string }>()
const { agent } = useReadingMode()
</script>

<template>
  <a v-if="data.skillIds[name]" class="reference-link" :href="referenceLink('/v1/skills', data.skillIds[name], agent)"><code>{{ name }}</code></a>
  <code v-else>{{ name }}</code>
</template>
