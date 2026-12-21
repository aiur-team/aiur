import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { research } from '../scripts/audit'
import { publicSkills, type SkillDirectory } from '../scripts/skills'

declare const data: SkillDirectory
export { data }

export default defineLoader({
  watch: ['library/src/*.json', 'plan.json', 'implementation/graph.json',
    'implementation/additions/login-profiles/**/*.md', 'implementation/integration/*.json',
    'implementation/integration/POCOCK.md', 'implementation/integration/skill-*.mts',
    'implementation/tools/presentation.mjs'].map(file => '../../../' + research + '/' + file),
  load: () => publicSkills(resolve('../..'))
})
