<script setup lang="ts">
defineProps<{ section: string, title: string, hint?: string, anchor?: string, aliases?: string[] }>()
</script>

<template>
  <section class="profile-topic topic" :data-section="section" :aria-labelledby="anchor || section">
    <h2 :id="anchor || section" tabindex="-1">
      <span class="topic-title">{{ title }}</span>
      <small v-if="hint">{{ hint }}</small>
      <span v-for="alias in aliases" :key="alias" :id="alias" class="old-anchor" aria-hidden="true" />
    </h2>
    <div class="topic-body">
      <slot />
    </div>
  </section>
</template>
