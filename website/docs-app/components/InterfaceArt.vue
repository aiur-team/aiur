<script setup lang="ts">
import { tokens } from 'aiur-style/tokens'
import { glyph } from '../../src/home/glyphs.js'

// Fixed examples only. No live status, remote assets or enabled controls.
defineProps<{ id: string }>()
const surfaces: Record<string, [string, string, string]> = {
  'BO-15': ['question-mark-circle', 'Design Request', 'Revision 3'],
  'BO-36': ['inbox-stack', 'Attention inbox', '2 cases'],
  'BO-39': ['computer-desktop', 'Fleet view', 'Partial snapshot'],
  'BO-47': ['swatch', 'One dialog', 'Two themes'],
  'BO-48': ['rectangle-group', 'Shop dashboard', 'Saved view'],
  'BO-51': ['chat-bubble-oval-left-ellipsis', 'Saved transcript', 'Attempt 2'],
  'BO-52': ['command-line', 'Native pager', 'Offline'],
  'BO-56': ['book-open', 'Docs search', 'Public view'],
  'BO-58': ['view-columns', 'Build UI', 'Shop website'],
  'BO-59': ['document-text', 'Ticket #42', 'Active'],
  'BO-60': ['chat-bubble-bottom-center-text', 'Game editor', 'Draft'],
  'BO-70': ['device-phone-mobile', 'Phone review', 'Paired device'],
  'BO-71': ['watch-face', 'Mirrored alert', 'Locked'],
  'BO-75': ['microphone', 'Voice conversation', 'Turn 4'],
  'BO-76': ['squares-deck', 'Stream Deck', 'Shop website']
}

const samples = {
  Dashboard: { background: tokens.dark['color.bg'], color: tokens.dark['color.fg'] },
  Editor: { background: tokens.light['color.surface'], color: tokens.light['color.fg'] }
}

const lanes = [
  ['Open', '#43', 'Receipt email', 'Waiting on #42', 'circle-stack'],
  ['Active', '#42', 'Checkout', 'Required design Request', 'question-mark-circle'],
  ['Done', '#41', 'Cart total', 'Verified', 'check-badge']
]
const keys = [
  ['queue-list', 'Queue', '4 open'], ['pause-circle', 'New starts', 'Pause'],
  ['inbox-stack', 'Inbox', '1 case']
]
const wave = [5, 9, 6, 23, 38, 12, 23, 16, 34, 20, 10, 8, 6, 12, 26, 35, 14, 28, 20, 10, 4, 7, 5, 17, 26, 16, 37, 11, 24, 33, 20, 13, 9, 5]
</script>

