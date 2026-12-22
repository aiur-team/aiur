<script setup lang="ts">
import { computed } from 'vue'
import { glyph } from '../../src/home/glyphs.js'
import { data } from './directory.data'
import { groupFor, guideLink, type Group } from './guide-route'
import { useReadingMode } from './reading-mode'
import GuideTopic from './GuideTopic.vue'

const props = defineProps<{ group: Group, standalone?: boolean }>()
const { agent } = useReadingMode()
const owner = (id: string) => groupFor.get(id) ?? data.groups.find(g => g.capability?.id === id)!

// Show the same product interactions as the homepage. Build order is separate.
const sides = computed(() => ['Dependencies','Dependents'].map((name, i) => {
  const peers = new Map<string, { peer: Group, reason: string }>()
  for (const [consumer, provider, reason] of data.relationships) {
    const from = owner(i ? provider : consumer)
    const peer = owner(i ? consumer : provider)
    if (from.slug === props.group.slug && peer.slug !== from.slug) peers.set(peer.slug, {peer,reason})
  }
  return { name, peers: [...peers.values()].sort((a,b) => a.peer.name.localeCompare(b.peer.name, 'en')) }
}).filter(s => s.peers.length))

function open(event: MouseEvent, slug: string) {
  if (props.standalone) return
  event.preventDefault()
  window.dispatchEvent(new CustomEvent('aiur:guide-open', { detail: { slug, trigger: event.currentTarget } }))
}
</script>

<template>
  <GuideTopic v-if="sides.length" section="connections" title="Connections" :aliases="['integration-and-recovery','runtime-connections']">
    <dl class="build-links">
      <div v-for="side in sides" :key="side.name">
        <dt>{{ side.name }}</dt>
        <dd>
          <a v-for="{peer,reason} in side.peers" :key="peer.slug" :href="guideLink(peer.slug,agent,'group')"
             :title="reason" :data-family="peer.family" @click.left.exact="open($event,peer.slug)">
            <span v-html="glyph(peer.icon,16)" aria-hidden="true"/>{{ peer.name }}
          </a>
        </dd>
      </div>
    </dl>
    <slot />
  </GuideTopic>
</template>
