// Run with Node 24 from the repository root. No website dependencies needed.
import { readFileSync, writeFileSync } from 'node:fs'
import { assemble, research } from './audit.ts'
import { researchSeparator } from './research-copy.ts'

const { directory: d, entries } = assemble('.')
const file = research + '/audit/REPORT.md'
const summary = Object.entries(d.totals).map(([key, counts]) =>
  '| ' + key + ' | ' + Object.entries(counts).map(([value, n]) => value + ' ' + n).join(researchSeparator) + ' |')
const lines = [
  '# Component implementation matrix', '',
  'Generated from the [audit records](README.md) at ' + d.reviewed + '. [Definitions and shared effort](../ROADMAP.md#estimates).',
  'Use the component directory in a site build to filter or sort these fields.',
  'Run `node website/docs-app/scripts/audit-report.mts --write` at the repository root to refresh this report.', '',
  '| Measure | Count across ' + d.rows.length + ' proposals |', '| --- | --- |', ...summary, '',
  'Click a component for its proposal or a BO identifier for the original research brief. The final column lists integration prerequisites.', '',
  '| BO | Component | Today | V1 | Approach | Remaining | Full | Confidence | Test inputs |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
]
for (const entry of [...entries].sort((a, b) => a.summary.id.localeCompare(b.summary.id))) {
  const { summary: r, proposal, study } = entry
  // This is the dated audit of the original proposals. Current guides use the reviewed names.
  const columns = ['[' + r.id + '](../' + study + ')', '[' + entry.ticket.title + '](../' + proposal + ')',
    r.current, r.ready, r.approach, r.effort, r.full, r.confidence, r.dependencies.join(', ') || '—']
  lines.push('| ' + columns.join(' | ') + ' |')
}
const report = lines.join('\n') + '\n'
if (process.argv.includes('--write')) writeFileSync(file, report)
else if (readFileSync(file, 'utf8') !== report) throw new Error('Stale audit report. Refresh with --write.')
console.log('Checked ' + d.rows.length + ' proposals and ' + d.rows.flatMap(r => r.members).length + ' historical capability mappings.')
