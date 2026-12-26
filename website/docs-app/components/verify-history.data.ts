import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import type { Proof } from '../../../components/verify/src/page'
import { publicHistory } from '../scripts/verify-history.mjs'

declare const data: Proof[]
export { data }

const source = 'components/verify/examples/public.json'
export default defineLoader({
  watch: ['../../../' + source],
  load() {
    return publicHistory(JSON.parse(readFileSync(resolve('../..', source), 'utf8')))
  },
})
