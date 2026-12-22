<script setup lang="ts">
import './review-tones.css'
import type { Artifact } from '../scripts/journeys'
import { glyph } from '../../src/home/glyphs.js'

defineProps<{ item:Artifact }>()
</script>

<template>
  <figure class="review-example" :data-artifact="item.kind" :aria-label="item.label">
    <figcaption>
      <span v-if="item.from" class="came-from"><i :class="'tone-'+item.from" />Mock {{ item.from }} <span aria-hidden="true">→</span></span>
      {{ item.label }}
    </figcaption>
    <div class="options">
      <div v-for="[letter,note] in item.rows" :key="letter" class="sample" :class="{chosen:letter===item.approved}">
        <div class="swatch" :class="'tone-'+(item.from || letter)">
          <b>{{ letter }}</b>
          <svg v-if="item.from" class="wireframe" aria-hidden="true" viewBox="0 0 156 70" fill="none"
              stroke="currentColor" stroke-linejoin="round" stroke-width="1.3" stroke-linecap="round">
            <g v-if="letter==='A'">
              <rect x="14" y="6" width="128" height="58" rx="6" fill="#081332" fill-opacity=".34"/>
              <path d="M15 18h126M22 12h.3M27 12h.3M32 12h.3M107 12h26M23 51h38M23 56h24"/>
              <circle cx="78" cy="39" r="11" fill="#132141" fill-opacity=".32"/>
              <path d="M76 35l6 4-6 4z" fill="currentColor"/>
              <path d="M137 54h-17m17-4h-8"/>
            </g>
            <g v-else>
              <rect x="14" y="6" width="128" height="58" rx="6" fill="#081332" fill-opacity=".34"/>
              <path d="M103 7v56M110 15h23M110 20h15M110 51h22M110 56h9M23 14h20"/>
              <rect x="110" y="27" width="23" height="17" rx="2"/>
              <path d="m111 42 7-8 5 5 3-3 6 6M23 56h70M23 52h18"/>
              <circle cx="59" cy="33" r="11" fill="#132141" fill-opacity=".32"/>
              <path d="M57 29l6 4-6 4z" fill="currentColor"/>
            </g>
          </svg>
        </div>
        <div class="feedback">
          <div class="votes" role="img" :aria-label="letter===item.approved?'Thumbs up, selected':'Thumbs down'">
            <svg v-for="direction of ['up','down']" :key="direction" :class="direction"
              viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
              stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 10h4v11H3zM7 11l4-5 .6-3c.15-1 1.2-1.2 2.1-.65 1.55.95 1.8 2.9 1.35 4.55L14.5 9H19a2.4 2.4 0 0 1 2.35 2.9l-1.6 6.8A3 3 0 0 1 16.8 21h-5.5L7 19.5"/>
            </svg>
          </div>
          <span class="note"><i aria-hidden="true" v-html="glyph('chat-bubble-bottom-center-text',15)" />{{ note }}</span>
        </div>
      </div>
    </div>
  </figure>
</template>

<style scoped>
.review-example{container:example / inline-size;margin:2px 10px 11px;padding:11px;background:var(--vp-c-bg);border:1px solid var(--divider);border-radius:9px}
.review-example figcaption{display:flex;gap:7px;flex-wrap:wrap;align-items:center;font-weight:560;color:var(--ink);font-size:.86rem;margin-bottom:10px}
.came-from,.feedback,.note,.votes{display:flex;align-items:center;gap:6px}
.came-from{font-size:.79rem;color:var(--subtle)}
.came-from i{width:26px;height:17px;border-radius:4px}
.options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.sample{min-width:0;border:1px solid var(--divider);border-radius:9px;overflow:hidden;--up:color-mix(in srgb,#12bb81 80%,var(--ink));--down:color-mix(in srgb,#ea6c74 82%,var(--ink))}
.sample.chosen{border-color:color-mix(in srgb,var(--up) 65%,transparent);background:color-mix(in srgb,var(--up) 5%,transparent)}
.swatch{height:clamp(80px,17cqi,123px);display:grid;place-items:center;position:relative;isolation:isolate;overflow:hidden}
.swatch b{color:white;text-shadow:0 1px 8px #14113966;font:620 1.55rem/1 var(--vp-font-family-base)}
.wireframe{height:86%;max-width:93%;color:#fcfbff;filter:drop-shadow(0 1px 3px #10143844)}
[data-artifact=prototype] .swatch b{position:absolute;left:8px;top:7px;font-size:.9rem}
.feedback{flex-wrap:wrap;gap:6px 13px;min-height:34px;font-size:.77rem;color:var(--ink);padding:7px 10px}
.votes{color:color-mix(in srgb,var(--subtle) 62%,transparent);gap:10px}
.down{transform:rotate(180deg)}
.sample:not(.chosen) .down{color:var(--down);fill:color-mix(in srgb,var(--down) 15%,transparent)}
.chosen .up{color:var(--up);fill:color-mix(in srgb,var(--up) 15%,transparent)}
.note{font-weight:500}
.note i{display:flex;color:var(--subtle)}
@container example (max-width:430px){
 .options{gap:6px}
 .feedback{padding:7px;align-items:flex-start;flex-direction:column}
 .note{align-items:flex-start}
 .note i{margin-top:1px}
 [data-artifact=prototype] .wireframe{width:100%;max-width:100%;margin-top:9px}
}
@container example (max-width:255px){
 .options{grid-template-columns:1fr}
 .feedback{flex-direction:row;align-items:center}
}
</style>
