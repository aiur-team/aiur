// The issue and offline brief inherit the same public action from the donor's setup.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export const donationNotice = 'If enabled at setup, post only the model ID before editing.'

const guides: Record<string, string> = {
  overview:'launch/OVERVIEW.md', planning:'launch/PLANNING.md', progress:'launch/PROGRESS.md',
  cycle:'launch/REVIEW-CYCLE.md', routing:'launch/MODEL-REGISTRY.md', sessions:'launch/SESSIONS.md',
  cloud:'launch/CLOUD.md', scope:'integration/SCOPE.md', study:'integration/EXPERIMENTS.md',
  github:'integration/FRESHNESS.md', abcd:'../benchmark/ABCD.md'
}
const studies: Record<string, string> = {
  harness:'integration/HARNESS.md', intake:'integration/INTAKE.md', loops:'integration/LOOPS.md',
  handoffs:'integration/HANDOFFS.md', verification:'integration/ASSURANCE.md', formal:'integration/VERIFICATION.md',
  gateways:'integration/GATEWAYS.md', impact:'integration/IMPACT.md', capacity:'integration/HOST-CAPACITY.md',
  khala:'integration/KHALA.md', providers:'launch/PROVIDERS.md', 'aiur-claude':'launch/AIUR-CLAUDE.md'
}

// Keep the original study preface. Never turn a command argument into a path.
export function guideText(key:string, root:string, intro:string) {
  const study=Object.hasOwn(studies,key)
  if(!study && !Object.hasOwn(guides,key))return
  const path=study ? studies[key] : guides[key]
  return (study ? intro+'\n\n' : '')+readFileSync(join(root,path),'utf8').trim()
}
