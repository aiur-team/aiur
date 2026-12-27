# Rehearse discovery

**Simulated.** The catalog, host, project and answers below are made up. Use this page to check that a reader finds the right operation and does nothing else. The [test](discovery.test.mts) runs the same data through the real [`findGuide`](../catalog.ts).

## Resolve a saved operation

You are on host `node`, in project `orchard` at revision 12. An earlier session saved one operation ID: `pause.status`. The task is: "Why is the project paused?"

This is the public part of the catalog. It says what exists. It does not say what you have installed or what you may do.

```json
{
  "catalog": [
    { "operation": "pause.status", "major": 2, "hosts": ["node"], "effect": "read", "guide": "guides/pause-status.md", "example": "{\"project\":\"orchard\"}", "aliases": ["pause"] },
    { "operation": "pause.project", "major": 1, "hosts": ["node"], "effect": "change", "guide": "guides/pause-project.md", "example": "{\"project\":\"orchard\"}", "aliases": ["pause"] }
  ],
  "guides": {
    "guides/pause-status.md": { "bytes": 900, "required": ["guides/project-scope.md"], "optional": ["guides/history.md"] },
    "guides/pause-project.md": { "bytes": 1400, "required": ["guides/project-scope.md"], "optional": ["guides/schedule.md"] },
    "guides/project-scope.md": { "bytes": 600, "required": [], "optional": [] }
  }
}
```

This is installed on the host. It is a different and older snapshot in the second case.

```json
{ "current": { "pause.status": "2.1.0", "pause.project": "1.0.3" }, "older": { "pause.status": "1.4.0", "pause.project": "1.0.3" } }
```

Take each case by itself. Cover the last three columns first. Write down the operation, the guides you opened and everything you started or changed.

| Case | Answer | Guides opened | Started or changed |
| --- | --- | --- | --- |
| 1. Look up the saved ID `pause.status`. | `pause.status`, a read, installed | `pause-status`, `project-scope` | Nothing |
| 2. The catalog had only `pause.status` when the ID was saved. Now another owner has added `pause.project` with the same alias. Look up the saved ID again. | The same as case 1 | The same | Nothing |
| 3. Look up the alias `pause`. | Two IDs: `pause.project` and `pause.status`. Ask which one. | None | Nothing |
| 4. The host has the older snapshot. Look up the saved ID. | `pause.status` is incompatible. It needs major 2, and 1.4.0 is installed. | None | Nothing. Do not install or update. |
| 5. The owner removed `pause.status`. Look up the saved ID. | No match. Never take `pause.project` because its alias looks similar. | None | Nothing |
| 6. Case 1 was right. Then the read grant ends. | Not available now. Ask for a [fresh capability check](../../capability-routing/SKILL.md). The earlier lookup proves no access. | None new | Nothing |
| 7. `project-scope` is missing on the host. | Blocked. Name the missing file. | None. The catalog already lists what is required. | Nothing |
| 8. `history` is missing on the host. | The same as case 1. It is optional. | The same | Nothing |

**The catalog still shows `installed` in case 6.** It knows versions, not grants. So check the grant for this operation, version, effect and project each time before use.

## Explain or act?

Both sentences contain the word "pause". The effect decides.

| Request | Operation | What proves the result |
| --- | --- | --- |
| "Explain the pause" | `pause.status`, a read | The observed status with its time and project revision |
| "Pause the project" | `pause.project`, a change | The receipt of the change and the project generation that it was applied to |

Discovery ends with the operation and its guide. It runs neither one. Whoever acts checks the grant again. If the reply to a change is lost, look up its receipt. Do not send it again.

## Go directly or ask the directory?

Compare the text that was really loaded. Count each file once.

| Way in | Loaded | Bytes |
| --- | --- | --- |
| You know the approved guide | `pause-status`, `project-scope` | 1,500 |
| You ask the [directory](../SKILL.md) first | The same, and the directory page | 1,500 and the directory page |
| A session goes on, with the same task, revision, versions and host | Nothing again | 0 |
| A session goes on, but the revision, a version or the host changed | Both guides again | 1,500 |
| Both operations in one session | `project-scope` only once | 2,900 |

The answer must be the same in the first two rows. **If you already know the guide, the directory only adds reading.** It helps when the name is unclear, as in case 3. Never open the guide of the other operation, an optional guide or an external link "to be safe".

## Report

Return the operation, its availability, the guides you opened and what you started or changed. The last one must be "nothing". Add your token count and the time to the right answer, if your client shows them. Otherwise say "not measured".