<template>
  <div v-if="surfaces[id]" class="profile-caption">Proposed interface with example data</div>
  <div v-if="surfaces[id]" class="interface-art" role="group" :aria-label="'Example of ' + surfaces[id][1]">
    <div class="art-frame">
      <div class="art-title">
        <span class="symbol" v-html="glyph(surfaces[id][0], 20)"></span>
        <b>{{ surfaces[id][1] }}</b>
        <small>{{ surfaces[id][2] }}</small>
      </div>

      <div v-if="id === 'BO-15'" class="pair">
        <div class="bubble">
          <small>Optional Request from the agent</small>
          <b>Roomy shipped. Prefer compact?</b>
          <div class="layouts" aria-hidden="true">
            <span></span><span></span>
          </div>
        </div>
        <div class="bubble chosen">
          <small>Later Command from the user</small>
          <b>Use the compact layout.</b>
          <span class="stamp"><span v-html="glyph('check-badge', 16)"></span>One linked correction</span>
        </div>
      </div>

      <div v-else-if="id === 'BO-36'">
        <div class="event"><span class="alert" v-html="glyph('exclamation-triangle', 19)"></span>
          <span><b>Checkout test failed</b>One alert via the bus and Khala</span><small>Unassigned</small>
        </div>
        <div class="event"><span class="symbol" v-html="glyph('question-mark-circle', 19)"></span>
          <span><b>Choose a checkout layout</b>Request revision 3</span><small>With you</small>
        </div>
      </div>

      <div v-else-if="id === 'BO-39'">
        <div class="event" v-for="[host, report, age] of [
          ['Build host A', 'Claim unknown', '1 h old'], ['Build host B', 'Claimed #42 at generation 7', '6 s old']
        ]" :key="host">
          <span class="machine" :class="{ stale: age === '1 h old' }" v-html="glyph('server', 22)"></span>
          <span><b>{{ host }}</b>{{ report }}</span><small>{{ age }}</small>
        </div>
      </div>

      <div v-else-if="id === 'BO-47'" class="pair">
        <div v-for="(colors, theme) in samples" :key="theme" class="theme-sample" :style="colors">
          <small>{{ theme }}</small><b>Discard draft?</b>
          <div class="palette" aria-hidden="true"><i></i><i></i><i></i></div>
          Esc keeps your changes
        </div>
      </div>

      <div v-else-if="id === 'BO-48'" class="pair">
        <div class="tile"><small>Build order</small>
          <div v-for="[, ticket, name,, icon] in [...lanes].reverse()" :key="ticket" class="step">
            <span v-html="glyph(icon, 17)"></span>{{ ticket }} {{ name }}
          </div>
        </div>
        <div class="bubble chosen">
          <small>Required Request #42</small><b>Which checkout layout should I ship?</b>
          <span>Awaiting your Command</span>
        </div>
      </div>

      <div v-else-if="id === 'BO-51'">
        <div class="event"><small>042</small><span><b>Tool result</b>Schema matches the last release.</span></div>
        <div class="event"><small>043</small><span><b>Agent decision</b>Skip the migration.</span><small class="symbol">Exact match</small></div>
        <div class="event"><small>044</small><span><b>Test result</b>Existing orders still load.</span></div>
      </div>

      <div v-else-if="id === 'BO-52'" class="pager">
        <div>shop / dependencies</div>
        <div>└─ #41 Cart total</div>
        <div class="selected">　 └─ #42 Checkout</div>
        <div>　　 └─ #43 Receipt email</div>
        <small>End of saved tree (3 of 3)</small>
      </div>

      <div v-else-if="id === 'BO-56'" class="event">
        <span class="symbol" v-html="glyph('magnifying-glass', 18)"></span>
        <div><small>Results for “Khala”</small><b class="feature">Shared Chat</b>
          Embed a conversation in a project dashboard.
          <div class="symbol">V1 proposal (BO-49)</div>
        </div>
      </div>

      <div v-else-if="id === 'BO-58'" class="lanes">
        <div v-for="[state, ticket, name, note] in lanes" :key="ticket" class="tile">
          <small>{{ state }}</small>
          <div><small>{{ ticket }}</small><b>{{ name }}</b></div>
          <span>{{ note }}</span>
        </div>
      </div>

      <div v-else-if="id === 'BO-59'" class="detail">
        <b class="feature">Checkout</b>
        <small>Claimed by Build host B</small>
        <div class="event"><span class="alert" v-html="glyph('pause-circle', 20)"></span>
          <span><b>Layout blocked</b>Waiting on the required design Request</span>
        </div>
        <div class="bubble"><small>Reviewed 2 min ago</small>Check the total after applying a discount.</div>
      </div>

      <div v-else-if="id === 'BO-60'" class="bubble chosen">
        <small>Unsent bug report</small>
        <b>The menu covers the score after I resize the window.</b>
        <div class="attachment">
          <span class="thumbnail" aria-hidden="true"></span><span>menu.png<small>1 screenshot</small></span>
        </div>
      </div>

      <div v-else-if="id === 'BO-70'" class="phone">
        <small>Shop Request 12</small><b>Ship the checkout fix?</b>
        <div class="bubble chosen"><small>Your Command</small>Increase the text size first.</div>
        <span class="stamp"><span v-html="glyph('check', 16)"></span>Receipt for revision 3</span>
      </div>

      <div v-else-if="id === 'BO-71'" class="wearable">
        <div class="watch">
          <span class="symbol" v-html="glyph('bell', 20)"></span>
          <b>Aiur update</b><small>2 min ago</small>
        </div>
        <span class="symbol" v-html="glyph('arrow-top-right-on-square', 18)"></span>
        <div><small>Paired phone</small><b>Unlock to review</b></div>
      </div>

      <div v-else-if="id === 'BO-75'" class="voice">
        <div class="wave" aria-hidden="true">
          <i v-for="(height, i) in wave" :key="i" :style="{ height: height + 'px' }"></i>
        </div>
        <small>Playback interrupted on draft 2</small>
        <b>Which ticket is blocking the release?</b>
        <span>Review before sending</span>
      </div>

      <div v-else-if="id === 'BO-76'" class="deck">
        <div v-for="[icon, label, state] in keys" :key="label">
          <span v-html="glyph(icon, 23)"></span><b>{{ label }}</b><small>{{ state }}</small>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped src="./interface-art.css"></style>
