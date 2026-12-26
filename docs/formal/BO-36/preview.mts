// The origin names the actual source, object and revision of a message, and only when that is proven. Otherwise it is null.
export type Unread = { channel: 'bus' | 'chat' | 'mailbox', origin: string | null, id: string, text: string }
export type WeakerPreview = 'count each copy' | 'equal text is one message' | 'open the mailbox' | 'count before the access check' | 'an unproven copy is the same'

/** The unread messages that the reader may see. Reading a mailbox marks it as read, so it is never opened here. */
export function previewUnread(items: readonly Unread[], members: readonly string[], weaker?: WeakerPreview) {
  const seen = new Map<string, Unread>()
  let opened = 0
  for (const item of items) {
    if (!members.includes(item.channel) && weaker !== 'count before the access check') continue
    if (item.channel === 'mailbox' && weaker !== 'open the mailbox') continue
    if (item.channel === 'mailbox') opened++
    const origin = item.origin ?? (weaker === 'an unproven copy is the same' ? 'bus/1' : null)
    const copy = 'copy ' + item.channel + ' ' + item.id, same = weaker === 'equal text is one message' ? item.text : origin && 'origin ' + origin
    const key = weaker === 'count each copy' ? copy : same ?? copy
    if (!seen.has(key)) seen.set(key, item)
  }
  return { count: seen.size, shown: [...seen.values()].map(item => item.id).sort(), opened, gaps: members.includes('mailbox') && weaker !== 'open the mailbox' ? ['mailbox'] : [] }
}

/** Every list of up to three messages. */
export function previews(weaker?: WeakerPreview) {
  const pool: Unread[] = (['bus', 'chat', 'mailbox'] as const).flatMap(channel => ['bus/1', 'bus/2', null].map(origin => ({ channel, origin, id: channel + (origin ?? '?'),
    text: 'same words' }))), found = new Set<string>()
  let count = 0, total = 0
  const sets = [[], ...pool.map(a => [a]), ...pool.flatMap(a => pool.map(b => [a, b])), ...pool.flatMap(a => pool.flatMap(b => pool.map(c => [a, b, c])))]
  for (const items of sets) for (const members of [[], ['bus'], ['chat'], ['bus', 'chat'], ['bus', 'chat', 'mailbox']]) {
    const result = previewUnread(items, members, weaker), readable = items.filter(item => item.channel !== 'mailbox' && members.includes(item.channel))
    count++
    total += result.count
    const proven = new Set(readable.flatMap(item => item.origin ?? [])), unproven = new Set(readable.filter(item => !item.origin).map(item => item.channel))
    if (result.opened) found.add('marked as read')
    else if (result.count > proven.size + unproven.size) found.add(readable.length < result.count ? 'private count shown' : 'counted twice')
    else if (result.count < proven.size + unproven.size) found.add('message hidden')
    // The shown items are readable ones, one for each proven origin and one for each unproven item.
    const source = (id: string) => readable.find(item => item.id === id), origins = result.shown.map(id => source(id)?.origin ?? id).sort()
    if (JSON.stringify(origins) !== JSON.stringify([...proven, ...readable.filter(item => !item.origin && unproven.delete(item.channel)).map(item => item.id)].sort())) found.add('wrong message')
    if (members.includes('mailbox') && !result.gaps.length) found.add('gap hidden')
  }
  return { count, total, found: [...found].sort() }
}
