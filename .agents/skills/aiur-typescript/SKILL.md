---
name: aiur-typescript
description: Write and check Aiur V1 TypeScript for Node 24 or a typed browser client. Use for shared decisions, adapters and public types.
---

# TypeScript

- Start with the public input and observable result. Use a discriminated union for distinct outcomes. Narrow unknown external data at the boundary. Preserve opaque IDs without numeric conversion.
- Keep shared decisions independent of I/O. Reuse the package's types and Node or browser APIs. Pass in uncertain facts like a clock or provider response. Avoid adding a second schema or an unapproved dependency.
- For source run directly by Node 24, use erasable syntax, explicit relative extensions and `import type`. Keep TypeScript out of shipped `node_modules` execution paths. Follow the package build for a published client.
- Run the individual `node --test path/to/unit.test.ts` and the package type check. For standalone Node files with an approved local TypeScript 5.8+ and matching Node declarations, use `tsc --noEmit --strict --target es2024 --types node --module nodenext --erasableSyntaxOnly --allowImportingTsExtensions path/to/unit.test.ts`. Include the source if the test does not import it. Use the project's own compiler config for browser work.
- Node strips types. Passing runtime tests cannot establish type safety. Report an unavailable compiler separately. Never fetch tools implicitly.

[Node 24 TypeScript support](https://github.com/nodejs/node/blob/48eb0a95d5a31e849c1be00f69e124d97bd91c0e/doc/api/typescript.md) · [Narrowing](https://github.com/microsoft/TypeScript-Website/blob/0f42ac73308b35e5d595f1a6d8c593e59be05054/packages/documentation/copy/en/handbook-v2/Narrowing.md)
