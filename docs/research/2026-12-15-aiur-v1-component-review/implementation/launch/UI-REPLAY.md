# Two ways a UI can show the wrong result

At [the plan snapshot](https://github.com/aiur-team/aiur/tree/4cf2a691dd56aee978d338d999eb4eeb5a4a38ce), both existing headless controllers accepted an ambiguous result. Replaying just the original happy path can miss both errors. Keep the widgets and check identity where the host hands off data.

The [operator comparison](../integration/OPERATOR-OUTCOMES.md#follow-a-build-from-one-screen) uses both controls below in the integrated view.

## Reproduce

Run from the repository root with Node 24. Both inputs are synthetic. The example makes no external calls or disk changes. It prints observations, so compare the values below even when the process exits successfully.

```sh
node --input-type=module <<'JS'
import { TicketDetailController } from './packages/aiur-ticket-detail/src/controller.mjs'
import { ComposerController } from './packages/aiur-conversation/src/composer-controller.mjs'

const detail = new TicketDetailController({
  read: async ({cursor}) => cursor
    ? {project:'B', id:4, timeline:[{action:'B old'}], next_cursor:'B2'}
    : {project:'A', id:4, timeline:[{action:'A new'}], next_cursor:'A1', version:'8'}
})
await detail.load()
await detail.loadEarlier()
console.log(JSON.stringify(detail.state.detail))

let accept
const composer = new ComposerController()
composer.onSend = () => new Promise(resolve => { accept = resolve })
composer.value = 'OK'
const pending = composer.send()
composer.value = ''
composer.value = 'OK'
accept(true)
console.log(await pending, JSON.stringify(composer.value))
JS
```

Observed with Node 24.22.3 on 17 December 2026

```text
{"project":"A","id":4,"timeline":[{"action":"B old"},{"action":"A new"}],"next_cursor":"B2","version":"8"}
true ""
```

## What the implementing agent must distinguish

- [V1-59-B](../tickets/V1-59-B.md) · The [controller](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-ticket-detail/src/controller.mjs) checks request identity. A currently active request can still return the wrong project. Supply the expected ticket identity and reject the foreign page before appending. Keep A’s header, revision, timeline and cursor. The replay supplies a mismatched page deliberately. It establishes how the controller handles such an adapter result. It does not establish that a real tracker sent another project’s data.
- [V1-60-A](../tickets/V1-60-A.md) · The [composer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-conversation/src/composer-controller.mjs) compares text when a send resolves. Deleting and retyping the same text creates a newer draft. Match the receipt to the submitted thread and draft version. The older send should succeed once and the new draft should still read “OK”. The replay uses the controller’s value setter. A host may restrict typing during submission. Check its own update and restore paths before deciding where to change the binding.

Try each case through the planned adapter first. If the adapter already enforces the invariant, preserve the underlying controller and record the evidence. Neither replay establishes a need for a new UI framework.
