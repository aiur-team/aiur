# Component groups

The homepage and docs show 48 components. Aiur, Donate, Updates and Verify reuse existing capabilities. Of the 44 groups that own the 76 active tools, 23 bring related tools together and 21 stand alone. Each card presents one job through a sentence, three features and a diagram. Keep installation and permissions scoped to the selected operation.

See the [complete map and package decisions](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md). Edit [the catalog](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) on `v1`, then [refresh the website](../DOCUMENTATION.md#publish-a-v1-change). Keep the 78 original designs, references and build order. The two deferred clients remain outside the public catalog.

## Check the experience

Open `/#components`. Older `/#stack` and `?view=groups` bookmarks reach the same directory. The stack keeps every item in place while filters emphasize matches. Aiur sits above the stack and in the center of the circle. Select a name to open its card. The compact stack shows where that component fits. The circle shows which components use one another.

- **Voice** gives one place to look. For narration, select Speech Synthesis. No microphone, transcript store or conversation controller is required. A conversation can use a native provider path or compose transcription and playback. An adapter can check quota without opening an audio stream.
- **Request** brings the decision and inbox together. A user responds to an agent’s Request with a Command. **Intake** clarifies scope with the creator. Check for related tickets during planning and for conflicting edits before pickup.
- **Priorities** covers Build Order and Build Queue. A graph answers what can start. The queue decides which project gets time. **Scheduler** picks the host and **Gateway** exposes that host’s available capacity. **Fleet** reads the picture across machines.
- **Verify** explains a rule, the range checked and the input that breaks a weaker version. Tests matches the evidence to the required cases. PR Check selects the current attempt.
- **Contracts** stays visible. Combining it with SDK mislabels 16 inputs from other tools that reference a declaration. CLI is a good example. Following its line now opens Contracts. Following Scheduler’s line to Gateway opens the Gateway card with a link to Host Capacity.

## Packaging decision

Use the [smallest useful job](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md) as the test of independence. Removing the two held designs leaves 49 direct jobs, 22 that need an external tool, device or account, and five that require another capability. The five are SDK reading quota, Dashboard reading a build plan, MCP serving usage, Host Actions using a gateway and Executor using ticket handling. Each can use a compatible implementation. These counts describe the design. Standalone installation still needs to be demonstrated.

| Choice | Entries | Proposed action |
| --- | ---: | --- |
| Keep | 21 | One visible job and one owner. |
| List | 14 | Browse together. Leave installation independent. |
| Preset | 6 | Let [Project Setup](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md) suggest a selection. Show dependencies and permissions before installing. No extra service. |
| Share | 3 | Test one common implementation for a specific pair. Keep the [independent wrappers](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/requirements.md#component-packages) and leave other members separate. |

### Which code should ship together?

1. **History** is the strongest candidate for one underlying package with capture and snapshot entry points. Import only the snapshot reader in a clean project. Replay saved records with gaps, duplicates and a chosen cutoff. Reject the combined distribution if it loads a collector, reads private transcripts or needs a running process.
2. **Review** should share only the pure evidence selector between Branch Health and PR Check. Replay the same commit with an old success, a failed rerun and an incomplete page. Both readers must agree about which evidence is current. Branch policy and PR scope can still differ. Avoid a new package if one existing export suffices.
3. **Workspaces** should share the preparation hook. Creating a cold checkout must work without a package manager, and a failed warmup must leave it usable. Warm two private checkouts from the same pinned inputs. Reject bundling if either can mutate the other or a cache miss slows the ordinary checkout.

For each pair, compare the same clean consumer using separate and shared implementations. Record installed bytes, dependencies loaded, cold command time, time to the useful result, failure recovery and duplicated logic removed. Keep the smaller ownership boundary unless sharing improves a measured cost without adding permissions, background work or a comparable regression. Any experiment or implementation requires separate approval.

## Check the projection

[The group map](../src/home/groups.js) joins each [example operation](../scripts/product-links.mjs) to its caller and supplier. Check that the circle, relationship preview and card use the [same connections](../src/home/dependencies.js). A line grants no permissions and installs no packages. [Stack traces](../src/home/stack-groups.js) show how work moves across the layers.

[Browser and graph checks](../tests/component-groups.spec.ts) cover membership, missing peers, cycles, the stack sizes, combined provider tags, direct links, Back, compact spacing and mobile widths. When revising the map, try finding narration, the authority to run a remote job and the owner of a blocked ticket. If people cannot reach the right tool without guessing, revise its grouping before changing a spec.
