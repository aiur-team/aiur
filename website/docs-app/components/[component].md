---
layout: page
pageClass: component-profile
prev: false
next: false
outline: false
---

<script setup>
import GuideEntry from './GuideEntry.vue'

const props = defineProps({ embedded: Boolean, asGroup: Boolean })
const emit = defineEmits(['select','close'])
</script>

<!-- @content -->
