// Run with Node 24. The normal website build only needs the checked-in SVGs.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { prepareSvg } from './prepare-svg.mjs'
import { packSequence, checkGeometry } from './sequence-svg.mjs'
import { displayName, isDeferred } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'

const site = resolve(import.meta.dirname, '../..')
const output = join(site, 'public/diagrams/examples')
const read = file => JSON.parse(readFileSync(file, 'utf8'))
const plan = read(join(site, '../docs/research/2026-12-15-aiur-v1-component-review/plan.json'))
const stories = ['01-20', '21-40', '41-60', '61-78'].flatMap(file =>
  read(join(site, 'docs-app/components/profiles', file + '.json')))
assert.deepEqual(stories.map(s => s.id), plan.tickets.map(t => t.id).filter(id => !isDeferred(id)).sort(), 'Check the guide order')
// BO-01 has a four-party recovery example in website/diagrams.
const profiles = stories.filter(s => s.id !== 'BO-01')
const [command, ...ids] = process.argv.slice(2)
const selected = ids.length ? ids.map(id => {
  const story = profiles.find(s => s.id === id)
  assert(story, 'Expected a published component with an example')
  return story
}) : profiles
assert.equal(new Set(selected).size, selected.length, 'Duplicate example')

// Use the native Archify icon vocabulary, selected by the component's existing icon.
const icons = {
  gateway: ['github-mark', 'puzzle-piece'],
  lock: ['lock-closed', 'qr-code'],
  doc: ['document-check', 'clipboard-document-list', 'ticket', 'document-text', 'document-duplicate', 'book-open'],
  search: ['document-magnifying-glass', 'magnifying-glass', 'academic-cap', 'bug-ant'],
  chart: ['beaker', 'chart-pie', 'chart-bar', 'presentation-chart-line', 'signal-pulse', 'banknotes'],
  filter: ['adjustments-horizontal', 'scale', 'wallet'],
  queue: ['queue-list', 'merge-branches', 'share', 'squares-plus'],
  cache: ['square-2-stack', 'square-3-stack-3d', 'archive-box', 'folder-open', 'folder-plus'],
  server: ['server', 'server-stack', 'cpu-chip', 'computer-desktop', 'cube-transparent'],
  terminal: ['command-line', 'code-bracket', 'code-bracket-square', 'window', 'play-circle'],
  mail: ['paper-airplane', 'chat-bubble-left-right', 'chat-bubble-bottom-center-text', 'chat-bubble-oval-left-ellipsis', 'inbox-stack'],
  bell: ['exclamation-triangle', 'bell', 'bell-alert', 'watch-face'],
  person: ['user-circle', 'question-mark-circle'],
  sync: ['arrows-pointing-out', 'arrows-right-left', 'signal', 'link'],
  frontend: ['swatch', 'rectangle-group', 'view-columns', 'squares-deck', 'camera'],
  tool: ['wrench-screwdriver', 'fire', 'sparkles'],
  upload: ['rocket-launch'],
  mobile: ['device-phone-mobile'],
  globe: ['language', 'globe-alt'],
  success: ['heart', 'check-badge', 'clipboard-document-check'],
  security: ['shield-check'],
  messagebus: ['speaker-wave', 'sound-wave', 'microphone'],
  calendar: ['calendar-days']
}

function example({id, actors, messages, detail}) {
  const ticket = plan.tickets.find(t => t.id === id)
  assert.equal(actors.length, 3, id)
  assert.equal(messages.length, 4, id)
  for (const s of [...actors, ...messages, detail]) assert(s.trim() && !/[<>\n]/.test(s), id)
  const icon = Object.keys(icons).find(key => icons[key].includes(ticket.icon))
  assert(icon, id + ' needs an Archify icon for ' + ticket.icon)
  const caller = /agent|worker|launcher|dispatcher/i.test(actors[0]) ? 'bot'
    : /terminal|script|tool|app|client|phone|panel|editor|page|build|dashboard/i.test(actors[0]) ? 'terminal' : 'person'
  const peer = /history|records|store|samples|log|snapshot|journal|observations|files/i.test(actors[2]) ? 'database'
    : /device|phone|watch/i.test(actors[2]) ? 'mobile'
    : /user|owner|responder/i.test(actors[2]) ? 'person' : 'external'
  const path = ['caller', 'component', 'peer', 'component', 'caller']
  // Budget 6.6 Archify units per message character and leave room for both lifelines.
  const width = Math.max(768, 3 * Math.ceil(6.6 * Math.max(...messages.map(m => m.length)) + 47))
  return {
    schema_version: 1, diagram_type: 'sequence',
    meta: {
      title: 'V1 proposal for ' + displayName(ticket), locale: 'en',
      output: id + '.sequence.html', quality_profile: 'showcase', feedback_links: false,
      viewBox: [width, 480], column_fit: 'spread', legend: { mode: 'hidden' }, animation: 'none'
    },
    participants: actors.map((label, i) => ({
      id: path[i], type: ['frontend', 'backend', 'external'][i], label,
      sublabel: ['Caller', 'V1 proposal', 'Peer'][i],
      icon: [caller, icon, peer][i], ...(i === 1 && { emphasis: true })
    })),
    messages: messages.map((label, i) => ({
      id: 'step-' + (i + 1), from: path[i], to: path[i + 1],
      label, variant: i < 2 ? 'emphasis' : 'return', y: 172 + i * 66
    })),
    cards: [{title: 'Example', dot: 'cyan', items: [detail]}]
  }
}

