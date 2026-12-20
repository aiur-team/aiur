// Publish a static Archify export. Keep the embedded font license and software notices intact.
import { readFileSync, writeFileSync } from 'node:fs'

export function prepareSvg(svg, spec) {
  if (!svg.includes('id="archify-software-notices"') || !svg.trimEnd().endsWith('</svg>') ||
      /<(?:script|foreignObject)\b|\son\w+\s*=/i.test(svg)) {
    throw new Error('Inspect the export. Expected a static Archify SVG with software notices.')
  }
  // The interactive viewer handles focus. Its controls have no action in a static file.
  if (spec?.cards?.length) {
    const summary = spec.cards.flatMap(card => card.items).join(' ')
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    svg = svg.replace('</desc>', () => ' ' + summary + '</desc>')
  }
  return svg
    .replace(/(<g\b[^>]*\bdata-node-id="[^"]+"[^>]*>)\s*<title>[^<]*<\/title>/g, (_, node) => {
      const group = node.replace(/ (?:tabindex="0"|role="button"|aria-label="Focus [^"]*"|aria-pressed="false")/g, '')
      // Keep each row of the card on its own line in the native SVG tooltip.
      const rows = [...group.matchAll(/data-node-(?:label|sublabel|tag|context)="([^"]+)"/g)]
      return group + '<title>' + rows.map(match => match[1]).join('\n') + '</title>'
    })
    // Preserve all license text while compacting CSS and XML formatting.
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, css =>
      css.replace(/(\/\*[\s\S]*?\*\/)|\s*\n\s*/g, (_, comment) => comment ?? ' '))
    .replace(/>\s*\n\s*</g, '><')
}

if (import.meta.main) {
  const [source, destination, json, ...extra] = process.argv.slice(2)
  if (!source?.endsWith('.svg') || !destination?.endsWith('.svg') || source === destination ||
      (json && !json.endsWith('.json')) || extra.length) {
    throw new Error('Usage: node prepare-svg.mjs exported.svg public.svg [diagram.json]')
  }
  const spec = json && JSON.parse(readFileSync(json, 'utf8'))
  writeFileSync(destination, prepareSvg(readFileSync(source, 'utf8'), spec))
}
