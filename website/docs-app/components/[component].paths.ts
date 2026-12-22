import { resolve } from 'node:path'
import { userGuides } from '../scripts/usage'

// Bind one guide per route. The directory imports that same compiled page on demand.
// Keep example values and CLI placeholders literal in the Markdown and Vue parsers.
function attribute(value: unknown) {
  return JSON.stringify(value).replace(/[&<>'\u2028\u2029]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
}

export default {
  paths() {
    return userGuides(resolve('../..')).components.map(guide => ({
      params: { component: guide.slug },
      content: `<GuideEntry :guide='${attribute(guide)}' :embedded="props.embedded" :as-group="props.asGroup" @select="emit('select',$event)" @close="emit('close')" />`
    }))
  }
}
