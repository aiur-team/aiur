---
name: aiur-ponytail
description: Choose the smallest complete change for an approved Aiur V1 issue. Use before adding a dependency, abstraction, process or language.
license: MIT
---

# Ponytail for Aiur

Read the [contributor route](../../../CONTRIBUTING.md#engineering-skills) in the trusted checkout. Keep the current ticket's caller, allowed files and failure case in view.

1. What would already solve it? Follow the caller, search for the operation and inspect the closest V0 example. If the current owner passes the caller check, record evidence and skip the change.
2. Prefer the existing owner, then a native or standard library operation, then an approved dependency. Check that the candidate also handles the failure. For a new library, name the missing behavior, check maintenance, license, install cost and platform support, and get the scope approved first.
3. Apply the [source standards](../../../CONTRIBUTING.md#source-standards). Change only the paths that need to change. Reuse the owner. A single caller rarely needs a new service, registry or wrapper. Keep one coherent operation together when a split would just move the reader between files.
4. Retain authorization, validation, recovery, accessibility and tests. A smaller diff that loses any of them fails. Show the caller's result and the smallest counterexample.

Example — A worker loses its launch reply. Reading its original receipt can recover it. Starting another worker because lookup is empty can duplicate the work.

Adapted from [Ponytail](https://github.com/DietrichGebert/ponytail/blob/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail/SKILL.md) for one change. [MIT](LICENSE).
