---
pageClass: component-profile
prev: false
next: false
outline: false
---

<script setup>
import { data } from './directory.data'
import ComponentBrief from './ComponentBrief.vue'
import RunnerDiagrams from './RunnerDiagrams.vue'
import RunnerDetails from './RunnerDetails.vue'
import RunReceipt from './RunReceipt.vue'
import GuideRelations from './GuideRelations.vue'
import SequenceChart from './SequenceChart.vue'
import InterfaceArt from './InterfaceArt.vue'
import Spectrum from './Spectrum.vue'
import './profile.css'

const props = defineProps({ embedded: Boolean })
const emit = defineEmits(['select','close'])
const byId = new Map(data.rows.map(r => [r.id,r]))
</script>

<!-- @content -->
