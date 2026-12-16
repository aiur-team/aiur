<script setup lang="ts">
import { withBase } from 'vitepress'
import { glyph } from '../../src/home/glyphs.js'
const guides = [
  ['command-line', 'Run Aiur', 'Install the CLI, initialize a repository and check your first run.', '/guide/quick-start'],
  ['adjustments-horizontal', 'Configure a project', 'Set the tracker, agent, workflow and machine defaults.', '/reference/configuration'],
  ['window', 'Follow a build', 'Inspect activity, decisions and recovery in the dashboard.', '/guide/dashboard-and-telemetry'],
  ['code-bracket', 'Use one API', 'Read ticket details or add the activity board to another app.', '/apis/build-activity']
]
</script>

<template>
  <section class="book-cover">
    <a class="cover-image" :href="withBase('/guide/dashboard-and-telemetry')" aria-label="Explore the dashboard">
      <img :src="withBase('/images/dashboard/build-dark.png')" alt="" />
    </a>
    <div class="kicker">Aiur V0 · Operator guide</div>
    <h1 id="overview">Run Aiur V0</h1>
    <p>Use this guide for the tracker, CLI and dashboard in Aiur V0. For the new component plan, see <a :href="withBase('/')">Aiur V1</a>.</p>
    <div class="book-actions">
      <VPButton theme="brand" text="Quick start" href="/guide/quick-start" />
      <VPButton theme="alt" text="CLI reference" href="/reference/cli" />
    </div>
  </section>
  <div class="book-links">
    <a v-for="[icon,name,description,path] in guides" :key="path" :href="withBase(path)">
      <span v-html="glyph(icon, 23)"></span>
      <strong>{{ name }}</strong>{{ description }}
    </a>
  </div>
</template>

<style scoped>
:global(.v0-handbook .VPDoc .content-container) { max-width: 950px; }
.book-cover {
  position: relative;
  isolation: isolate;
}
.cover-image { display: none; }
@media(min-width: 1180px) {
  .book-cover p { width: 56%; }
  .cover-image {
    position: absolute; display: flex; right: 0; top: 0; width: 37%; height: 100%;
    align-items: center; justify-content: center;
    background: repeating-linear-gradient(62deg, transparent 0 17px, var(--aiur-line) 17px 18px);
  }
  .cover-image img {
    width: 90%; height: 94%; object-fit: cover; object-position: 50% 36%; border-radius: 8px; transform: rotate(3deg); border: 1px solid var(--aiur-line);
    box-shadow: 0 10px 32px -14px rgba(0,0,0,.55);
  }
  .cover-image:hover img { transform: rotate(0); }
}
.book-cover .kicker { text-transform: uppercase; letter-spacing: .12em; color: var(--vp-c-brand-1); }
.book-cover h1 { margin: 14px 0; line-height: 1.06; }
.book-cover p { max-width: 500px; font-size: 18px; }
.book-actions { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 24px; }
.book-links { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 34px 0 16px; }
.book-links a {
  border-radius: 12px; border: 1px solid var(--aiur-line); padding: 22px;
  background: color-mix(in srgb, var(--vp-c-text-1) 3%, transparent);
  display: grid; gap: 6px; color: var(--vp-c-text-2); font-size: 15px; line-height: 1.5; text-decoration: none;
}
.book-links a:hover { border-color: var(--vp-c-brand-1); }
.book-links span { color: var(--vp-c-brand-1); }
.book-links strong { font-size: 18px; color: var(--vp-c-text-1); }
@media (max-width: 680px) {
  .book-links { grid-template-columns: 1fr; }

  .book-cover p { max-width: none; }
}
</style>
