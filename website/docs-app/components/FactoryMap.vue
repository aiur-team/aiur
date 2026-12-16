<script setup lang="ts">
defineProps<{ stage: number }>()
</script>
<template>
  <svg viewBox="0 0 160 125" aria-hidden="true" width="100%" class="station">
    <g stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path :d="'M'+(stage?0:26)+' 88 H'+(stage===3?134:160)" stroke="currentColor" stroke-width="17"/>
      <path :d="'M'+(stage?0:26)+' 88 H'+(stage===3?134:160)" stroke="var(--vp-c-bg)" stroke-width="13"/>
      <path :d="'M'+(stage?0:26)+' 88 H'+(stage===3?134:160)" stroke="currentColor" stroke-width="8" stroke-linecap="butt" stroke-dasharray="2 8"/>
      <g stroke="var(--vp-c-text-1)" fill="var(--vp-c-bg)">
        <rect x="36" y="55" width="88" height="52" rx="7" fill="var(--vp-c-bg-soft)"/>
        <rect x="36" y="46" width="88" height="54" rx="7"/>
        <path d="M45 80H115M45 86H115" opacity=".5"/>
        <path d="M46 94H50M55 94H59M64 94H68" stroke="currentColor"/>
        <circle cx="112" cy="92" r="3" fill="#58c798"/>
        <g v-if="stage===0">
          <path d="M57 53V20H103V53L94 48L87 53L80 48L73 53L66 48Z" fill="#fdd17a" stroke="#342a1c"/>
          <path d="M66 29H94M66 35H87M66 41H79" stroke="#342a1c"/>
          <path d="M50 60H110V69H50z"/>
        </g>
        <g v-if="stage===1">
          <rect x="49" y="23" width="62" height="47" rx="5" fill="#255ec3"/>
          <path d="M60 37L71 46L60 55M79 56H97" stroke="white" stroke-width="4"/>
          <path d="M56 16H104" stroke="currentColor" stroke-width="4"/>
        </g>
        <g v-if="stage===2">
          <circle cx="80" cy="45" r="28" fill="#77dbb7"/>
          <circle cx="80" cy="45" r="22" stroke="#104c43" fill="none"/>
          <path d="M68 45L77 54L93 35" stroke-width="5" stroke="#104c43" fill="none"/>
        </g>
        <g v-if="stage===3">
          <rect x="51" y="21" width="58" height="50" rx="7" fill="#b9acf6"/>
          <path d="M69 34V59M69 36Q70 47 83 47Q94 47 94 59" fill="none" stroke="#302663" stroke-width="3"/>
          <g stroke="#302663" fill="#fff"><circle cx="69" cy="33" r="5"/><circle cx="69" cy="59" r="5"/><circle cx="94" cy="59" r="5"/></g>
        </g>
      </g>
    </g>
  </svg>
</template>
<style scoped>
.station { display:block; overflow:visible; max-width:100%; }
</style>
