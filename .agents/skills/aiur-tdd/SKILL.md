---
name: aiur-tdd
description: Implement one approved Aiur V1 ticket through its caller. Use for test-first changes, fixes and recovery cases.
license: MIT
---

# Test a caller's promise

Use the [approved example](../../../CONTRIBUTING.md#before-coding). The issue fixes the public operation, inputs, permitted result and file scope. Raise a conflict before changing that contract.

1. Pick one observable behavior. For a proposed improvement, [capture a baseline](../../../CONTRIBUTING.md#measure-a-change) before changing the code. State what the test cannot see. Derive the answer from the contract, a worked calculation or a reviewed fixture.
2. Run one failing test through the public operation. Check why it failed. Missing dependencies or broken setup give no evidence for the rule.
3. Implement the smallest change that passes. Repeat for a violation, interrupted operation or replay. Refactor against the [source standards](../../../CONTRIBUTING.md#source-standards). Keep the test and its negative control easy to compare. Confirm every scenario still runs.
4. Control only the external boundary. For a write, inspect what the caller or destination actually receives. A mocked success cannot establish a real effect.
5. Use the [feature catalog](../../../TESTING.md) to exercise the consumer. Run the selected test explicitly and the repository suite separately. [Record evidence](../../../CONTRIBUTING.md#show-what-the-change-establishes) at the exact revision. If a check cannot run, keep that gap visible.

For a replay after cursor 4, write the expected event 5 once by hand. Test a repeated 5 and an unavailable owner. Never calculate the expected stream with the code under test.

Adapted from Matt Pocock’s [TDD](https://github.com/mattpocock/skills/blob/688f28b1fffc493a91d0d92f4a41ec1a8a853194/skills/engineering/tdd/SKILL.md). [MIT](../LICENSE.mattpocock).
