# Claude App Server

[`aiur-claude`](https://github.com/aiur-team/aiur-claude) lets an app-server client start a local Claude Code session and receive its events. The package works independently of Aiur. [V0](/v0/) uses it for headless Claude Code.

## Use it today

You need [a supported Node.js version](https://github.com/aiur-team/aiur-claude/blob/123b5f5a446cc4fd8fa6d243277db5f6b9bd8849/package.json), a signed-in Claude Code CLI and a compatible client.

```sh
npm install -g aiur-claude
aiur-claude --version
```

Set the client’s server command to `aiur-claude`. The client starts the process and exchanges JSON messages over standard input and output. A terminal waiting for protocol input is normal. See the [package quick start](https://github.com/aiur-team/aiur-claude#quick-start) for connection options.

## Choose the right session {#what-the-component-owns}

Use the server for local work without a terminal. For [subscription billing](/v1/providers#subscriptions), check which account the server starts Claude with. In print mode an API key in the environment can take precedence.

- **Interactive terminal** — choose a [Claude route](/v1/providers#what-v0-actually-routes).
- **Agent already working on the project** — check its [message routes](/v1/providers#reach-an-agent) first.

The proposed [Model Registry account skills](/components/group-providers#account-workflows) would let you choose a Claude Code sign-in for one chat. Claude Code would still handle authentication.

## What a successful call proves

- **Resume** can find a thread while the server still has it. After server loss, check the worker and saved output before launching a replacement.
- **Queued** means text is waiting. Check whether the intended turn actually used it.
- **Finished** means the turn ended. Check the promised file or test result independently.

<span id="move-once-keep-the-package"></span>In the V1 proposal, [Agent Runner](/components/group-runner) would track each attempt and its recovery. The standalone server supplies access to Claude Code.
