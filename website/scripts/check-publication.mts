import { readFileSync } from 'node:fs'
import { publication, readPublication } from '../../components/documentation-site/src/publication.ts'

const [path, response, href] = process.argv.slice(2)
const expected = readPublication(readFileSync(path, 'utf8'))
if (!expected || (process.env.DEPLOYED_SHA && expected.revision !== process.env.DEPLOYED_SHA)) {
  console.error('Built docs need the deployed commit and a complete VitePress page map.')
  process.exit(1)
}

// The shell passes a fresh response only after curl finishes successfully with HTTP 200.
if (response) {
  const live = readPublication(readFileSync(response, 'utf8'))
  const url = new URL(href)
  const production = url.origin === 'https://aiur.team' && url.pathname.startsWith('/docs/')
  console.log(publication(expected, live && {
    ...live, origin: production ? 'production' : 'preview', status: 200,
  }))
}
