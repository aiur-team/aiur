// Reuse the V1 study generator so optional guides stay in the reverse index.
import { syncSkillStudy } from '../../implementation/integration/skill-study.mts'
syncSkillStudy(process.argv.includes('--write'))
