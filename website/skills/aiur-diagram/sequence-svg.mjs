// These functions run inside an isolated Playwright page on a local Archify export.
export function packSequence({source, hash}) {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  const notice = doc.querySelector('#archify-software-notices')
  if (root.localName !== 'svg' || !notice || doc.querySelector('script,foreignObject,a,image')) {
    throw Error('Expected an attributed static sequence')
  }

  // Keep native geometry and the theme rules it uses. Use Archify's system font
  // fallback instead of embedding all font subsets and a second drawing preset.
  const style = doc.querySelector('style')
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(style.textContent)
  const active = [...sheet.cssRules].filter(rule =>
    (rule instanceof CSSStyleRule && doc.querySelector(rule.selectorText)) ||
    (rule instanceof CSSMediaRule && rule.conditionText === '(prefers-color-scheme: light)'))
    .map(rule => rule.cssText).join('\n')
  const variables = new Set([...active.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]))
  const comments = style.textContent.match(/\/\*[\s\S]*?\*\//g)
  const rules = active.replace(/(--[\w-]+): [^;{}]*;/g, (declaration, key) =>
    variables.has(key) ? declaration : '').replace(/ +/g, ' ')
  // The handbook is narrower than Archify's viewer. Increase actor text and
  // raise light-theme message contrast on the white label from 3.77 to 5.48.
  style.textContent = comments.join('\n') + '\n' + rules + `
    svg [data-node-id] text[data-node-label] { font-size: 13px; }
    svg [data-node-id] text.t-muted { font-size: 10px; }
    @media (prefers-color-scheme: light) { svg .t-edge-emphasis { fill: #047857; } }`

  // A standalone image has no focus mode or clickable nodes.
  for (const node of doc.querySelectorAll('*')) {
    for (const attr of node.getAttributeNames()) {
      if (/^on/i.test(attr)) throw Error('Unexpected event handler')
      if (['style', 'tabindex', 'aria-pressed'].includes(attr) ||
          (attr === 'role' && node.getAttribute(attr) === 'button') ||
          (attr === 'aria-label' && node.hasAttribute('data-node-id')) ||
          /^data-(composition|motion|animation)/.test(attr)) node.removeAttribute(attr)
    }
  }
  const names = new Map([...doc.querySelectorAll('[data-node-id]')].map(node =>
    [node.dataset.nodeId, node.querySelector('text').textContent]))
  const transcript = [...doc.querySelectorAll('[data-edge-id]')].map(({dataset: e}) =>
    names.get(e.edgeFrom) + ' to ' + names.get(e.edgeTo) + ' — ' + e.edgeLabel)
  doc.querySelector('desc').textContent += ' ' + transcript.join('. ')

  // Remove viewer margins without moving a participant, label, lifeline or arrow.
  const cards = [...doc.querySelectorAll('[data-node-id] rect.c-mask')]
  const x = Number(cards[0].getAttribute('x')) - 16
  const y = Number(cards[0].getAttribute('y')) - 16
  const last = cards.at(-1)
  const width = Number(last.getAttribute('x')) + Number(last.getAttribute('width')) + 16 - x
  const lines = [...doc.querySelectorAll('path[stroke-dasharray="3,7"]')]
  const height = Math.max(...lines.map(n => Number(n.getAttribute('d').split(' ').at(-1)))) + 16 - y
  if (cards.length !== 3 || lines.length !== 3 || !(width > 0 && height > 0)) throw Error('Unexpected layout')
  const grid = doc.querySelector('rect[fill="url(#grid)"]')
  grid.setAttribute('width', root.getAttribute('width'))
  grid.setAttribute('height', root.getAttribute('height'))
  root.setAttribute('viewBox', [x, y, width, height].join(' '))
  root.setAttribute('width', width * 2)
  root.setAttribute('height', height * 2)
  root.setAttribute('data-source-sha256', hash)
  const svg = new XMLSerializer().serializeToString(root).replace(/>\s+</g, '><') + '\n'
  if (svg.includes('data:font') || /(?:@import|<script|url\(["']?https?:)/i.test(svg)) throw Error('Unneeded resource')
  if (!svg.includes(source.match(/<metadata[\s\S]*?<\/metadata>/)[0]) || !source.match(/\/\*[\s\S]*?\*\//g).every(c => svg.includes(c))) {
    throw Error('Keep all Archify, icon and font notices')
  }
  return svg
}

export async function checkGeometry({id, actors, messages}) {
  await document.fonts.ready
  const check = (valid, why) => { if (!valid) throw Error(id + ' ' + why) }
  const frame = document.documentElement.viewBox.baseVal
  const cards = [...document.querySelectorAll('[data-node-id]')]
  const arrows = [...document.querySelectorAll('[data-edge-id]')]
  const path = ['caller', 'component', 'peer', 'component', 'caller']
  check(cards.length === 3 && arrows.length === 4, 'missing actors or edges')
  const labels = [...document.querySelectorAll('text')].map(text => text.getBBox())
  for (const [index, box] of labels.entries()) {
    check(box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width &&
      box.y + box.height <= frame.y + frame.height, 'label outside canvas')
    for (const peer of labels.slice(index + 1)) {
      check(box.x + box.width <= peer.x || peer.x + peer.width <= box.x ||
        box.y + box.height <= peer.y || peer.y + peer.height <= box.y, 'overlapping labels')
    }
  }
  const centers = new Map()
  cards.forEach((node, i) => {
    const card = node.querySelector('rect.c-mask').getBBox()
    centers.set(node.dataset.nodeId, card.x + card.width / 2)
    check(node.querySelector('text').textContent === actors[i], 'actor mismatch')
    for (const text of node.querySelectorAll('text')) {
      const box = text.getBBox()
      check(box.x >= card.x + 2 && box.x + box.width <= card.x + card.width - 2 &&
        box.y >= card.y && box.y + box.height <= card.y + card.height, 'participant label overflow')
    }
  })
  arrows.forEach((edge, i) => {
    const text = edge.querySelector('text')
    const box = text.getBBox()
    const from = centers.get(edge.dataset.edgeFrom)
    const to = centers.get(edge.dataset.edgeTo)
    const line = edge.querySelector('path')
    const start = line.getPointAtLength(0)
    const end = line.getPointAtLength(line.getTotalLength())
    check(text.textContent === messages[i], 'message mismatch')
    check(edge.dataset.edgeFrom === path[i] && edge.dataset.edgeTo === path[i+1], 'message direction')
    check(box.x >= Math.min(from,to) + 2 && box.x + box.width <= Math.max(from,to) - 2 &&
      box.y + box.height < start.y, 'message crosses a lifeline or arrow')
    check(Math.abs(start.x - from) < 8 && Math.abs(end.x - to) < 8, 'misaligned arrow')
  })
}
