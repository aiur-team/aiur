# Compare the three receipts

A designer chose mock B of the Orbit title screen for prototyping. Rehearse three **independent** reads offline. These fixtures simulate service records and grants. For a real request [choose one route](../SKILL.md) and never bypass a refusal.

## Start with the approved source

At 10:00 UTC the owner approved this HTML export for `review/title-v7.html`. This is a separate request from the PNG example. Fetch the approval and expected file metadata independently of the sender.

```json
{
  "service": "design",
  "accountRef": "studio",
  "artifactId": "designs/title-screen",
  "version": "v7",
  "format": "text/html",
  "sourceRef": "studio-title-7-html",
  "bytes": 58,
  "digest": "be846f54eafa45dbad5499b83edfcf1c295ebb06c6ebddf1c783fdca2f4f346e"
}
```

Create two simulated accounts, `studio` and `other`, with the same file ID, v7 and bytes. Only `studio` is approved. Each good receipt below carries **every** field above. Check the active grant for this read and destination. Require the service's authenticated file record for that operation to resolve to the approved source. A helper repeating the expected fields cannot establish provenance.

| Route | Operation ID | Evidence to check | Staged file |
| --- | --- | --- | --- |
| Native | N7 | Versioned read under the caller grant | `native.html` |
| Helper | H7 | Same source under an additional exact helper grant | `helper.html` |
| Export | E7 | Service export of that file, revision and format | `export.html` |

## Check the delivered bytes

Run this Bash fixture with GNU coreutils. It simulates identical deliveries and two damaged copies. Bytes stay in private files. The binary control contains a NUL and two final newlines.

```bash
(
  set -euo pipefail
  umask 077
  stage=$(mktemp -d /tmp/aiur-read.XXXXXXXX)
  trap 'rm -rf -- "$stage"' EXIT
  cd -- "$stage"
  printf '<!doctype html><title>Orbit</title><button>Play</button>\n\n' > native.html
  cp native.html helper.html
  cp native.html export.html
  head -c 57 export.html > cut.html
  printf '<!doctype html><title>Sign in</title>\n' > shell.html
  printf 'A\000B\n\n' > icon.bin
  head -c 4 icon.bin > cut.bin
  for file in native.html helper.html export.html cut.html shell.html icon.bin cut.bin
  do
    printf '%s bytes  ' "$(wc -c < "$file")"
    sha256sum -- "$file"
  done
)
```

Compare both measurements of each complete HTML file with the independent approval **and** its receipt. Expect three matches. Reject the 57-byte export even if its receipt still says 58. The binary control has 5 bytes and SHA-256 `122416a7202838164e5f46e15d4713582ff1ab8fadd5d754f4c8f01421dc8379`. Its 4-byte copy must differ.

## Change one fact

- Substitute H7 from `other`, a different service or another artifact ID. Reject each despite identical bytes. Missing or unverifiable source evidence also fails.
- Keep all bytes and change the revision to v6 or v8. Reject both. The newer draft has no approval.
- Simulate HTTP 200 for both `shell.html` and E7. The sign-in page establishes neither file access nor denial. Reject it. Accept E7 only after its versioned file record and bytes match. HTML itself is a valid requested format.

On failure release no partial file. On success recheck current approval and destination access, then return the verified receipt without private links or raw content.

In a separate restart exercise, close a parent issue with two required Requests. A was approved and B needs revisions. Keep B in the inbox and its step blocked. Replace B's export after restart. Even equal bytes cannot carry an older Command to a new revision. Recheck the new export and require a current authorized approval for B before releasing just its covered step.
