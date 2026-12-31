<script setup lang="ts">
import { commandLink, referenceLink, type Group } from './guide-route'
import GuideSignatures from './GuideSignatures.vue'
import GuideTopic from './GuideTopic.vue'
import SkillTag from './SkillTag.vue'

const props = defineProps<{ capability: NonNullable<Group['capability']>, agent: boolean }>()
const guide = props.capability.guide!
</script>

<template>
  <GuideTopic section="interfaces" title="Interfaces">
    <dl class="guide-fields">
      <div><dt><SkillTag :name="capability.skill" /></dt><dd>Pick a rule and a way to challenge it.</dd></div>
      <div><dt><a class="reference-link" :href="commandLink(capability.cli, agent)"><code>{{ capability.cli }}</code></a></dt><dd>Read a saved check and its limits.</dd></div>
      <div><dt><a :href="referenceLink('/v1/verified', 'verify', agent)">Verified</a></dt><dd>Inspect model checks by component.</dd></div>
      <div><dt><a :href="referenceLink('/v1/build-order', 'verify', agent)">Dashboard example</a></dt><dd>Follow the inputs through both versions.</dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">{{ guide.guidance.boundary }} {{ guide.data }}</p>
  </GuideTopic>
  <GuideTopic section="configuration" title="Reading a result" hint="Read only">
    <dl class="guide-fields">
      <div><dt>Passed</dt><dd>The rule held across the checked range. A deliberately broken version failed.</dd></div>
      <div><dt>Failed</dt><dd>One mismatch is enough, even if the run stopped early.</dd></div>
      <div><dt>Unverified</dt><dd>A missing case, unresolved assumption or uncertain rerun leaves the question open.</dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">Use the approved revision, checker, inputs and producer. A saved result cannot establish the status of a newer PR.</p>
  </GuideTopic>
  <GuideTopic section="determinism" title="Determinism" hint="Code-led">
    <div class="responsibilities">
      <div>
        <h3>Code</h3>
        <ul>
          <li>Match each report to the approved check.</li>
          <li>Show the expected and actual result for a failing input.</li>
        </ul>
      </div>
      <div>
        <h3>Reviewer judgment</h3>
        <ul>
          <li>Check that the assumptions fit the real system.</li>
          <li>Find the same decision in the implementation.</li>
        </ul>
      </div>
    </div>
    <p v-show="agent" class="agent-notes">A TypeScript table covers its listed inputs. A Rust harness checks its stated bounds. A Bash fixture records one execution. <a :href="referenceLink('/v1/verification', 'formal-verification', agent)">Choose a check</a>.</p>
  </GuideTopic>
  <GuideSignatures :guide="guide" />
</template>
