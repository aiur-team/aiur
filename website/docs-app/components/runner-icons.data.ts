import { readFileSync } from 'node:fs'
import { defineLoader } from 'vitepress'

// The Archify export embeds fonts and a full diagram. Keep just its 16px
// line drawings for the noncomponent nodes of the responsive view.
const source = '../public/diagrams/group-runner/group-runner.architecture.svg'
declare const data: Record<string,string>
export { data }
export default defineLoader({
  watch: ['../' + source],
  load() {
    const svg = readFileSync(source, 'utf8')
    const icons: Record<string,string> = {}
    for (const [,name,shapes] of svg.matchAll(/data-semantic-sigil="([\w-]+)"[^>]*><rect class="sigil-badge"[^>]*\/>(.*?)<\/g>/gs)) {
      if (!/^(?:<(?:rect|path|circle)(?: (?:d|x|y|width|height|rx|cx|cy|r|class)="[\w. ,\-]+")+\/>)+$/.test(shapes))
        throw Error('Review the Archify icon geometry for ' + name)
      icons[name] = shapes
    }
    return icons
  }
})
