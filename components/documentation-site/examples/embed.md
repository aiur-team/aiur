# Try one component

Switch between two **simulated Khala conversations** without losing an unfinished draft. The installed [Conversation Widget](../../conversation-widget/src/bind.ts) binds the text area to each thread. The example supplies the messages and picker. The fixture keeps drafts and messages in memory.

## Run the pinned example

Use a clean [V1 checkout at `16d64fef`](https://github.com/aiur-team/aiur/tree/16d64fefeac24e7f5bbd783853a8addcabc15fe9) with the [check tools](../../../TESTING.md#check-the-changed-components) already available. The local build used Node 24.22.3, npm 11.19.1 and TypeScript 5.9.3 on Linux. Only `bindComposer` from `@aiur/conversation-widget/bind` is exercised. **`0.0.0-local` is a private build. A published Khala frontend remains unverified.**

Run this from the checkout root. It checks the archive before installation, then embeds the installed JavaScript in one HTML file. Stop on any checksum mismatch.

```bash
(
  set -eu
  out=$(mktemp -d)
  node scripts/packages/pack.mts "$out" conversation-widget
  cd "$out"
  file=aiur-conversation-widget-0.0.0-local.tgz
  printf '%s  %s\n' 0e21a8c30b9beefbca8a026e9dd79c53bf2580a589ce1c0bb75664dc4a6867f5 "$file" | sha256sum -c -
  mkdir demo
  cd demo
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund "../$file"
  node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const entry = new URL(import.meta.resolve('@aiur/conversation-widget/bind'))
const code = readFileSync(entry)
const sha = createHash('sha256').update(code).digest('hex')
if (sha !== '96f32a569554ea34e35689c292962f3e5ca5e601649fee78cd9546fd8b0be8e7') {
  throw Error('Unexpected composer build')
}
const credits = ['NOTICE', 'LICENSE'].map(file => readFileSync(new URL('../' + file, entry), 'utf8'))
  .join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
writeFileSync('index.html', `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' data:">
<title>Khala · Simulated</title>
<style>
  pre { white-space: pre-wrap }
  :root { color-scheme: light dark; font: 1rem/1.5 system-ui }
  body { max-width: 32rem; margin: 5vh auto; padding: 1rem; overflow-wrap: anywhere }
  select, textarea, button { font: inherit; padding: .6rem }
  textarea { display: block; width: 100%; box-sizing: border-box; margin: .5rem 0 }
</style>
<main>
  <strong>Simulated · Offline</strong> · 0.0.0-local
  <h1>Khala</h1>
  <label>Conversation
    <select id="pick"><option>Studio</option><option>Playtest</option></select>
  </label>
  <h2 id="title"></h2>
  <ul id="thread" aria-live="polite"></ul>
  <label>Draft<textarea id="draft" rows="2"></textarea></label>
  <button id="echo" disabled>Add local echo</button>
  <p>Local echo only. Reload to reset.</p>
  <details><summary>License and attribution</summary><pre>${credits}</pre></details>
</main>
<script type="module">
  import { bindComposer } from "data:text/javascript;base64,${code.toString('base64')}"
  const get = id => document.getElementById(id)
  const saved = new Map()
  const drafts = {
    get: id => saved.get(id) ?? { draftId: id, version: 1, text: '' },
    set: (id, value) => saved.set(id, value)
  }
  const notes = { Studio: ['Preview ready'], Playtest: ['Checking controls'] }
  const pick = get('pick')
  let binding
  function render() {
    get('title').textContent = pick.value
    get('thread').replaceChildren(...notes[pick.value].map(text => {
      const row = document.createElement('li')
      row.textContent = text
      return row
    }))
  }
  function change() {
    binding?.dispose()
    binding = bindComposer({
      scope: { account: 'sample', project: 'game', thread: pick.value },
      input: get('draft'), drafts, onSend: async () => false,
      onState: ({ text }) => { get('echo').disabled = !text.trim() }
    })
    render()
  }
  pick.onchange = change
  get('echo').onclick = () => {
    notes[pick.value].push('Local echo · ' + binding.state.text)
    render()
  }
  change()
</script>
</html>`)
JS
  printf '%s  %s\n' 5c2856b931f9f401ca09382bb60cd0684956d22496cde3b0586ed7450b2f27c3 index.html | sha256sum -c -
  printf '%s\n' "$PWD/index.html"
)
```

Open the printed file in a browser that allows inline modules and `data:` imports. The example needs no account, network or background service.

1. In **Studio**, check for “Preview ready” and type `Blue sky`.
2. Choose **Playtest**. The heading changes, “Checking controls” replaces the first message and the draft is empty.
3. Type `Jump` and choose **Add local echo**. Only Playtest gains “Local echo · Jump”. **Simulated · Offline** stays visible. The draft remains unsent.
4. Return to **Studio**. Its original message and `Blue sky` return. Reload to clear all changes.

The echo displays text without calling `send()`. It produces no delivery receipt. If the thread stays blank or the draft follows you, the check failed.

## Claude Artifact

Attach the generated `index.html` to a new conversation with this prompt.

> Open the attached index.html (SHA-256 `5c2856b931f9f401ca09382bb60cd0684956d22496cde3b0586ed7450b2f27c3`) in a private HTML Artifact. Keep the file unchanged. Use only its embedded `@aiur/conversation-widget/bind` version `0.0.0-local`. Stay offline with no services or downloads. In Studio, confirm “Preview ready” and type “Blue sky”. Choose Playtest and check for “Checking controls” and a blank draft. Type “Jump”, choose Add local echo and confirm only Playtest gains that echo. Return to Studio and check that “Blue sky” returns. Keep “Simulated · Offline” visible and show no delivery receipt. Record the version, before and after text, draft and any failure for this Artifact alone. If the file or module cannot run, report unverified without substituting a mock.

## Codex Site

Start separately with the same `index.html` and this prompt.

> Preview the attached index.html (SHA-256 `5c2856b931f9f401ca09382bb60cd0684956d22496cde3b0586ed7450b2f27c3`) unchanged in one isolated Codex Site. Use only the embedded `@aiur/conversation-widget/bind` version `0.0.0-local`. Keep the preview private and offline. Start in Studio with “Preview ready”, type “Blue sky”, then select Playtest. Verify “Checking controls” and an empty draft. Type “Jump” and choose Add local echo. Confirm “Simulated · Offline” stays visible, no delivery receipt appears, and switching back restores Studio’s draft without the echo. Report this Site’s version, observed thread change and any failure. Mark it unverified if the pinned file cannot run. Do not replace the component, connect a service or publish.

## Evidence

| Environment | Component and observation |
| --- | --- |
| Offline Chromium 156 | `0.0.0-local` ran in an isolated page loaded from the generated HTML. Studio → Playtest changed the thread. The draft returned on switching back. Keyboard at 1280 px and touch emulation at 375 px both passed. |
| Claude Artifact | Unverified. No observed version or thread change. |
| Codex Site | Unverified. No observed version or thread change. |

Direct file navigation was blocked in the test browser. The local check loaded the HTML bytes into an offline page. No approved board revision was supplied for this example. Visual comparison remains unverified. For a comparison, record the approved board, exact revision and export alongside the matching screenshot.
