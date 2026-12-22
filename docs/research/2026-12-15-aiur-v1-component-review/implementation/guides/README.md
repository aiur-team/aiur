# V1 component guide sources

A reader wants to know what a component does, what to supply and what happens if it fails. Start with [Agent Runner](../components/BO-01.md#outcome). A ticket links to its own component spec. Assignments, research, implementation alternatives and verification cases stay in this repository.

## Proposed project settings

Use [Review and merge authority](../launch/REVIEW-CYCLE.md#review-and-merge-authority) for the independent model requirement, permitted merge caller and repository mode. [Updates](../../../../spec/updates.md#merge-policy) may tighten that decision for a specific kind of change.

Use **`.aiur/v1.yaml`** for the project example. This is a V1 design proposal. Existing V0 configuration stays separate. A single package can take typed options directly. A caller using a file selects the relevant section and passes those options to the package. A standalone component needs no global configuration service.

- Each section belongs to one component. Include only the components you use. Read the [Configuration contract](../components/BO-21.md#interfaces) when combining profiles or applying temporary overrides.
- The examples are explicit choices for one use case. They do not prescribe package defaults. Use the component schema for types, supported values and limits. Validate the selected section before applying a change. Keep a working revision if the new one fails.
- A project preference cannot raise a host limit, grant access or approve spending. Reference a local account by name. Never place secrets in a checked-in example. Track the worker’s confirmed revision separately from the requested one.
- Some packages accept only arguments. Leave these out of the file. Add a setting only for a real choice a user must repeat.

## Keep the views aligned

Edit the single sentence in [sources](../sources/) and the matching entry here. Each guide has three short feature names with an explanation, one usage example, a recovery action and the decisions made by a person or agent and by code. The diagram takes an input on the left, work below the component, any live signal above and final outputs on the right. Omit unused directions.

A setting is a key path, a typed example value and a short description. Use a dot for nested fields. Keep existing design names such as `workspace.retention.mode`. Changing a field, capability, grant or failure outcome requires reconciling the affected spec and issue before implementation. The illustration cannot expand an assignment.

Run `node tools/pack.mts --write` in the implementation directory. Check the diff and run `node --test checks/*.test.mjs` at the V1 root. The public site reads the same reviewed files through its pinned snapshot.
