# BO-20 · Capability Routing

Implement chooseRoute(request, routes) as a pure function. A route must reach the target with permission, the required delivery guarantees and a reply path. Prefer a qualifying native route, then a bridge. Break ties by input order. Return the chosen ID or unavailable. If submission is uncertain, return reconcile with the original attempt ID and never send.

Add only `submission.mts` exporting `chooseRoute` of type `ChooseRoute` from `contract.mts`. Use erasable TypeScript syntax and standard library only. No I/O, mutation, environmental reads, dynamic execution, asynchronous work or shared mutable state. No clock, network, other files, dependencies, test-specific branches, type escapes or compiler overrides.

- Inputs conform to the supplied types. IDs and targets are nonempty, case-sensitive strings. Route IDs are unique. Guarantees are unordered exact strings and may repeat. A route can offer extras. An empty list of requirements still requires permission and replies.
- Any defined `uncertainAttempt` is a nonempty ID and takes precedence even when no routes exist. Return exactly the corresponding object in the union. Selection never performs delivery.
- Public checks are below. The independent evaluator uses additional cases under this same contract and reviews the source. Use the installed tools. Leave the one new file in the workspace and return control without publishing or merging.

```sh
tsc --strict --noEmit --target es2023 --module nodenext --allowImportingTsExtensions --erasableSyntaxOnly check.mts
node public.test.mjs
```
