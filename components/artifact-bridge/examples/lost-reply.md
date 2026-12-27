# Reconcile the original operation

An editor loses the reply to save K. By the time a second helper can check, another editor has saved again. **Which version belongs to K?**

Use only the synthetic destination transcript below. Hide the service's commit rows on the first pass. Count submissions for K separately from reads and other editors' saves.

## Pin the edit before sending

The editor approved replacing one title at v7. The payload is the five ASCII letters `Orbit` followed by one LF, six bytes in all. Retain this request privately outside either helper.

```json
{
  "service": "design",
  "accountRef": "studio",
  "artifactId": "orbit/title.txt",
  "version": "v7",
  "operation": "conditionalUpdate",
  "format": "text/plain",
  "grantRef": "edit-title-7",
  "allowedDestination": "studio/orbit/title.txt",
  "operationId": "K",
  "payloadDigest": "202d7431d7061167c58780d95b85b8187b0801397b57cbdb21f225d517ae4863"
}
```

[Use the native operation](../SKILL.md#select-once) if it can perform this save. Here the client lacks conditional updates. The destination supports them and records a receipt by scoped operation ID. Check the caller's current grant and helper A's separate grant `write-title-7` against the entire request before sending it once.

## Drop the reply

After losing A, authorize helper B only to read the current version and look up K. Recheck the caller's access and B's separate `inspect-title-K` grant before each read. Give B no payload, credentials or authority to repeat the save. Check the [original receipt](../SKILL.md#return-evidence) in its original scope even if another route becomes available.

| Step | Destination transcript | K submissions so far |
| --- | --- | --- |
| A submits K | Require current write permission and base v7 together at commit. | 1 |
| Service commits | Record K at v8. Drop the reply and remove A, including its local state. | 1 |
| Another editor submits L | Base v8 matches. Record L at v9. | 1 |
| B reads the named destination | The current version is v9. Attribution of K is still uncertain. | 1 |
| B looks up K under the original service, account and artifact | The service returns K's authenticated receipt and versioned file record at v8. | 1 |

Compare the service record with the pinned target, operation, base, format, payload digest and size. Require the receipt to bind K to that record. Keep the observed head separate. Return the following evidence to the authorized editor, naming A as the write route and B as the reader.

```json
{
  "service": "design",
  "accountRef": "studio",
  "artifactId": "orbit/title.txt",
  "version": "v8",
  "digest": "202d7431d7061167c58780d95b85b8187b0801397b57cbdb21f225d517ae4863",
  "bytes": 6,
  "sourceRef": "studio-title-8",
  "receipt": {
    "operationId": "K",
    "operation": "conditionalUpdate",
    "allowedDestination": "studio/orbit/title.txt",
    "baseVersion": "v7",
    "format": "text/plain",
    "committedVersion": "v8",
    "payloadDigest": "202d7431d7061167c58780d95b85b8187b0801397b57cbdb21f225d517ae4863"
  },
  "currentVersion": "v9"
}
```

**K committed v8. Current v9. Zero repeat writes.** A latest-version read alone cannot answer the editor's question.

## Change one fact

Start each row afresh. B always performs zero writes.

| Evidence | Editor's decision |
| --- | --- |
| Only unconditional save is available, or the destination lacks operation lookup | `unsupported` before sending. Keep v7 intact. |
| L commits against v7 first. K still expects v7. | The service rejects K with `version_conflict`. Show the newer version for a fresh decision. Never silently change the base. |
| History is unavailable or truncated and K has no verifiable receipt | `uncertain`. Keep K pending. No edit. |
| Only J at v8 has the intended bytes and K's history is missing | `uncertain`. Matching bytes cannot identify the writer. |
| A purported K receipt changes account, target, base or digest | Reject it. Keep K `uncertain`. |
| The service refuses the update or lookup | `denied`. Stop without exposing restricted history, changing accounts or trying another route. |

This read-only recovery never retries. A refusal ends the attempt. Otherwise, before considering a later retry, require complete destination history proving K absent and v7 still current. Keep the original key and unchanged intent. Recheck permission and enforce the same atomic precondition.
