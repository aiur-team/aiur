<script setup lang="ts">
defineProps<{ id: string, title: string, status?: string, secondary?: boolean }>()
</script>

<template>
  <header class="guide-heading">
    <div>
      <component :is="secondary ? 'h2' : 'h1'" :id="id">{{ title }}</component>
      <span v-if="status">{{ status }}</span>
    </div>
    <slot />
  </header>
</template>

<style scoped>
.guide-heading{margin-bottom:20px}
.guide-heading>div{display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap}
.guide-heading :is(h1,h2){margin:0;font:660 clamp(1.8rem,3.3vw,2.2rem)/1.18 var(--vp-font-family-base);
  letter-spacing:-.035em;overflow-wrap:anywhere}
.guide-heading span{font:550 .8rem/1.4 var(--vp-font-family-base);color:var(--vp-c-brand-1);
  padding:4px 10px;background:var(--vp-c-brand-soft);border-radius:20px}
.guide-heading :slotted(p){max-width:63ch;color:var(--vp-c-text-2);font-size:1rem;line-height:1.55;margin:8px 0 0}
</style>
