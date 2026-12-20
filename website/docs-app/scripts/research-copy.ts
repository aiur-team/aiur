// The archived research uses a print separator for adjacent fields. Unpack
// those fields at publication time, leaving source evidence and receipts intact.
export const researchSeparator = ' ' + String.fromCodePoint(183) + ' '

const component = new RegExp(researchSeparator + '(BO-\\d+(?:\\.\\d+)?(?: and BO-\\d+)?)', 'g')
const date = new RegExp(researchSeparator + '(?=\\d{1,2} [A-Z][a-z]+ 20\\d\\d)')
const cases = new RegExp(researchSeparator + '(#\\d+[^.]+)\\.\\*\\*')

// Only the V1 articles include research excerpts. Keep heading slugs, links
// and code intact. Table cells can contain several independently useful facts.
export function researchCopy(text: string) {
  if (!text.includes(researchSeparator)) return text
  return text.split('\n').map(line => {
    if (!line.includes(researchSeparator) || line.startsWith('#')) return line
    const labeled = line.replace(component, ' ($1)').replace(date, ' on ')
    if (line.startsWith('- **BO-')) return labeled.replace(researchSeparator, ' uses ')
    if (/^\d+\. \*\*BO-/.test(line)) return labeled.replace(cases, ' (issues $1).**')
    return labeled.split(researchSeparator).join('<br>')
  }).join('\n')
}
