<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { withBase } from 'vitepress'
import { data } from './directory.data'
import { glyph } from '../../src/home/glyphs.js'
import { providerTerms } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'
import load from 'virtual:aiur-guides'
import { families, findGroup, groupFor, guideLink } from './guide-route'
import { useReadingMode } from './reading-mode'
import GroupBrief from './GroupBrief.vue'
import { useGuide } from './guide-navigation'

const { selected, query, row, group, detail, link, follow, open, close, updateList } = useGuide()
const { agent } = useReadingMode()
const profile = computed(() => row.value && defineAsyncComponent(load[row.value.slug]))
const active = computed(() => families.find(g => g.id === selected.value))
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const searchGroup = computed(() => findGroup(query.value))
const searchText = new Map(data.rows.map(r => [r.id, clean([groupFor.get(r.slug)?.name, r.id, r.name, r.slug, r.category, r.area, r.skill,
  r.goal, r.value, ...r.aliases, ...r.members, providerTerms[r.id]].join(' '))]))
const results = computed(() => {
  const phrase = clean(query.value)
  if (!phrase) return []
  const words = phrase.split(' ')
  const matches = data.rows.filter(r => words.every(word => searchText.get(r.id)!.includes(word)))
  const group = searchGroup.value
  if (group) return matches.filter(r => group.members.includes(r.slug))
  const exact = matches.filter(r => [r.name, r.skill, r.id, ...r.aliases].some(term => clean(term) === phrase))
  return exact.length ? exact : matches
})

function pick(id: string) {
  selected.value = id
  query.value = ''
  updateList(id)
}
function search(value: string) {
  query.value = value
  selected.value = ''
  updateList()
}
function enter() {
  if (searchGroup.value) open(searchGroup.value.slug, input.value, 'group')
  else if (results.value.length === 1) open(results.value[0].slug, input.value)
  else list.value?.querySelector('a')?.focus()
}
</script>

<template>
<div class="guide-map" @keydown.esc="detail && close()">
  <div v-show="!detail">
    <slot :link="link" :follow="follow" />
    <section id="browse" class="catalog" aria-labelledby="catalog-title" tabindex="-1">
      <div class="mapHeading">
        <div>
          <h2 id="catalog-title">From prompt to outcome</h2>
          <span class="scope">{{ data.groups.length }} groups across {{ families.length }} categories</span>
        </div>
        <label class="search">
          <span aria-hidden="true" v-html="glyph('magnifying-glass',18)" />
          <input type="search" ref="input" :value="query" aria-label="Search components"
            placeholder="Search groups, tools or skills" autocomplete="off" autocapitalize="off" spellcheck="false"
            @input="search(($event.target as HTMLInputElement).value)" @keydown.enter.prevent="enter"
            @keydown.down.prevent="list?.querySelector('a')?.focus()" />
        </label>
      </div>
      <template v-if="query.trim()">
        <p class="match" role="status">
          <template v-if="searchGroup?.capability">1 matching component</template>
          <template v-else-if="results.length === data.rows.length">All tools</template>
          <template v-else>{{ results.length }} matching {{ results.length === 1 ? 'tool' : 'tools' }}</template>
          <button type="button" @click="search(''); input?.focus()">Clear search</button></p>
        <nav ref="list" class="results vp-raw" aria-label="Matching component guides">
          <a v-if="searchGroup" class="componentGlass group-result" :href="guideLink(searchGroup.slug,agent,'group')" :data-family="searchGroup.family"
             @click="follow($event,searchGroup.slug,'group')">
            <span aria-hidden="true" v-html="glyph(searchGroup.icon,19)" />{{ searchGroup.name }} overview
          </a>
          <a class="componentGlass" v-for="r in results" :key="r.id" :href="link(r.slug)" :data-entry="r.slug" :data-family="r.family"
             @click="follow($event, r.slug)">
            <span aria-hidden="true" v-html="glyph(r.icon,19)" />{{ r.name }}
          </a>
        </nav>
      </template>
      <div v-else class="choices" role="group" aria-label="Component categories">
        <button class="componentGlass" v-for="(g,i) in families" :key="g.id" type="button" :data-family="g.id"
          :aria-pressed="selected === g.id" :aria-controls="'links-'+g.id" @click="pick(g.id)">
          <span class="symbol" aria-hidden="true" v-html="glyph(g.station.icon,24)" />
          <span class="position">0{{ i+1 }}</span>
          <strong>{{ g.title }}</strong>
          <span class="action">{{ g.action }}</span>
          <span class="more">{{ g.groups.length }} groups<span aria-hidden="true" v-html="glyph('chevron-right',15)" /></span>
        </button>
      </div>
      <a class="all-link" :href="withBase('/components/') + (active ? '?category='+active.id : '')">
        Explore {{ active?.title || 'all' }} groups →
      </a>
    </section>
  </div>
  <div id="component-detail" :tabindex="detail ? -1 : undefined">
    <GroupBrief v-if="group" :key="group.slug" :group="group" @select="open" @close="close" />
    <component :is="profile" v-else-if="row" :key="row.id" embedded @select="open" @close="close" />
  </div>
