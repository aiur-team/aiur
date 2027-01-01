// Convert verified V1 deliveries into the public map consumed by Donate.
// Only outstanding issues belong in dependencies. No queue rank can clear an open input.
export function deliveryMap(inputs, open, landed, followUps, reviewed = {}) {
  const result = {}
  if (!reviewed || typeof reviewed !== 'object' || Array.isArray(reviewed)) throw Error('Expected issue to PR map')
  const keys = new Set([...inputs.map(String), ...Object.keys(reviewed)])
  for (const key of keys) {
    if (!/^[1-9][0-9]*$/.test(key) || !Number.isSafeInteger(Number(key))) throw Error('Invalid issue number')
    if (open.has(Number(key))) {
      if (Object.hasOwn(reviewed,key)) throw Error('Previously completed input is open #' + key)
      continue
    }
    const receipt = landed.get(Number(key)) ?? followUps?.[key]
    if (!Number.isSafeInteger(receipt?.pr) || receipt.pr <= 0 || !/^[0-9a-f]{40}$/.test(receipt.sha))
      throw Error('Missing delivery for #' + key)
    if (Object.hasOwn(reviewed,key) && receipt.pr !== reviewed[key]) throw Error('Changed delivery for #' + key)
    result[key] = receipt.pr
  }
  return result
}
