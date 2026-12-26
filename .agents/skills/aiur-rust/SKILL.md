---
name: aiur-rust
description: Implement or review an approved Rust boundary in Aiur V1. Use for prebuilt native code, Rust consumers and bounded checks.
---

# Rust

Reuse an approved Rust implementation or demonstrate the missing host capability or measured benefit. Name the supported targets and prebuilt distribution path. Keep a Rust toolchain off the user install path.

- Start with safe standard library types. Preserve lossless generations and make disagreement, release and absence distinct. Check overflow and error handling explicitly.
- At a binding, replay the same fixtures on both sides. Include the largest supported value, malformed input and a missing binary. Document the safety contract before proposing any unsafe boundary. Seek independent review of its callers and lifetimes.
- For an authorized crate, run its pinned `cargo fmt --check`, `cargo clippy --locked --all-targets` and `cargo test --locked` checks as applicable. Record any gap. Cargo can execute build scripts even when checking.
- Where the [verification decision](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md) selects Kani, check the actual rule at the stated bounds, include a reachable success and challenge a broken case. Keep unwinding assertions enabled.

[Pragmatic Rust guidelines](https://github.com/microsoft/rust-guidelines/blob/28f83063c12243ff21247bf19f7d746328b5c293/README.md) · [Avoiding unsafe Rust](https://github.com/google/rust-skills/blob/c6d134241b9ffa3137e17128b187d0080b03dffc/avoiding_unsafe_rust/SKILL.md)