</div>
</template>

<style scoped>
.guide-map{container-type:inline-size}
.catalog,#component-detail{scroll-margin-top:calc(var(--vp-nav-height) + 54px);outline:none}
/* Keep the two phone navigation bars intact when a card opens at the top. */
@media(max-width:959px){#component-detail{scroll-margin-top:calc(var(--vp-nav-height) + 80px)}}
.mapHeading,.search,.more,.results a,.match{display:flex;align-items:center;gap:8px}
.mapHeading{justify-content:space-between;flex-wrap:wrap;gap:12px;border-top:1px solid var(--aiur-line);padding-top:20px}
.mapHeading h2{font-size:21px;line-height:1.3;margin:0;padding:0;border:0;letter-spacing:-.02em}
.scope{font-size:13px;color:var(--vp-c-text-2)}
.search{min-height:42px;min-width:0;width:min(100%,290px);padding:0 12px;color:var(--vp-c-text-2);
 background:var(--vp-c-bg-soft);border:1px solid var(--aiur-line);border-radius:10px}
.search input{width:100%;min-width:0;font-size:15px;line-height:1.5;color:var(--vp-c-text-1);outline:none}
.search input::placeholder{color:var(--vp-c-text-2)}
.choices,.results{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
.choices button,.results a{color:var(--vp-c-text-1);border-radius:16px;text-align:left;text-decoration:none}
.choices button{position:relative;display:flex;flex-direction:column;align-items:start;gap:3px;
 padding:clamp(12px,2cqw,16px);line-height:1.35}
.symbol{display:grid;place-items:center;border-radius:11px;width:36px;height:36px;color:var(--family);
 background:color-mix(in srgb,var(--family) 10%,transparent);margin-bottom:4px}
.position{position:absolute;top:17px;right:17px;font:500 12px/1.5 var(--vp-font-family-mono);color:var(--family)}
.choices strong{font-size:clamp(17px,2.5cqw,21px);letter-spacing:-.02em;font-weight:620}
.action{font-size:14px;color:var(--vp-c-text-2);margin-bottom:5px}
.more{font-size:13px;font-weight:550;gap:4px;color:var(--family);margin-top:auto}
.choices button:is(:hover,[aria-pressed=true]),.results a:hover{
 border-color:var(--family);--pane-tint:color-mix(in srgb,var(--family) 19%,transparent)}
.guide-map :is(button,a):focus-visible,.search:focus-within{outline:2px solid var(--vp-c-brand-1);outline-offset:2px}
.match{font-size:14px;color:var(--vp-c-text-2)}
.match button{color:var(--vp-c-brand-1);text-decoration:underline}
.results{grid-template-columns:repeat(auto-fit,minmax(min(178px,100%),1fr));gap:8px}
.results a{padding:8px 12px;min-height:44px;line-height:1.3;font-size:14px;font-weight:550}
.results span,.results .group-result{color:var(--family)}
.all-link{display:inline-block;margin-top:16px;font-size:14px}
@container(max-width:620px){
 .choices{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:14px}
 .mapHeading h2{font-size:19px}
 .search{width:100%}
 .search input{font-size:16px}
 .symbol{width:34px;height:34px;margin-bottom:5px}
 .position{top:12px;right:12px}
 .action{font-size:13px;margin-bottom:3px}
 .more{font-size:12px;gap:2px}
}
@container(max-width:330px){
 .choices button{padding:10px}
 .choices strong{font-size:16px}
 .more span{display:none}
}
</style>
