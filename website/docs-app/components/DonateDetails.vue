<script setup lang="ts">
import type { Group } from './guide-route'
import GuideTopic from './GuideTopic.vue'
import GuideTickets from './GuideTickets.vue'

defineProps<{ helper: NonNullable<Group['capability']>, agent: boolean }>()
</script>

<template>
  <GuideTopic section="interfaces" title="Preview a task" hint="Local CLI">
    <dl class="guide-fields">
      <div><dt>Setup</dt><dd>Fresh <code>v1</code> checkout, Node 24, Git and GitHub CLI.</dd></div>
      <div><dt>Offline list</dt><dd><code>{{ helper.cli }}</code></dd></div>
      <div><dt>Session</dt><dd>Local Codex or Claude Code. With permission, check the current model against the latest Astra, Fable or Opus release.</dd></div>
      <div><dt>GitHub</dt><dd><a href="https://github.com/aiur-team/aiur/tree/v1/components/donate">Helper and setup</a>
        <br><a :href="helper.instructions">Agent instructions</a></dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">Ask before checkout or reading local session metadata. Inspect the verified V1 revision.
      The list shows candidates only. Check the current assignment and exact model before asking to start. Keep the session record private.</p>
  </GuideTopic>
  <GuideTopic section="permissions" title="Permission" hint="One task">
    <dl class="guide-fields">
      <div><dt>Before work</dt><dd>Check all usage windows in your provider app. Only continue with spare included usage and no spendable credits, paid overflow or auto-reload.</dd></div>
      <div><dt>Time limit</dt><dd>Start within 48 hours of your earliest reset. Permission ends after 15 minutes or 10 minutes before reset, whichever comes first.</dd></div>
      <div><dt>Example</dt><dd>Start at 11:40 for a noon reset. Stop by 11:50.</dd></div>
      <div><dt>Public draft</dt><dd>Approve sharing separately. Your GitHub identity, patch, test results and model name become public.</dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">The donor must confirm the earliest reset in UTC and approve one scope. Stop at preview if any allowance is unclear or a guaranteed reserve matters.
      Recheck before editing, testing and committing. Show the exact diff and destination before asking to share. Recheck after approval. Never start another task automatically.</p>
  </GuideTopic>
  <GuideTopic section="recovery" title="Stop or pause" hint="Any time">
    <dl class="guide-fields">
      <div><dt>Stop work</dt><dd>Stop the agent in your client. Run <code>node components/donate/donate.mjs stop</code> to revoke local permission.</dd></div>
      <div><dt>Release the task</dt><dd>Ask the maintainer to remove your assignment. Published work stays public.</dd></div>
    </dl>
    <p v-show="agent" class="agent-notes">Stop if the model, assignment, scope, upstream revision or available usage changes.
      If publication is uncertain, check the exact fork branch and commit before retrying.</p>
  </GuideTopic>
  <GuideTopic section="determinism" title="Determinism" hint="Code-led">
    <dl class="guide-example">
      <div><dt>Helper checks</dt><dd>Model, assignment, deadline and changed files at each checkpoint.</dd></div>
      <div><dt>You decide</dt><dd>How much usage is spare, when to stop and whether to share.</dd></div>
    </dl>
  </GuideTopic>
  <GuideTickets :slugs="[helper.id]" />
</template>
