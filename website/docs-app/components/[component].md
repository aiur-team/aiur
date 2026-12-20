---
pageClass: component-profile
prev: false
next: false
outline: 2
---

<script setup>
import { useReadingMode } from './reading-mode'
import { data } from './directory.data'
import ComponentBrief from './ComponentBrief.vue'
import RunnerDiagrams from './RunnerDiagrams.vue'
import ReviewNav from './ReviewNav.vue'
import SequenceChart from './SequenceChart.vue'
import InterfaceArt from './InterfaceArt.vue'
import Spectrum from './Spectrum.vue'
import './profile.css'

const { agent } = useReadingMode()
const byId = new Map(data.rows.map(r => [r.id,r]))
</script>

<!-- @content -->
