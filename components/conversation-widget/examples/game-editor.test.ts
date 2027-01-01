// The example editor in a real browser. The composer, the media lifecycle, the Request card and the Request writer are the real ones.
// The writer runs here. The network between both, the chat owner, the recorder, the upload and the accounts are simulated.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test, { after, before } from 'node:test'
import { request as questions, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as answers, type Response } from '../../request/request-service/respond.ts'
import type { Review } from '../../request/request-service/review.ts'
import type { renderRequest } from '../../request/request-widget/card.ts'
import { address, openPage, startBrowser } from '../../ui-kit/test/browser.ts'
import type { SavedDraft } from '../src/bind.ts'
import type { mountReviewThread, OpenChoice, ReviewHost } from './game-editor.ts'

type Call = { id: number, name: string, args: unknown[] }
type Thread = ReturnType<typeof mountReviewThread>
/** What the page keeps. Drafts and screenshots are private to each account. The open choices share one storage, as in one browser profile. */
type World = {
  thread: Thread, second?: Thread, host: ReviewHost, calls: Call[], replies: Map<number, (value: unknown) => void>
  storage: Map<string, { drafts: Map<string, SavedDraft>, screenshots: Map<string, { slot: string, file: File }[]>, choices: Map<string, readonly OpenChoice[]> }>
  recorder: { say(text: string): void, final: string, ended: number }, uploads: string[], releases: string[], failUpload: boolean
  /** Uploads wait here while `slow` is set. */
  slow: boolean, finish: (() => void)[]
}
declare const kit: { mountReviewThread: typeof mountReviewThread, renderRequest: typeof renderRequest, w: World }

