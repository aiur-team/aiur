<script setup lang="ts">
defineProps<{ section: string, title: string, hint?: string, anchor?: string, aliases?: string[] }>()
</script>

<template>
  <details class="profile-topic" :data-section="section">
    <summary :id="anchor || section">
      <span class="topic-title">{{ title }}</span>
      <small v-if="hint">{{ hint }}</small>
      <span v-for="alias in aliases" :key="alias" :id="alias" class="old-anchor" aria-hidden="true" />
    </summary>
    <div class="topic-body">
      <slot />
    </div>
  </details>
</template>
