// The model and code can have different results. Preserve the checked
// subject and the limits of each claim in both the guide and its JSON.
type Field = [name: string, type: string, help: string]
const plan: Field = ['plan', 'Plan', 'Approved rule, subject, revision, method, assumptions and bounds.']
const inputs: Field[] = [
  ['approved', 'Plan', 'The project’s approved plan for this check.'],
  ['captures', 'readonly Capture[]', 'Authenticated reports for one job, including reruns.'],
  ['selection?', 'Selection', 'History by default. PR Check supplies the current observation ID and attempt.']
]
const outputs: Field[] = [['result', 'Summary', 'Status, reason, limits and any failing input.']]

export const verifyGuide = {
  slug: 'verify',
  config: null,
  guidance: {
    label: 'Project evidence',
    preference: 'Choose the smallest check that answers the question.',
    boundary: 'Use a trusted report reader. Opening the view never runs a checker or grants approval.'
  },
  data: 'Leave native reports and private examples in the source project.',
  metric: 'Compare distinct inputs checked with the approved range. Keep missing cases visible.',
  referenceKind: 'call',
  referenceNote: 'These readers explain evidence supplied by the project. Neither starts a job.',
  calls: [{
    name: 'caseFor', anchor: 'signature-caseFor',
    summary: 'Identify the exact check Tests should expect.',
    signature: 'caseFor(plan) -> CaseId',
    inputs: [plan],
    outputs: [['result', 'CaseId', 'Operation, environment, kind and a digest of the plan.'] as Field]
  }, {
    name: 'inspect', anchor: 'signature-inspect',
    summary: 'Read a saved check within its original scope.',
    signature: 'inspect(approved, captures, selection?) -> Summary',
    inputs, outputs
  }]
}
