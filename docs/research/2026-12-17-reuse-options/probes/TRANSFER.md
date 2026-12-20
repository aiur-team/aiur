# Can a Node project consume a decision from verified source?

**Yes, with a packaging cost.** This is a disposable game-inventory example for projects using Aiur. It changes neither OGM nor Aiur's runtime. [Dafny 4.11.0](https://github.com/dafny-lang/dafny/releases/tag/v4.11.0) verified one method, produced JavaScript, and a Node consumer independently checked 4,051 valid results. The emitted code needs a runtime dependency. Prefer the ordinary host language for most features.

## State the promise first

Move a positive quantity between two stacks only when the source can supply it and the receiving stack has room. Preserve the total, never exceed capacity and leave both stacks unchanged on refusal. Also require success whenever moving the requested amount is valid. Simply refusing every request would satisfy several weaker safety properties.

[The source](Transfer.dfy) uses mathematical natural numbers with a valid initial destination. The caller must enforce that domain. A separate host test must check persistence, competing writes, crash recovery and duplicate requests. The proof says nothing about inventory edits outside the method.

## Run and challenge

The following commands use a fresh directory, the pinned Dafny executable on PATH, Node 24.22.3 and npm. On Linux x86-64 we used the Ubuntu 22.04 release archive with SHA-256 `a46a9ff7cdd720f7955854c78e95df13f4cfe6b80691b05f8654fe19e8267179`.

```sh
set -eu
p=docs/research/2026-12-17-reuse-options/probes
work=$(mktemp -d)
cp "$p/Transfer.dfy" "$p/transfer-check.cjs" "$work/"
cd "$work"
npm install --prefix . --ignore-scripts --no-audit --no-fund --save-exact bignumber.js@9.3.1
dafny build -t:js Transfer.dfy
cp Transfer.js previous.js
dafny build -t:js Transfer.dfy
cmp previous.js Transfer.js
cat Transfer.js transfer-check.cjs > run.cjs
node run.cjs
wc -c Transfer.dfy Transfer.js node_modules/bignumber.js/bignumber.js
sed 's/count > capacity - dst/count >= capacity - dst/' Transfer.dfy > RejectExact.dfy
if dafny verify RejectExact.dfy; then exit 1; else test "$?" = 4; fi
```

- **Proof.** Verification reported one method verified with zero errors. The exact-fill mutation failed at the success equivalence. With source 1, destination 0, capacity 1 and quantity 1 it would wrongly refuse. Check that the failed postcondition matches. Tool errors give no credit.
- **Consumer.** The [independent check](transfer-check.cjs) uses native BigInt and decimal strings. Capacities 0–8, all valid initial destinations, sources 0–8 and quantities 0–9 give 4,050 cases. One additional case moves 9007199254740993 units. All agreed. The caller also refused two invalid inputs before dispatch.
- **Cost.** The 578-byte source produced 31,697 bytes of JavaScript. The dependency's main file added 89,684 bytes. These are individual uncompressed files. We measured neither bundle size nor delivery speed. The first build verified the source but the Node step could not load the dependency. With the dependency installed, two builds produced identical JS on this host.
- **Boundary.** The backend configures shared BigNumber modulo behavior and exposes a generated internal class in the script. The probe appends a consumer in the same scope. A distributable package needs a stable adapter, isolation of runtime settings, pinned build inputs and tests of its public entry. Keep generated files reproducible and exclude them from hand edits.

The defensible claim is **verified Dafny transfer logic with tested generated JavaScript**. Compiler, solver, runtime, bridge and application remain trusted or separately tested. Use direct verification of the production function when affordable. For an existing codebase, compare a [Cedar-style reference](../CEDAR.md) before paying this integration cost.