const digest = data => createHash('sha256').update(data).digest('hex')
const input = story => JSON.stringify(example(story), null, 2) + '\n'

async function render(story, page, bin, scratch) {
  const id = story.id
  const cwd = join(scratch, id)
  mkdirSync(cwd)
  const data = input(story)
  const name = id + '.sequence'
  writeFileSync(join(cwd, name + '.json'), data)
  const tool = (file, ...args) => promisify(execFile)(process.execPath, [join(bin, file), ...args], {cwd})
  const {stdout} = await tool('archify.mjs', 'finalize', 'sequence', name + '.json', name + '.html',
    '--quality', 'showcase', '--json', '--no-update-notice')
  const receipt = JSON.parse(stdout)
  assert(receipt.ok && ['validate', 'deliver', 'check', 'browser-check'].every(k => receipt.gates[k] === 'pass'), id)
  await tool('export-svg.mjs', name + '.html', name + '.svg', 'auto')
  const source = readFileSync(join(cwd, name + '.svg'), 'utf8')
  await page.goto('about:blank')
  const svg = prepareSvg(await page.evaluate(packSequence, {source, hash: digest(data)}))
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({colorScheme})
    await page.goto('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'))
    await page.evaluate(checkGeometry, story)
  }
  writeFileSync(join(output, id + '.svg'), svg)
  console.log(id, Buffer.byteLength(svg), 'bytes, showcase and both theme checks passed')
}

if (command === '--check') {
  const internalLabel = /<(?:title|desc|text)\b[^>]*>[^<]*(?:\b(?:BO-\d{2}|V1-\d{2}-[A-Z])\b|#\d{4,}\b)/
  for (const story of selected) {
    const svg = readFileSync(join(output, story.id + '.svg'), 'utf8')
    assert(!internalLabel.test(svg), story.id + ' shows an internal identifier')
    assert(svg.includes('data-source-sha256="' + digest(input(story)) + '"'), 'Regenerate ' + story.id)
    assert(prepareSvg(svg) === svg, 'Check the static export for ' + story.id)
    for (const label of [...story.actors, ...story.messages]) {
      assert(svg.includes('>' + label.replaceAll('&', '&amp;') + '</text>'), story.id + ' missing ' + label)
    }
  }
  console.log(selected.length, 'sequence sources match')
} else if (command === '--render') {
  assert(process.env.ARCHIFY_BIN, 'Set ARCHIFY_BIN to the pinned bin directory in the diagram skill')
  const bin = resolve(process.env.ARCHIFY_BIN)
  const renderer = read(join(bin, '../package.json'))
  assert(renderer.name === 'archify' && renderer.version === '3.4.0', 'Use the pinned Archify checkout')
  const {chromium} = createRequire(join(site, 'docs-app/package.json'))('@playwright/test')
  const scratch = mkdtempSync(join(tmpdir(), 'aiur-sequences-'))
  console.log('Native sources and showcase receipts in', scratch)
  mkdirSync(output, {recursive: true})
  const browser = await chromium.launch({executablePath: process.env.ARCHIFY_CHROME})
  try {
    const queue = selected.values()
    const failed = []
    const worker = async () => {
      const page = await browser.newPage()
      await page.route('**/*', r => r.abort())
      for (const story of queue) {
        try {
          await render(story, page, bin, scratch)
        } catch (error) {
          failed.push(story.id)
          console.error(story.id, error.message)
        }
      }
    }
    await Promise.all(Array.from({length: Math.min(2, selected.length)}, worker))
    assert(!failed.length, 'Inspect the receipts for ' + failed.join(', '))
  } finally {
    await browser.close()
  }
} else {
  throw Error('Choose --render or --check with optional BO identifiers')
}
