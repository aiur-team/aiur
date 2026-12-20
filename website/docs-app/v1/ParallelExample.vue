<script setup lang="ts">
import { ref } from 'vue'

const stages = [
  {
    label: 'Request', owner: 'Use the existing hit detector',
    combat: 'The combat worker owns hit confirmation. Animation supplies the timing.',
    audio: 'Mix the sound and check a sample hit and miss. Only the connection to the real event needs to wait.',
    result: 'The first brief names both workers, the agreed event and the missing result.'
  },
  {
    label: 'Waiting', owner: 'Keep the clip. Release the worker.',
    combat: 'The combat pull request is still a draft.',
    audio: 'Save the clip, the passing sample check and the missing event. Stop the worker after saving the wait.',
    result: 'The ticket stays Active. Wiring is blocked. A manual pause, if present, is independent.'
  },
  {
    label: 'PR ready', owner: 'Check the current event',
    combat: 'The pull request is ready. Inspect the producer and commit even if an earlier notification was missed.',
    audio: 'If the event is present and the work is authorized, resume wiring once. Reuse the clip on either machine.',
    result: 'A changed commit invalidates checks that depended on it. The open pull request alone cannot prove delivery.'
  },
  {
    label: 'Landed', owner: 'Play the combined build',
    combat: 'Verify the intended revision reached the target. Repeat a hit and a miss in the playable scene.',
    audio: 'Hear one sound per confirmed hit, no extra sound on replay and silence on a miss.',
    result: 'The integrated behavior is the delivery check. A passing sample on its own leaves the request unfinished.'
  }
]
const active = ref(stages[0])
</script>

<template>
  <section class="handoff" aria-label="Example of parallel work">
    <div class="stages" role="group" aria-label="Choose a point in the handoff">
      <button v-for="stage in stages" :key="stage.label" type="button"
        :aria-pressed="active.label === stage.label" @click="active = stage">{{ stage.label }}</button>
    </div>
    <div aria-live="polite" aria-atomic="true">
      <strong class="headline">{{ active.owner }}</strong>
      <div class="tracks">
        <div><strong>Combat</strong>{{ active.combat }}</div>
        <div><strong>Audio</strong>{{ active.audio }}</div>
      </div>
      <div class="result">{{ active.result }}</div>
    </div>
  </section>
</template>

<style scoped>
.handoff {
  margin: 1.5rem 0;
  border: 1px solid var(--aiur-line);
  border-radius: 16px;
  padding: clamp(12px, 3vw, 22px);
  font-size: .94rem;
  line-height: 1.55;
}
.stages, .tracks { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .5rem; }
.stages button, .tracks > div {
  border-radius: 9px;
  border: 1px solid var(--aiur-line);
  background: var(--aiur-surface);
  color: var(--vp-c-text-1);
}
.stages button { min-height: 44px; padding: .45rem; font-weight: 600; font-size: .86rem; }
.stages button:hover, .stages button[aria-pressed=true] {
  border-color: var(--aiur-accent);
  background: var(--vp-c-brand-soft);
}
.stages button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
.headline { display: block; margin: 1.25rem 0 .75rem; font-size: 1.05rem; }
.tracks { grid-template-columns: 1fr 1fr; }
.tracks > div { padding: .9rem; }
.tracks strong { display: block; color: var(--vp-c-brand-1); margin-bottom: .25rem; }
.result { margin-top: 1rem; }
@media (max-width: 570px) {
  .stages { grid-template-columns: 1fr 1fr; }
  .tracks { grid-template-columns: 1fr; }
}
</style>
