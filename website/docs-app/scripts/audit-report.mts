// Run with Node 24 from the repository root. No website dependencies needed.
import { readFileSync, writeFileSync } from 'node:fs'
import { historicalAudit, research, reviewed } from './audit.ts'
import { researchSeparator } from './research-copy.ts'

const { entries, totals } = historicalAudit('.')
const file = research + '/audit/REPORT.md'
const summary = Object.entries(totals).map(([key, counts]) =>
  '| ' + key + ' | ' + Object.entries(counts).map(([value, n]) => value + ' ' + n).join(researchSeparator) + ' |')
const lines = [
  '# Component implementation matrix', '',
  'Generated from the [audit records](README.md) at ' + reviewed + '. [Definitions and shared effort](../ROADMAP.md#estimates).',
  'Use the component directory in a site build to filter or sort these fields.',
  'Run `node website/docs-app/scripts/audit-report.mts --write` at the repository root to refresh this report.', '',
  '| Measure | Count across ' + entries.length + ' proposals |', '| --- | --- |', ...summary, '',
  'Click a component for its proposal or a BO identifier for the original research brief. The final column lists integration prerequisites.', '',
  '| BO | Component | Today | V1 | Approach | Remaining | Full | Confidence | Test inputs |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
]
for (const { ticket, finding: r, proposal, study } of entries.sort((a, b) => a.ticket.id.localeCompare(b.ticket.id))) {
  // This is the dated audit of the original proposals. Current guides use the reviewed names.
  const columns = ['[' + r.id + '](../' + study + ')', '[' + ticket.title + '](../' + proposal + ')',
    r.current, r.ready, r.approach, r.effort, r.full, r.confidence, ticket.depends_on.join(', ') || '—']
  lines.push('| ' + columns.join(' | ') + ' |')
}
const report = lines.join('\n') + '\n'
if (process.argv.includes('--write')) writeFileSync(file, report)
else if (readFileSync(file, 'utf8') !== report) throw new Error('Stale audit report. Refresh with --write.')
console.log('Checked ' + entries.length + ' proposals and ' + entries.flatMap(r => r.ticket.members).length + ' historical capability mappings.')