const source = (path: string) => stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), 'utf8')).replace(/(from ')[^']*\/([\w-]+)\.ts'/g, "$1./$2.js'")
const pixel = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')
let browser: Awaited<ReturnType<typeof startBrowser>>
before(async () => {
  browser = await startBrowser({
    [address]: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Editor</title><link rel="icon" href="data:,">
<body><main></main><script type="module">import { mountReviewThread } from './game-editor.js'; import { renderRequest } from './card.js'; globalThis.kit = { mountReviewThread, renderRequest }</script>`,
    [address + 'game-editor.js']: source('./game-editor.ts'), [address + 'bind.js']: source('../src/bind.ts'), [address + 'media.js']: source('../src/media.ts'), [address + 'card.js']: source('../../request/request-widget/card.ts'), [address + 'review.js']: source('../../request/request-widget/review.ts'),
  })
})
after(() => browser?.close())

/** Mount the panel for one account, as the editor does after a sign-in or a reload of the page. */
function mount(account: string, withRequest: boolean, pixel: string) {
  const w: World = kit.w ??= { calls: [], replies: new Map(), storage: new Map(), recorder: { say() {}, final: 'approved', ended: 0 }, uploads: [], releases: [], failUpload: false, slow: false, finish: [] } as unknown as World
  let last = Math.max(0, ...w.replies.keys())
  const call = (name: string, ...args: unknown[]) => new Promise<never>((resolve, reject) => {
    const id = ++last
    w.replies.set(id, value => { if (value === 'LOST') reject(new Error('connection lost')); else resolve(value as never) })
    w.calls.push({ id, name, args: [account, ...args] })
  })
  if (!w.storage.has(account)) w.storage.set(account, { drafts: new Map(), screenshots: new Map(), choices: w.storage.values().next().value?.choices ?? new Map() })
  w.thread?.dispose()
  w.second?.dispose()
  w.second = undefined
  const host: ReviewHost = w.host = {
    scope: { account, project: 'garden', thread: 'menu' }, ...w.storage.get(account)!,
    send: message => call('send', message), lookup: key => call('lookup', key),
    dictation: { async start({ onPartial }) { w.recorder.say = onPartial; return { setMuted() {}, stop: () => { w.recorder.ended++; return w.recorder.final }, cancel() { w.recorder.ended++ } } } },
    async upload(file, { target }) { w.uploads.push(target.scope.account + ' ' + await file.text()); if (w.slow) await new Promise<void>(resolve => { w.finish.push(resolve) }); if (w.failUpload) return false; const id = target.scope.account + '/' + file.name; return { id, release() { w.releases.push(id) } } },
    ...(withRequest && { request: { id: 'layout', client: { read: id => call('read', id), submit: answer => call('submit', answer) }, choices: w.storage.get(account)!.choices, confirm: answer => call('confirm', answer),
      picture: hash => hash.startsWith('lost') ? null : hash.startsWith('web') ? '/api/' + hash : pixel + '#' + hash } }),
  }
  w.thread = kit.mountReviewThread(document.querySelector('main')!, host)
}

function look() {
  const panel = document.querySelector('.review'), text = (name: string) => panel?.querySelector('.review-' + name)?.textContent ?? null
  return { request: text('request'), pictures: [...panel?.querySelectorAll('img') ?? []].map(node => node.src.split('#')[1]), text: panel?.querySelector('textarea')?.value ?? null, heard: text('heard'), files: [...panel?.querySelectorAll('.review-files li') ?? []].map(node => node.firstChild!.textContent), said: text('status'),
    send: panel ? !panel.querySelector<HTMLButtonElement>('.review-send')!.disabled : null, buttons: [...panel?.querySelectorAll('button') ?? []].filter(node => !node.hidden && !node.disabled).map(node => node.textContent), wide: document.documentElement.scrollWidth > innerWidth }
}
const press = (label: string) => { const node = [...document.querySelectorAll('button')].find(node => node.textContent === label && !node.hidden); if (!node) throw new Error('no button ' + label); node.click(); return null }
const type = (text: string) => { const field = document.querySelector('textarea')!; field.value = text; field.dispatchEvent(new Event('input')); return null }
const choose = (name: string, bytes: string) => { const data = new DataTransfer(), field = document.querySelector<HTMLInputElement>('input[type=file]')!; data.items.add(new File([bytes], name, { type: 'image/png' })); field.files = data.files; field.dispatchEvent(new Event('change')); return null }

/** A second editor with the same account, thread and storage. The first one stays open. */
const mountSecond = () => { kit.w.second = kit.mountReviewThread(document.querySelector('main')!, kit.w.host); return null }
/** What each open editor shows, in the order in which they were opened. */
const editors = () => [...document.querySelectorAll('.review')].map(panel => ({ text: panel.querySelector('textarea')!.value, files: [...panel.querySelectorAll('.review-files li')].map(node => node.firstChild!.textContent),
  send: !panel.querySelector<HTMLButtonElement>('.review-send')!.disabled, said: panel.querySelector('.review-status')!.textContent }))
const pressIn = (editor: number, label: string) => { [...document.querySelectorAll('.review')[editor].querySelectorAll('button')].find(node => node.textContent === label && !node.hidden)!.click(); return null }
const chooseIn = (editor: number, name: string) => { const data = new DataTransfer(), field = document.querySelectorAll<HTMLInputElement>('input[type=file]')[editor]; data.items.add(new File([name], name, { type: 'image/png' })); field.files = data.files; field.dispatchEvent(new Event('change')); return null }
const setSlow = (slow: boolean) => { kit.w.slow = slow; if (!slow) for (const finish of kit.w.finish.splice(0)) finish(); return null }

/** The server side. `lose` names calls whose reply is lost after they took effect. `drop` names calls that never arrive. */
async function world(width = 900) {
  const page = await openPage(browser, width), project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const members = new Set(['ann', 'ben']), messages = new Map<string, { account: string, text: string, attachmentIds: string[] }>(), log: string[] = []
  const w = { hold: '', lose: new Set<string>(), drop: new Set<string>(), refuse: false, members, messages, log, commands: () => [...project.history.values()].flat().flatMap(({ command }) => command ? [command] : []) }
  let held: { id: number, reply: unknown } | undefined
  const reads = (account: string): Authority => ({ project: 'garden', transact: (_, decide) => members.has(account) ? decide(project, account, 5, { kind: 'user', id: account }) : 'forbidden' })
  const id = (key: { draftId: string, version: number }) => key.draftId + '/' + key.version
  const serve: Record<string, (account: string, input: never) => unknown> = {
    read(account, name: string) {
      const found = questions.read(reads(account), name)
      return typeof found === 'string' || found.review ? found : { ...found, recommendation: 'compact', tradeoff: 'Less room for tools', previews: found.options.map(choice => ({ choice, description: 'The menu is ' + choice })) }
    },
    submit: (account, answer: Response) => answers.respond({ transact: (_, decide) => members.has(account) ? decide(project, { kind: 'user', id: account }) : 'forbidden' }, answer),
    confirm(account, { request_id, revision, choice, key }: Response) {
      const found = questions.read(reads(account), request_id, revision, { choice, key })
      return typeof found === 'object' && found.submission === 'matched' ? 'matched' : 'unknown'
    },
    send(account, { text, attachmentIds, ...key }: { draftId: string, version: number, text: string, attachmentIds: string[] }) {
      if (w.refuse) return { status: 'refused' }
      messages.set(id(key), { account, text, attachmentIds })
      return { status: 'accepted', draftId: key.draftId, version: key.version, messageId: 'm-' + messages.size }
    },
    lookup: (_, key: { draftId: string, version: number }) => messages.has(id(key)) ? { status: 'accepted', draftId: key.draftId, version: key.version, messageId: 'm' } : { status: 'uncertain' },
  }
  /** Carry every call to the owner and its reply back, until the page is quiet. */
  async function settle() {
    for (let quiet = 0; quiet < 2;) {
      const calls = await page.run(async () => { await new Promise(resolve => { setTimeout(resolve, 5) }); return kit.w.calls.splice(0) })
      quiet = calls.length ? 0 : quiet + 1
      for (const { id, name, args } of calls) {
        log.push(name)
        const reply = w.drop.has(name) ? 'LOST' : serve[name](args[0] as string, args[1] as never)
        if (w.hold === name) { held = { id, reply }; w.hold = ''; continue }
        await page.run((id, reply) => { kit.w.replies.get(id)!(reply); return null }, id, w.lose.has(name) ? 'LOST' : structuredClone(reply))
      }
    }
    return page.run(look)
  }
  async function resume(change?: object) {
    assert.ok(held)
    const { id, reply } = held
    held = undefined
    await page.run((id, reply) => { kit.w.replies.get(id)!(reply); return null }, id, change ? { ...reply as object, ...change } : reply)
    return settle()
  }
  const act = async <A extends unknown[]>(step: (...args: A) => unknown, ...args: A) => { await page.run(step as (...args: A) => null, ...args); return settle() }
  function ask(revision: number, evidenceHash = 'art-' + revision) {
    assert.equal(typeof questions.open({ transact: (_, decide) => decide(project, 'editor', 5) }, { request_id: 'layout', revision, key: 'ask-' + revision, question: 'Which layout?', options: ['compact', 'wide'], evidenceHash,
      responder: { user: 'ann' }, blocking: true, requiredEffect: { step: 'Menu', reason: 'needs a layout' } }), 'object')
  }
  /** Another revision of the same Request, as a whole review. */
  function askReview(revision: number, mode: 'single' | 'multiple' = 'multiple') {
    assert.equal(typeof questions.open({ project: 'garden', transact: (_, decide) => decide(project, 'editor', 5) }, { request_id: 'layout', revision, key: 'ask-' + revision, question: 'Which mood?', options: [], evidenceHash: 'art-' + revision,
      review: { mode, cards: [{ id: 'a', label: 'Cozy' }, { id: 'b', label: 'Stormy' }] }, responder: { user: 'ann' }, blocking: true, requiredEffect: { step: 'Menu', reason: 'needs a mood' } }), 'object')
  }
  /** The creator answers somewhere else, through the real writer. */
  function judge(revision: number, review: Partial<Review>) {
    const row = questions.read(reads('ann'), 'layout', revision)
    assert.ok(typeof row === 'object')
    assert.equal(typeof answers.review({ project: 'garden', transact: (_, decide) => decide(project, { kind: 'user', id: 'ann' }) }, { request_id: 'layout', revision, key: 'judge-' + revision, optionsHash: row.optionsHash,
      review: { likes: [], dislikes: [], reviewAgain: false, ...review } }), 'object')
  }
  const open = async (account = 'ann', withRequest = true) => { await page.run(mount, account, withRequest, pixel); return settle() }
  return { ...w, w, project, page, act, ask, askReview, judge, open, settle, resume, sent: () => [...messages.values()].map(({ account, text, attachmentIds }) => [account, text, ...attachmentIds]) }
}

test('a late receipt from the previous revision cannot discard the newer recovery key', async () => {
  const { page, w, act, ask, open, resume } = await world()
  ask(1)
  await open()
  await act(press, 'compact')
  w.hold = 'submit'
  await act(press, 'Confirm choice')
  ask(2)
  const current = await open()
  assert.match(current.request!, /revision 1 was recorded/)
  await act(press, 'wide')
  w.lose.add('submit')
  await act(press, 'Confirm choice')
  await resume()
  assert.match((await open()).request!, /revision 2 was recorded/)
  assert.deepEqual(w.commands().map(command => command.choice), ['compact', 'wide'])
  await page.close()
})

test('unknown choices survive newer previews without resubmitting the same revision', async () => {
  const { page, w, act, ask, open } = await world()
  w.drop.add('submit')
  ask(1)
  await open()
  await act(press, 'compact')
  await act(press, 'Confirm choice')
  const waiting = await open()
  assert.equal(waiting.buttons.includes('compact'), false)
  await act(press, 'Check again')
  assert.equal(w.log.filter(name => name === 'submit').length, 1)
  ask(2)
  await open()
  await act(press, 'wide')
  await act(press, 'Confirm choice')
  ask(3)
  const current = await open()
  assert.deepEqual(current.pictures, ['art-1', 'art-2', 'art-3'])
  assert.equal(w.log.filter(name => name === 'submit').length, 2)
  assert.deepEqual(w.commands(), [])
  await page.close()
})

test('a mismatched chat receipt keeps the draft and picture across a new Request revision', async () => {
  const { page, w, act, ask, open, resume, sent } = await world()
  ask(1)
  await open()
  await act(type, 'Save my draft')
  await act(choose, 'one.png', '1')
  w.hold = 'send'
  await act(press, 'Send')
  ask(2)
  await open()
  const current = await resume({ draftId: 'another draft' })
  assert.deepEqual([current.text, current.files, current.pictures], ['Save my draft', ['one.png'], ['art-2']])
  const confirmed = await act(press, 'Send')
  assert.deepEqual([confirmed.text, confirmed.files, sent().length, w.commands()], ['', [], 1, []])
  await page.close()
})

test('a receipt the Request card rejected leaves the exact answer available for readback', async () => {
  for (const mismatch of [{ request_id: 'other' }, { responder: 'ben' }, { command_id: ' ' }, { receipt: ' ' }]) {
    const { page, w, act, ask, open, resume } = await world()
    ask(1)
    await open()
    await act(press, 'wide')
    w.hold = 'submit'
    await act(press, 'Confirm choice')
    assert.match((await resume(mismatch)).request!, /Response unconfirmed/)
    assert.match((await open()).request!, /revision 1 was recorded/)
    assert.equal(w.log.filter(name => name === 'submit').length, 1)
    await page.close()
  }
})

test('revoked between read and submission hides both pictures and leaves the chat draft intact', async () => {
  const { page, w, act, ask, open, resume } = await world()
  ask(1)
  await open()
  await act(type, 'Still a draft')
  w.drop.add('submit')
  await act(press, 'wide')
  await act(press, 'Confirm choice')
  w.drop.clear()
  ask(2)
  assert.deepEqual((await open()).pictures, ['art-1', 'art-2'])
  await act(press, 'compact')
  w.hold = 'read'
  await act(press, 'Confirm choice')
  w.members.delete('ann')
  const ended = await resume()
  assert.deepEqual([ended.request, ended.pictures, ended.text, w.commands()], ['Request unavailable', [], 'Still a draft', []])
  await page.close()
})

test('a late recovery check cannot repaint a picture after losing access', async () => {
  const { page, w, act, ask, open, resume } = await world()
  ask(1)
  await open()
  w.drop.add('submit')
  await act(press, 'wide')
  await act(press, 'Confirm choice')
  ask(2)
  w.hold = 'confirm'
  await open()
  await act(press, 'compact')
  w.members.clear()
  await act(press, 'Confirm choice')
  const gone = await resume()
  assert.deepEqual([gone.request, gone.pictures, w.commands()], ['Request unavailable', [], []])
  await page.close()
})

test('the person says “approved” beside an open Request: one message, no Command', async () => {
  const { page, w, act, ask, open, sent } = await world()
  ask(1)
  const first = await open()
  assert.match(first.request!, /Revision 1 · Answer by ann.*Which layout\?.*Waiting for this choice/)
  assert.deepEqual([first.pictures, first.wide, w.log], [['art-1'], false, ['read']])
  await act(press, 'Dictate')
  const hearing = await act(() => { kit.w.recorder.say('appro'); return null })
  assert.deepEqual([hearing.heard, hearing.text, hearing.send], ['Heard so far: appro', '', false])
  const heard = await act(press, 'Stop and use the words')
  assert.deepEqual([heard.text, heard.heard, heard.send, sent()], ['approved', '', true, []])
  // A page that is loaded again now still has the words.
  assert.deepEqual(await page.run(() => [...kit.w.storage.get('ann')!.drafts.values()].map(({ text }) => text)), ['approved'])
  const after = await act(press, 'Send')
  assert.deepEqual([after.text, after.said, sent(), w.commands()], ['', 'Sent', [['ann', 'approved']], []])
  assert.match(after.request!, /Choose an option/)
  assert.deepEqual(w.log, ['read', 'send'])
  // Only the own control of the Request records a choice, and it says nothing in the chat.
  await act(press, 'compact')
  const chosen = await act(press, 'Confirm choice')
  assert.match(chosen.request!, /Recorded choice · compact/)
  assert.deepEqual([w.commands().map(({ choice, responder }) => [choice, responder]), sent().length], [[['compact', 'ann']], 1])
  assert.equal(await page.run(() => kit.w.storage.get('ann')!.choices.size), 0)
  // Cancelled words never arrive.
  await act(press, 'Dictate')
  await act(() => { kit.w.recorder.say('wide'); return null })
  const cancelled = await act(press, 'Cancel dictation')
  assert.deepEqual([cancelled.text, cancelled.heard, await page.run(() => kit.w.recorder.ended)], ['', '', 2])
  await page.close()
})

test('a new preview takes the old control away, with and without a notice', async () => {
  const { page, w, act, ask, open } = await world(390)
  ask(1)
  await open()
  await act(press, 'compact')
  ask(2)
  // Nobody told the page. The card reads again before it sends.
  const late = await act(press, 'Confirm choice')
  assert.match(late.request!, /Stale or unavailable/)
  assert.deepEqual([late.pictures, w.log.includes('submit'), w.commands(), late.wide], [['art-1'], false, [], false])
  // The editor says so. The old button leaves the page and does nothing, also for somebody who still holds it.
  const old = await act(() => { (globalThis as { old?: Element[] }).old = [...document.querySelectorAll('.review-request button')]; void kit.w.thread.reconnect(); return null })
  assert.match(old.request!, /Revision 2/)
  assert.deepEqual(old.pictures, ['art-2'])
  await act(() => { for (const node of (globalThis as unknown as { old: HTMLButtonElement[] }).old) { node.disabled = false; node.click() } return null })
  assert.deepEqual([w.log.includes('submit'), w.commands()], [false, []])
  await act(press, 'wide')
  await act(press, 'Confirm choice')
  assert.deepEqual(w.commands().map(({ choice }) => choice), ['wide'])
  await page.close()
})

test('without a Request, or without access to it, the chat still works', async () => {
  const { page, w, act, ask, open, sent } = await world()
  ask(1)
  const alone = await open('ann', false)
  assert.deepEqual([alone.request, alone.pictures, w.log], ['', [], []])
  await act(type, 'The menu flickers')
  assert.equal((await act(press, 'Send')).said, 'Sent')
  w.members.delete('ann')
  const denied = await open()
  assert.deepEqual([denied.request!.trim(), denied.pictures], ['Request unavailable', []])
  await act(type, 'Still here')
  await act(press, 'Send')
  assert.deepEqual([sent(), w.commands()], [[['ann', 'The menu flickers'], ['ann', 'Still here']], []])
  // Access ends between the click on a choice and its confirmation.
  w.members.add('ann')
  await open()
  await act(press, 'compact')
  w.members.delete('ann')
  const ended = await act(press, 'Confirm choice')
  assert.deepEqual([ended.request!.trim(), ended.pictures, w.commands()], ['Request unavailable', [], []])
  await page.close()
})

test('one choice and one bug report, and both replies are lost: each one is found by its own key', async () => {
  const { page, w, act, ask, open, sent } = await world()
  ask(1)
  await open()
  await act(type, 'The save indicator stays on')
  const added = await act(choose, 'save.png', 'PIXELS')
  assert.deepEqual(added.files, ['save.png'])
  w.lose = new Set(['send', 'submit'])
  await act(press, 'compact')
  const lostChoice = await act(press, 'Confirm choice')
  assert.match(lostChoice.request!, /Response unconfirmed/)
  const lostNote = await act(press, 'Send')
  assert.deepEqual([lostNote.text, lostNote.files, lostNote.said], ['The save indicator stays on', ['save.png'], 'Not confirmed. Press Send to check. It is not sent twice.'])
  w.lose = new Set()
  // The page is loaded again. The choice is found, and the note waits for its own check.
  const again = await open()
  assert.match(again.request!, /Your choice “compact” for revision 1 was recorded/)
  assert.deepEqual([again.pictures, again.text, again.files], [['art-1', 'art-1'], 'The save indicator stays on', ['save.png']])
  const checked = await act(press, 'Send')
  assert.deepEqual([checked.text, checked.files, checked.said], ['', [], 'Sent'])
  assert.deepEqual([sent(), w.commands().length, w.log.filter(name => name === 'submit' || name === 'send')], [[['ann', 'The save indicator stays on', 'ann/save.png']], 1, ['submit', 'send']])
  assert.deepEqual(await page.run(() => { const { screenshots, choices } = kit.w.storage.get('ann')!; return [screenshots.size, choices.size] }), [0, 0])
  await page.close()
})

test('another account sees nothing of a lost choice, and the first one gets its picture and note back', async () => {
  const { page, w, act, ask, open, sent } = await world()
  ask(1)
  await open()
  await act(type, 'Mine: too dark')
  await act(choose, 'dark.png', 'ANN')
  // This choice never arrived. After that the preview changed.
  w.drop = new Set(['submit'])
  await act(press, 'wide')
  await act(press, 'Confirm choice')
  w.drop = new Set()
  ask(2)
  const ben = await open('ben')
  assert.deepEqual([ben.text, ben.files, ben.pictures, /Your choice/.test(ben.request!)], ['', [], ['art-2'], false])
  await act(type, 'From ben')
  await act(press, 'Send')
  const ann = await open()
  assert.match(ann.request!, /Your choice “wide” for revision 1 is not confirmed/)
  // The picture of that choice and the new one stand apart, and each keeps its own revision.
  assert.deepEqual([ann.pictures, ann.text, ann.files], [['art-1', 'art-2'], 'Mine: too dark', ['dark.png']])
  assert.match(ann.request!, /Revision 2/)
  assert.deepEqual([w.commands(), w.log.filter(name => name === 'submit').length, sent()], [[], 1, [['ben', 'From ben']]])
  assert.deepEqual(await page.run(() => kit.w.uploads), ['ann ANN', 'ann ANN'])
  await act(press, 'Check again')
  assert.deepEqual([w.commands(), w.log.filter(name => name === 'submit').length], [[], 1])
  await act(press, 'Send')
  assert.deepEqual(sent().at(-1), ['ann', 'Mine: too dark', 'ann/dark.png'])
  await page.close()
})

test('a screenshot that is not ready is never left out in silence', async () => {
  const { page, w, act, open, sent } = await world()
  await open('ann', false)
  await act(type, 'See the picture')
  await act(() => { kit.w.failUpload = true; return null })
  const failed = await act(choose, 'one.png', '1')
  assert.deepEqual([failed.files, failed.send, failed.said], [['one.png · not added'], false, 'The screenshot was not added'])
  await act(() => { kit.w.failUpload = false; return null })
  assert.deepEqual((await act(press, 'Try again')).files, ['one.png'])
  await act(choose, 'two.png', '2')
  const one = await act(press, 'Remove one.png')
  assert.deepEqual([one.files, one.send, await page.run(() => kit.w.releases)], [['two.png'], true, ['ann/one.png']])
  // Not sent is not lost. The words and the picture wait for the next try.
  w.refuse = true
  const refused = await act(press, 'Send')
  assert.deepEqual([refused.text, refused.files, refused.said, sent()], ['See the picture', ['two.png'], 'Not sent. Your message is still here.', []])
  w.refuse = false
  await act(press, 'Send')
  assert.deepEqual(sent(), [['ann', 'See the picture', 'ann/two.png']])
  // Another picture is another version, so a check for the first message cannot stand for the second one.
  w.lose = new Set(['send'])
  await act(type, 'Second')
  await act(press, 'Send')
  w.lose = new Set()
  await act(choose, 'three.png', '3')
  await act(press, 'Send')
  assert.deepEqual(sent().slice(1), [['ann', 'Second'], ['ann', 'Second', 'ann/three.png']])
  // While the first message is checked, the person starts to speak. The newer words wait, because they are not complete.
  w.lose = new Set(['send'])
  await act(type, 'Third')
  await act(press, 'Send')
  w.lose = new Set()
  await act(type, 'Fourth')
  const speaking = await act(() => { const find = (name: string) => document.querySelector<HTMLButtonElement>('.review-' + name)!; find('send').click(); find('dictate').click(); return null })
  assert.deepEqual([speaking.text, sent().at(-1)], ['Fourth', ['ann', 'Third']])
  await page.close()
})

test('two open editors send exactly the screenshots that both of them show', async () => {
  // Who adds, who removes and who sends. The removal comes after the upload or before it ends.
  for (const [adds, removes, sends] of [[0, 1, 0], [0, 1, 1], [1, 0, 1], [1, 0, 0], [0, 0, 1]]) for (const slow of [false, true]) {
    const { page, act, open, sent } = await world(), what = JSON.stringify({ adds, removes, sends, slow })
    await open('ann', false)
    await act(mountSecond)
    await act(type, 'Look')
    await act(chooseIn, adds, 'keep.png')
    await act(setSlow, slow)
    await act(chooseIn, adds, 'drop.png')
    const shown = await page.run(editors), late = slow ? 'drop.png · loading' : 'drop.png'
    assert.deepEqual(shown.map(({ files, send }) => [files, send]), Array(2).fill([['keep.png', late], !slow]), what)
    await act(pressIn, removes, 'Remove drop.png')
    // The upload ends after the removal and must not bring the screenshot back.
    await act(setSlow, false)
    assert.deepEqual(await page.run(editors), Array(2).fill({ text: 'Look', files: ['keep.png'], send: true, said: '' }), what)
    await act(pressIn, sends, 'Send')
    assert.deepEqual(sent(), [['ann', 'Look', 'ann/keep.png']], what)
    assert.deepEqual((await page.run(editors)).map(({ text, files }) => [text, files]), [['', []], ['', []]], what)
    assert.deepEqual(await page.run(() => kit.w.storage.get('ann')!.screenshots.size), 0)
    await page.close()
  }
})

test('the last screenshot can be removed in the other editor, and wanted ones all arrive in their order', async () => {
  const { page, act, open, sent } = await world()
  await open('ann', false)
  await act(mountSecond)
  await act(type, 'Only words')
  await act(chooseIn, 0, 'one.png')
  await act(pressIn, 1, 'Remove one.png')
  await act(pressIn, 0, 'Send')
  assert.deepEqual(sent(), [['ann', 'Only words']])
  // Each editor adds one. Both stay, and each editor has both.
  await act(type, 'Two pictures')
  await act(() => { kit.w.failUpload = true; return null })
  await act(chooseIn, 1, 'two.png')
  await act(() => { kit.w.failUpload = false; return null })
  await act(chooseIn, 0, 'three.png')
  // The first one is uploaded last, and it still comes first.
  await act(pressIn, 0, 'Try again')
  await act(pressIn, 1, 'Try again')
  assert.deepEqual((await page.run(editors)).map(({ files, send }) => [files, send]), Array(2).fill([['two.png', 'three.png'], true]))
  await act(pressIn, 0, 'Send')
  assert.deepEqual(sent().at(-1), ['ann', 'Two pictures', 'ann/two.png', 'ann/three.png'])
  await page.close()
})

test('a lost reply is settled from either editor, and a later removal is another message', async () => {
  for (const removed of [false, true]) {
    const { page, w, act, open, sent } = await world()
    await open('ann', false)
    await act(mountSecond)
    await act(type, 'Look')
    await act(chooseIn, 0, 'keep.png')
    await act(chooseIn, 1, 'drop.png')
    w.lose = new Set(['send'])
    await act(pressIn, 0, 'Send')
    w.lose = new Set()
    if (removed) await act(pressIn, 0, 'Remove drop.png')
    await act(pressIn, 1, 'Send')
    const first = ['ann', 'Look', 'ann/keep.png', 'ann/drop.png']
    assert.deepEqual([sent(), w.log], removed ? [[first, first.slice(0, 3)], ['send', 'lookup', 'send']] : [[first], ['send', 'lookup']])
    assert.deepEqual((await page.run(editors)).map(({ text, files }) => [text, files]), [['', []], ['', []]])
    await page.close()
  }
})

test('a change in one editor while the other one sends or asks waits for its own message', async () => {
  for (const held of ['send', 'lookup']) {
    const { page, w, act, open, resume, sent } = await world()
    await open('ann', false)
    await act(mountSecond)
    await act(type, 'Look')
    await act(chooseIn, 0, 'keep.png')
    await act(chooseIn, 0, 'drop.png')
    if (held === 'lookup') {
      w.lose = new Set(['send'])
      await act(pressIn, 0, 'Send')
      w.lose = new Set()
    }
    w.hold = held
    await act(pressIn, 0, 'Send')
    await act(pressIn, 1, 'Remove drop.png')
    await resume()
    const first = ['ann', 'Look', 'ann/keep.png', 'ann/drop.png']
    assert.deepEqual(sent(), [first], held)
    assert.deepEqual((await page.run(editors)).map(({ text, files, send }) => [text, files, send]), Array(2).fill(['Look', ['keep.png'], true]), held)
    await act(pressIn, 0, 'Send')
    assert.deepEqual(sent(), [first, first.slice(0, 3)], held)
    await page.close()
  }
})

test('the list, the uploads and Send agree after a change that nobody announced, and after a full storage', async () => {
  const { page, act, open, sent } = await world()
  await open('ann', false)
  await act(type, 'Look')
  await act(choose, 'one.png', '1')
  // Something else paints the editor after the storage gained one and lost one.
  await act(() => { const { screenshots } = kit.w.storage.get('ann')!, [id] = screenshots.keys(); screenshots.set(id, [{ slot: 'new', file: new File(['2'], 'two.png') }]); return null })
  await act(press, 'Dictate')
  const painted = await act(press, 'Cancel dictation')
  assert.deepEqual([painted.files, painted.send], [['two.png'], true])
  assert.deepEqual(await page.run(() => [kit.w.uploads.length, kit.w.releases]), [2, ['ann/one.png']])
  // The draft cannot be saved now, but the person sees the own change at once. Later it is sent.
  const full = (on: boolean) => { const { drafts } = kit.w.storage.get('ann')!; if (on) drafts.set = () => { throw new Error('full') }; else delete (drafts as Partial<typeof drafts>).set; return null }
  await act(full, true)
  const added = await act(choose, 'three.png', '3')
  assert.deepEqual([added.files, added.send], [['two.png', 'three.png'], true])
  assert.deepEqual((await act(press, 'Remove two.png')).files, ['three.png'])
  await act(full, false)
  await act(type, 'Look again')
  await act(press, 'Send')
  assert.deepEqual(sent(), [['ann', 'Look again', 'ann/three.png']])
  await page.close()
})

test('a late upload for a closed editor changes no other account, and a new mount has the saved screenshots again', async () => {
  const { page, act, open, sent } = await world()
  await open('ann', false)
  await act(mountSecond)
  await act(type, 'From ann')
  await act(setSlow, true)
  await act(chooseIn, 0, 'keep.png')
  await act(chooseIn, 1, 'drop.png')
  await act(pressIn, 0, 'Remove drop.png')
  await open('ben', false)
  await act(mountSecond)
  await act(setSlow, false)
  // Every upload of ann ended after both editors were closed. Each one is released, and ben sees none.
  assert.deepEqual(await page.run(editors), Array(2).fill({ text: '', files: [], send: true, said: '' }))
  assert.deepEqual(await page.run(() => kit.w.releases.toSorted()), ['ann/drop.png', 'ann/drop.png', 'ann/keep.png', 'ann/keep.png'])
  await act(type, 'From ben')
  await act(pressIn, 1, 'Send')
  await open('ann', false)
  await act(mountSecond)
  assert.deepEqual((await page.run(editors)).map(({ text, files, send }) => [text, files, send]), Array(2).fill(['From ann', ['keep.png'], true]))
  await act(pressIn, 1, 'Send')
  assert.deepEqual(sent(), [['ben', 'From ben'], ['ann', 'From ann', 'ann/keep.png']])
  await page.close()
})

test('a failed upload waits for the person, and a change behind the editor is not sent unseen', async () => {
  const { page, w, act, open, sent } = await world()
  await open('ann', false)
  await act(mountSecond)
  await act(() => { kit.w.failUpload = true; return null })
  await act(chooseIn, 0, 'one.png')
  await act(() => { kit.w.failUpload = false; return null })
  // More words start no upload by themselves. Each editor tries again for itself and sends nothing before.
  await act(type, 'Look')
  assert.equal(await page.run(() => kit.w.uploads.length), 2)
  await act(pressIn, 1, 'Try again')
  assert.deepEqual((await page.run(editors)).map(({ files, send }) => [files, send]), [[['one.png · not added'], false], [['one.png'], true]])
  // The storage loses the screenshot, and nobody tells the editors. The first press shows that, and the second one sends what is shown.
  await act(() => { kit.w.storage.get('ann')!.screenshots.clear(); return null })
  await act(pressIn, 1, 'Send')
  const [, seen] = await page.run(editors)
  assert.deepEqual([seen, sent(), w.log], [{ text: 'Look', files: [], send: true, said: 'Not sent. Your message is still here.' }, [], []])
  await act(pressIn, 1, 'Send')
  assert.deepEqual(sent(), [['ann', 'Look']])
  await page.close()
})

test('a picture that the host does not hold is a line of text, and no address is asked', async () => {
  const { page, act, ask, open } = await world()
  ask(1, 'lost')
  const lost = await open()
  assert.match(lost.request!, /Preview of revision 1 is not available here/)
  ask(2, 'web')
  const web = await act(() => { void kit.w.thread.reconnect(); return null })
  assert.match(web.request!, /Preview of revision 2 is not available here/)
  assert.deepEqual([lost.pictures, web.pictures, browser.refused], [[], [], []])
  await page.close()
})

test('a removed panel leaves nothing behind, and the page asked nobody else', async () => {
  const { page, w, act, ask, open } = await world()
  ask(1)
  await open()
  await act(press, 'Dictate')
  const gone = await act(() => { kit.w.thread.dispose(); kit.w.recorder.say('late'); void kit.w.thread.reconnect(); return null })
  assert.deepEqual([gone.request, await page.run(() => [document.querySelector('main')!.childNodes.length, kit.w.recorder.ended])], [null, [0, 1]])
  assert.deepEqual([browser.refused, w.log], [[], ['read']])
  await page.close()
})

const mood = (status: string, cozy = '', stormy = '', by = 'Reviewed by ann', mode = 'Several options can be chosen', notes = '') =>
  (revision: number) => 'Revision ' + revision + ' · ' + by + 'Which mood?' + mode + 'Cozy' + cozy + 'Stormy' + stormy + notes + status
const single = 'One option can be chosen', both = [{ id: 'a' }, { id: 'b' }]

test('a saved whole review is shown in full beside the chat, and looking at it records nothing', async () => {
  const { page, w, project, act, askReview, judge, open } = await world(390)
  const cases: [Partial<Review> | undefined, ReturnType<typeof mood>, 'single'?][] = [
    [undefined, mood('Not answered yet', '', '', 'Review by ann')],
    [{}, mood('Answered with no picks', ' · Not rated', ' · Not rated')],
    [{ likes: [{ id: 'a', note: 'Warm' }], primary: 'a', verdict: 'approve' }, mood('Approved', ' · Liked · FavoriteNote: Warm', ' · Not rated', undefined, single), 'single'],
    [{ likes: both, verdict: 'approve' }, mood('Approved', ' · Liked', ' · Liked')],
    [{ likes: both }, mood('No verdict yet', ' · Liked', ' · Liked')],
    [{ likes: [{ id: 'b' }], dislikes: [{ id: 'a', reason: 'Too <b>soft</b>' }], reviewAgain: true }, mood('No verdict yet · Another review requested', ' · DislikedReason: Too <b>soft</b>', ' · Liked')],
    // A reason, a note and another round need no pick and no verdict.
    [{ dislikes: [{ id: 'a', reason: 'Too soft' }, { id: 'b' }], notes: 'Keep the map', verdict: 'revise', reviewAgain: true },
      mood('Answered with no picks · Changes requested · Another review requested', ' · DislikedReason: Too soft', ' · Disliked', undefined, undefined, 'General note: Keep the map')],
    [{ notes: 'Start over', reviewAgain: true }, mood('Answered with no picks · Another review requested', ' · Not rated', ' · Not rated', undefined, undefined, 'General note: Start over')],
  ]
  await open('ann', false)
  await act(type, 'Unsent words')
  await act(choose, 'one.png', '1')
  for (const [i, [review, expected, mode]] of cases.entries()) {
    const revision = i + 1
    askReview(revision, mode)
    if (review) judge(revision, review)
    const before = structuredClone(project)
    w.log.length = 0
    const seen = await open()
    assert.equal(seen.request, expected(revision))
    assert.deepEqual([seen.pictures, seen.text, seen.files, seen.buttons, seen.wide], [['art-' + revision], 'Unsent words', ['one.png'], ['Remove one.png', 'Dictate', 'Send'], false])
    assert.deepEqual([w.log, project], [['read'], before])
  }
  // Control: the card for a choice alone cannot show this saved answer.
  const row = questions.read({ project: 'garden', transact: (_, decide) => decide(project, 'ann', 5, { kind: 'user', id: 'ann' }) }, 'layout')
  assert.equal(await page.run(async row => {
    const body = document.createElement('div')
    document.body.append(body)
    await kit.renderRequest(body, 'layout', { read: () => row as never }).ready
    return body.textContent
  }, row), 'Request unavailable')
  // The words and the picture go out as before, and say nothing to the Request.
  const before = structuredClone(project)
  assert.equal((await act(press, 'Send')).said, 'Sent')
  assert.deepEqual([[...w.messages.values()], project], [[{ account: 'ann', text: 'Unsent words', attachmentIds: ['ann/one.png'] }], before])
  await page.close()
})

test('a late read of an older review, or for an account that left, paints nothing', async () => {
  const { page, w, act, askReview, judge, open, resume } = await world()
  askReview(1)
  judge(1, { likes: both })
  w.hold = 'read'
  await open()
  askReview(2)
  const current = await act(() => { void kit.w.thread.reconnect(); return null })
  const second = mood('Not answered yet', '', '', 'Review by ann')(2)
  assert.deepEqual([current.request, current.pictures], [second, ['art-2']])
  const late = await resume()
  assert.deepEqual([late.request, late.pictures], [second, ['art-2']])
  // The read for ann arrives after ben signed in, and ben has no access.
  w.members.delete('ben')
  w.hold = 'read'
  await open()
  const ben = await open('ben')
  assert.deepEqual([ben.request, ben.pictures], ['Request unavailable', []])
  const after = await resume()
  assert.deepEqual([after.request, after.pictures], ['Request unavailable', []])
  // Access can also end while the review is on the screen.
  assert.equal((await open()).request, second)
  w.members.delete('ann')
  const gone = await act(() => { void kit.w.thread.reconnect(); return null })
  assert.deepEqual([gone.request, gone.pictures, w.commands()], ['Request unavailable', [], []])
  await page.close()
})

test('a damaged review shows no answer and offers no choice', async () => {
  const { page, w, askReview, judge, open, resume } = await world()
  askReview(1)
  judge(1, { likes: both })
  const scalar = { options: ['compact'], recommendation: 'compact', tradeoff: 'None', previews: [{ choice: 'compact', description: 'Small' }] }
  const answer = { command_id: 'c', receipt: 'r', responder: 'ben', optionsHash: 'other', review: { likes: [], dislikes: [], reviewAgain: false } }
  for (const change of [{ optionsHash: 'other' }, { responder: { user: 'ben' } }, scalar, { ...scalar, review: undefined, reviewCommand: answer }]) {
    w.hold = 'read'
    await open()
    const seen = await resume(change)
    assert.deepEqual([seen.request, seen.buttons], ['Request unavailable', ['Dictate', 'Send']], JSON.stringify(change))
  }
  await page.close()
})

test('a choice with a lost reply keeps its key and is found again beside a newer whole review', async () => {
  const { page, w, act, ask, askReview, judge, open } = await world()
  ask(1)
  await open()
  await act(press, 'wide')
  w.lose.add('submit')
  await act(press, 'Confirm choice')
  askReview(2)
  judge(2, { likes: [{ id: 'a' }] })
  const review = mood('No verdict yet', ' · Liked', ' · Not rated')(2), choices = () => page.run(() => kit.w.storage.get('ann')!.choices.size)
  w.drop.add('confirm')
  const waiting = await open()
  assert.deepEqual([waiting.request, waiting.pictures, await choices()], ['Your choice “wide” for revision 1 is not confirmedCheck again' + review, ['art-1', 'art-2'], 1])
  w.drop.clear()
  const found = await act(press, 'Check again')
  assert.deepEqual([found.request, found.pictures, await choices()], ['Your choice “wide” for revision 1 was recorded' + review, ['art-1', 'art-2'], 0])
  // The next revision asks for one choice again, and it can be answered.
  ask(3)
  await open()
  await act(press, 'compact')
  w.lose.clear()
  assert.match((await act(press, 'Confirm choice')).request!, /Recorded choice · compact/)
  assert.equal(w.log.filter(name => name === 'submit').length, 2)
  await page.close()
})
