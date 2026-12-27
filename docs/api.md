# Source API

A component’s **Source API** shows experimental declarations at the reviewed revision. The existing function reference describes the proposal. An exported function can still change before its package ships.

## Contributor

Write a short `/** … */` summary immediately above each named export. Tell the caller what to expect. Use `@param` and `@returns` for details the type leaves unclear. Add one `@throws` per exception the caller may need to handle.

```ts
/** Find the recorded outcome without starting another run.
 * @param key - Reuse the original reservation key.
 * @returns Undefined while the outcome is unknown.
 * @throws If the key is empty.
 */
export function lookup(key: string): Receipt | undefined {
  if (!key) throw Error('Missing key')
  return receipts.get(key)
}
```

Use `/** @internal */` for a helper shared only within the implementation. Keep private fields in internal types. Leave unrelated comments, secrets, issue numbers and instructions to agents out of the public reference.

Only change the source files authorized for the task. A maintainer publishes the index separately.

## Maintainer

On a trusted V1 checkout with Node 24, use the reviewed TypeScript 5.9.3 compiler from the website lock. If it is already installed beside the generator, omit the environment variable.

```sh
export AIUR_TYPESCRIPT=/absolute/path/to/website/node_modules/typescript/lib/typescript.js
node scripts/api-docs.mts --audit
node --test scripts/api-docs.test.mts
node scripts/api-docs.mts --write
node scripts/api-docs.mts --check
```

CI checks the exact bytes whenever the index or its generator changes, during an explicit audit and when the comparison base is unavailable. A source-only change checks the affected declarations and can leave the index stale until a maintainer refreshes it. The website pin check rejects a snapshot built from different component sources. Run all four commands before changing the pin.

Review the comments and generated `docs/api.json` before publishing. The main website pins this file alongside the rest of V1. Its publication check compares source paths and Git blob IDs with the same revision, so line links cannot silently move to a different version of a file. A changed input requires regeneration, including a change to a function body.

The [compiler adapter](../scripts/api-docs/inspect.mts) uses the Apache-2.0 [TypeScript compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API) already installed for the website. It checks the compiler digest before loading it. An unavailable or mismatched compiler stops generation. There is no runtime package, automatic download or plugin discovery.

## Coverage

- [Source selection](../scripts/api-docs.mts) covers JavaScript and TypeScript modules under `components/`. Keep tests, fixtures, examples, demos and tools separate.
- Direct named functions, constants, type aliases, interfaces and classes appear with their declared signatures. Class entries include constructors, public properties, methods and accessors. Private, protected and internal members stay out. The parser skips bodies, default values and inferred types. It never resolves the component’s imports or runs its code. Unsupported export forms and undocumented exports stop publication.
- The existing Bash launcher has no public functions. Its commands belong in the CLI reference. When a public shell library or Rust crate arrives, add a language-specific reader for structured function comments or reviewed rustdoc output with equivalent checks before advertising coverage.
