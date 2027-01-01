// A reading view of the public order. It never grants a file claim or tracks private progress.
export function activeReviews(queue, batch) {
  const permitted = new Set(batch.tickets.map(String))
  return queue.order.filter(id => {
    const row = queue.donations[id]
    return permitted.has(id) && queue.holds.includes(id) && row?.offered === true &&
      row.holds.length === 1 && row.holds[0] === 'reserved · ' + batch.reader &&
      !queue.dependencies[id]?.length
  })
}

export function reviewGuide(queue, batch) {
  const ids = activeReviews(queue, batch)
  const rows = ids.map(id => {
    const item = queue.donations[id]
    const url = 'https://github.com/aiur-team/aiur/issues/' + id
    return '- [ ] [#' + id + '](' + url + ') · P' + queue.priorities[id] + ' · **' + item.scope + '** — ' + item.outcome
  })
  return [
    '# Independent verification for ' + batch.reader,
    '',
    '[Assignment](' + batch.assignment + ') · [Shared build queue](README.md) · [File pickup](PICKUP.md)',
    '',
    'Queue ' + queue.revision + ' has ' + ids.length + ' of ' + batch.tickets.length + ' checks still reserved without other holds. Private progress stays with the contributor.',
    '',
    ...(ids.length ? [
      'Use the first listed ticket missing from your own notes. Skip anything blocked, completed, closed or reassigned. Check the current issue before continuing. Save the next ticket locally after each check. No public reply or file claim is needed.',
      '',
      'Return the rule, revision, bound, expected and observed results, one distinguishing example and any uncertainty to Carmen. Keep within the agreed session and spending limits. These checks grant no editing or publication rights.',
      '',
      '## Current checks in queue order',
      '',
      ...rows, ''
    ] : ['No checks in this batch are currently available. Review the assignment before starting other work.', '']),
    'If all listed checks are complete, revisit skipped questions and the remaining inventory in [#10405](https://github.com/aiur-team/aiur/issues/10405) within the standing research agreement. The [two-ticket trial](TRIAL.md) has separate release conditions.',
    ''
  ].join('\n')
}
